from __future__ import annotations

import hashlib
import hmac
import logging
import secrets
import threading
import time
import uuid
from datetime import date, datetime, timedelta
from typing import Any
from urllib.parse import urlencode

import httpx
from fastapi import HTTPException, Request, status
from fastapi.responses import RedirectResponse

try:
    from pymongo.errors import DuplicateKeyError, PyMongoError
except Exception:  # pragma: no cover - optional dependency in some environments
    class DuplicateKeyError(Exception):
        pass

    class PyMongoError(Exception):
        def has_error_label(self, _label: str) -> bool:
            return False

from app.core.config import Settings
from app.core.security import hash_password, normalize_email, verify_password
from app.db.repositories import BaseRepository, get_id_filter
from app.db.transactions import mongo_transaction
from app.services.enterprise import AuditService, TokenService
from app.services.notifications import NotificationService

logger = logging.getLogger("backend.auth")

MAX_FAILED_LOGIN_ATTEMPTS = 5
LOGIN_LOCKOUT_MINUTES = 15

# Fields that must never leave the backend in an authenticated user payload.
SENSITIVE_USER_FIELDS = frozenset({"password", "failed_login_attempts", "lockout_until"})


def public_user(user: dict[str, Any]) -> dict[str, Any]:
    return {key: value for key, value in user.items() if key not in SENSITIVE_USER_FIELDS}


class AuthService:
    def __init__(self, settings: Settings, notifications: NotificationService, audit: AuditService, tokens: TokenService):
        self.settings = settings
        self.notifications = notifications
        self.audit = audit
        self.tokens = tokens
        self.users = BaseRepository("users")
        self.sessions = BaseRepository("auth_sessions")
        self.password_resets = BaseRepository("password_resets")
        self.oauth_states = BaseRepository("oauth_states")
        self.logger = logging.getLogger("backend.auth")
        # Serializes refresh-token rotation so a replayed token has exactly one winner.
        self._refresh_lock = threading.Lock()
        # One-shot flag so the legacy-auth deprecation warning logs once per process.
        self._legacy_deprecation_logged = False

    def seed_admin_user(self):
        admin_email = normalize_email(self.settings.admin_email)
        # Every gunicorn worker runs this at boot. On an empty database the
        # losing transactions see TransientTransactionError (WriteConflict);
        # retry briefly and treat "already seeded by another worker" as success.
        for attempt in range(5):
            admin_user = self.users.find_one({"email": admin_email})
            if admin_user:
                self.logger.info("Admin user already exists")
                return

            try:
                with mongo_transaction() as session:
                    self.users.create(
                        {
                            "email": admin_email,
                            "name": "Administrator",
                            "role": "admin",
                            "password": hash_password(self.settings.admin_default_password),
                            "created_at": datetime.now().isoformat(),
                        },
                        session=session,
                    )
                    self.notifications.create_in_app_notification(
                        recipient=admin_email,
                        title="Admin account seeded",
                        message="Default admin account created.",
                        session=session,
                    )
                    self.audit.record(admin_email, "seed_admin", "users", metadata={"role": "admin"})
                self.logger.info("Default admin account seeded")
                return
            except DuplicateKeyError:
                self.logger.info("Admin seed raced another worker, retrying (attempt %d/5)", attempt + 1)
                time.sleep(0.2 * (attempt + 1))
            except PyMongoError as exc:
                # pymongo surfaces WriteConflict as OperationFailure carrying
                # the TransientTransactionError label, not as the class.
                if not exc.has_error_label("TransientTransactionError"):
                    raise
                self.logger.info("Admin seed raced another worker, retrying (attempt %d/5)", attempt + 1)
                time.sleep(0.2 * (attempt + 1))

        if self.users.find_one({"email": admin_email}):
            self.logger.info("Admin user already exists")
            return
        raise RuntimeError("Failed to seed admin user: concurrent seeding did not settle")

    def _create_session(self, user_id: str, session: Any | None = None) -> str:
        session_token = str(uuid.uuid4())
        self.sessions.create(
            {
                "_id": session_token,
                "user_id": user_id,
                "refresh_token_hash": None,
                "revoked": False,
                "created_at": datetime.now().isoformat(),
                "expires_at": (datetime.now() + timedelta(days=self.settings.refresh_token_ttl_days)).isoformat(),
            },
            session=session,
        )
        return session_token

    def _issue_token_pair(self, user: dict[str, Any], session_id: str) -> dict[str, str]:
        access_token = self.tokens.create_access_token(user["_id"], session_id, user["role"], user["email"])
        refresh_token = self.tokens.create_refresh_token(user["_id"], session_id, user["role"], user["email"])
        self.sessions.update(
            session_id,
            {
                "refresh_token_hash": self.tokens.token_hash(refresh_token),
                "revoked": False,
                "expires_at": (datetime.now() + timedelta(days=self.settings.refresh_token_ttl_days)).isoformat(),
            },
        )
        return {"access_token": access_token, "refresh_token": refresh_token}

    def _auth_response(self, user: dict[str, Any], session_id: str) -> dict[str, Any]:
        token_pair = self._issue_token_pair(user, session_id)
        return {
            "session_token": token_pair["access_token"],
            "access_token": token_pair["access_token"],
            "refresh_token": token_pair["refresh_token"],
            "token_type": "Bearer",
            "expires_in": self.tokens.access_token_ttl_minutes * 60,
            "role": user["role"],
            "email": user["email"],
            "name": user["name"],
        }

    def signup(self, payload):
        email = normalize_email(payload.email)
        name = (payload.name or "").strip() or email.split("@")[0]
        if not email or not payload.password:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Email and password are required")

        existing_user = self.users.find_one({"email": email})
        if existing_user:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="An account with this email already exists")

        with mongo_transaction() as session:
            try:
                user_id = self.users.create(
                    {
                        "email": email,
                        "name": name,
                        "role": "customer",
                        "password": hash_password(payload.password),
                        "created_at": datetime.now().isoformat(),
                    },
                    session=session,
                )
            except DuplicateKeyError:
                # Lost a concurrent-signup race against the unique email index.
                raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="An account with this email already exists") from None
            session_token = self._create_session(user_id, session=session)

        user = self.users.find_one(get_id_filter(user_id))
        self.audit.record(email, "signup", "auth", metadata={"user_id": user_id})

        return self._auth_response(user, session_token)

    def login(self, payload):
        email = normalize_email(payload.email)
        user = self.users.find_one({"email": email})
        if not user:
            # No per-account tracking for unknown emails: keeps the generic 401
            # and avoids user enumeration.
            self.audit.record(email, "login", "auth", outcome="failure", metadata={"reason": "invalid_credentials"})
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid email or password")

        now = datetime.now()
        lockout_until = user.get("lockout_until")
        if lockout_until:
            try:
                locked = now < datetime.fromisoformat(str(lockout_until))
            except ValueError:
                locked = False
            if locked:
                self.audit.record(email, "login", "auth", outcome="failure", metadata={"reason": "account_locked"})
                raise HTTPException(
                    status_code=status.HTTP_401_UNAUTHORIZED,
                    detail="Account temporarily locked due to too many failed login attempts. Please try again later.",
                )
            # Lockout expired: the next attempt clears the lock and the counter.
            self.users.update(user["_id"], {"failed_login_attempts": 0, "lockout_until": None})
            user["failed_login_attempts"] = 0
            user["lockout_until"] = None

        if not verify_password(payload.password, user.get("password")):
            # Atomic increment-and-read: concurrent failures cannot lose a count
            # or split the lockout decision across a read-modify-write gap.
            updated = self.users.find_one_and_update(get_id_filter(user["_id"]), {"$inc": {"failed_login_attempts": 1}})
            failed_attempts = int((updated or user).get("failed_login_attempts") or 0)
            if failed_attempts >= MAX_FAILED_LOGIN_ATTEMPTS:
                lockout_until = (now + timedelta(minutes=LOGIN_LOCKOUT_MINUTES)).isoformat()
                # Transition to locked exactly once: the filter requires the
                # counter to still be at/above the threshold and no lockout in
                # force, so racing workers/instances cannot double-set it or
                # extend an existing lock based on a stale read.
                lockout_filter = dict(get_id_filter(user["_id"]))
                lockout_filter.update(
                    {
                        "failed_login_attempts": {"$gte": MAX_FAILED_LOGIN_ATTEMPTS},
                        "lockout_until": None,
                    }
                )
                locked = self.users.find_one_and_update(lockout_filter, {"$set": {"lockout_until": lockout_until}})
                if locked is not None:
                    self.audit.record(
                        email,
                        "account_lockout",
                        "auth",
                        outcome="failure",
                        metadata={"user_id": user["_id"], "failed_attempts": failed_attempts},
                    )
            self.audit.record(email, "login", "auth", outcome="failure", metadata={"reason": "invalid_credentials"})
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid email or password")

        if user.get("failed_login_attempts") or user.get("lockout_until"):
            self.users.update(user["_id"], {"failed_login_attempts": 0, "lockout_until": None})

        stored_password = user.get("password") or ""
        if ":" in stored_password and "$" not in stored_password:
            # Transparently upgrade legacy salt:hash records to the current format.
            self.users.update(user["_id"], {"password": hash_password(payload.password)})

        session_token = self._create_session(user["_id"])
        self.audit.record(email, "login", "auth", metadata={"user_id": user["_id"]})
        return self._auth_response(user, session_token)

    def forgot_password(self, payload):
        email = normalize_email(payload.email)
        user = self.users.find_one({"email": email})
        if not user:
            return {"message": "If the email is registered, a password reset code has been sent."}

        code = f"{secrets.randbelow(1_000_000):06d}"
        expiry = datetime.now() + timedelta(minutes=self.settings.password_reset_expiry_minutes)
        self.password_resets.delete_many({"email": email})
        self.password_resets.create(
            {
                "_id": email,
                "email": email,
                "code_hash": hashlib.sha256(code.encode("utf-8")).hexdigest(),
                "attempts": 0,
                "expires_at": expiry.isoformat(),
            }
        )

        subject = "Password Reset Code - ReadyMade Projects"
        body = (
            f"Hello {user.get('name', 'User')},\n\n"
            "You requested a password reset for your ReadyMade Projects account.\n"
            f"Your 6-digit recovery code is: {code}\n\n"
            f"This code will expire in {self.settings.password_reset_expiry_minutes} minutes.\n\n"
            "If you did not request this, please ignore this email."
        )
        self.notifications.send_email_notification(email, subject, body)
        self.audit.record(email, "forgot_password", "auth", metadata={"user_exists": True})
        return {"message": "If the email is registered, a password reset code has been sent."}

    def reset_password(self, payload):
        email = normalize_email(payload.email)
        code = payload.code.strip()
        if len(payload.new_password) < self.settings.password_min_length:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=f"Password must be at least {self.settings.password_min_length} characters long")

        reset_record = self.password_resets.find_one({"email": email})
        if not reset_record:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid recovery code or email")

        expires_at = datetime.fromisoformat(reset_record["expires_at"])
        if datetime.now() > expires_at:
            self.password_resets.delete(email)
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Recovery code has expired. Please request a new one.")

        provided_hash = hashlib.sha256(code.encode("utf-8")).hexdigest()
        stored_hash = reset_record.get("code_hash")
        legacy_code = reset_record.get("code")
        valid_code = hmac.compare_digest(provided_hash, stored_hash or "") or (
            legacy_code is not None and hmac.compare_digest(code, str(legacy_code))
        )
        if not valid_code:
            updated = self.password_resets.find_one_and_update({"_id": reset_record["_id"]}, {"$inc": {"attempts": 1}})
            attempts = int((updated or reset_record).get("attempts") or 0)
            if attempts >= self.settings.password_reset_max_attempts:
                self.password_resets.delete(email)
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid recovery code or email")

        user = self.users.find_one({"email": email})
        if not user:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found")

        # Password change must kill every outstanding session for the account,
        # otherwise a stolen token survives the reset.
        with mongo_transaction() as session:
            self.users.update(user["_id"], {"password": hash_password(payload.new_password)}, session=session)
            self.password_resets.delete(email, session=session)
            revoke_result = self.sessions.update_many({"user_id": user["_id"], "revoked": False}, {"revoked": True}, session=session)
        revoked_count = int(getattr(revoke_result, "matched_count", 0) or 0)
        self.audit.record(email, "reset_password", "auth", metadata={"user_id": user["_id"], "sessions_revoked": revoked_count})
        return {"message": "Password reset successfully. You can now log in with your new password."}

    def oauth_login(self, portal: str = "customer"):
        if portal not in {"customer", "admin"}:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid OAuth portal")
        if not self.settings.google_client_id:
            return {"use_mock": True, "message": "Google Client ID environment variables not configured. Please use Email Signup/Login."}

        state_token = secrets.token_urlsafe(32)
        self.oauth_states.create(
            {
                "_id": state_token,
                "portal": portal,
                "created_at": datetime.now().isoformat(),
                "expires_at": (datetime.now() + timedelta(minutes=self.settings.oauth_state_ttl_minutes)).isoformat(),
            }
        )
        query = urlencode(
            {
                "client_id": self.settings.google_client_id,
                "redirect_uri": self.settings.google_redirect_uri,
                "response_type": "code",
                "scope": "openid email profile",
                "state": state_token,
                "prompt": "select_account",
            }
        )
        authorization_url = f"https://accounts.google.com/o/oauth2/v2/auth?{query}"
        return {"use_mock": False, "url": authorization_url}

    async def oauth_callback(self, code: str, state: str = "customer"):
        if not self.settings.google_client_id or not self.settings.google_client_secret:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="OAuth credentials not configured on backend.")

        state_record = self.oauth_states.find_one({"_id": state})
        if not state_record:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid OAuth state")
        if datetime.now() > datetime.fromisoformat(state_record["expires_at"]):
            self.oauth_states.delete(state)
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="OAuth state has expired")
        self.oauth_states.delete(state)
        portal = state_record.get("portal", "customer")

        token_url = "https://oauth2.googleapis.com/token"
        token_data = {
            "code": code,
            "client_id": self.settings.google_client_id,
            "client_secret": self.settings.google_client_secret,
            "redirect_uri": self.settings.google_redirect_uri,
            "grant_type": "authorization_code",
        }

        async with httpx.AsyncClient(timeout=10.0) as client:
            try:
                token_res = await client.post(token_url, data=token_data)
                token_res.raise_for_status()
                token_json = token_res.json()
                if "access_token" not in token_json:
                    raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Failed to fetch access token")

                user_info_res = await client.get(
                    "https://www.googleapis.com/oauth2/v3/userinfo",
                    headers={"Authorization": f"Bearer {token_json['access_token']}"},
                )
                user_info_res.raise_for_status()
                user_info = user_info_res.json()
            except HTTPException:
                raise
            except Exception as exc:
                self.logger.exception("Google OAuth exchange failed")
                raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail="Failed in Google OAuth exchange") from exc

        email = normalize_email(user_info.get("email", ""))
        name = user_info.get("name", "Google User").strip() or "Google User"
        if not email:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Google authentication did not return email.")
        if user_info.get("email_verified") is False:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Google email is not verified.")

        role = "admin" if email == normalize_email(self.settings.admin_email) else "customer"
        user = self.users.find_one({"email": email})
        if not user:
            user_id = self.users.create(
                {
                    "email": email,
                    "name": name,
                    "role": role,
                    "created_at": datetime.now().isoformat(),
                }
            )
        else:
            user_id = user["_id"]
            self.users.update(user_id, {"name": name, "role": role})

        user = self.users.find_one(get_id_filter(user_id))
        session_token = self._create_session(user_id)
        token_pair = self._issue_token_pair(user, session_token)
        self.audit.record(email, "oauth_login", "auth", metadata={"user_id": user_id, "portal": portal, "role": role})
        # Redirect by role, not by the portal where the flow started: an admin
        # who begins Google sign-in on the customer site must land on the admin
        # portal (a separate Render domain), and a customer who starts on the
        # admin portal must land on the customer site.
        frontend_host = self.settings.frontend_admin_url if role == "admin" else self.settings.frontend_customer_url
        fragment = urlencode(
            {
                "token": token_pair["access_token"],
                "refresh_token": token_pair["refresh_token"],
                "role": role,
                "email": email,
                "name": name,
            }
        )
        redirect_url = f"{frontend_host.rstrip('/')}/auth-callback#{fragment}"
        return RedirectResponse(url=redirect_url)

    def refresh_tokens(self, payload):
        refresh_token = getattr(payload, "refresh_token", None)
        if not refresh_token:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Refresh token is required")

        try:
            claims = self.tokens.decode_token(refresh_token)
        except Exception:
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid refresh token")

        if claims.get("type") != "refresh":
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid refresh token")

        # Rotation is check-then-act; hold the lock so concurrent refreshes of
        # the same token cannot both win the race within this process.
        with self._refresh_lock:
            session = self.sessions.find_one({"_id": claims.get("sid")})
            if not session or session.get("revoked"):
                raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Refresh token revoked")
            if session.get("expires_at") and datetime.now() > datetime.fromisoformat(session["expires_at"]):
                self.sessions.update(session["_id"], {"revoked": True})
                raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Refresh token expired")

            expected_hash = session.get("refresh_token_hash") or ""
            if not hmac.compare_digest(expected_hash, self.tokens.token_hash(refresh_token)):
                self.sessions.update(session["_id"], {"revoked": True})
                self.audit.record(claims.get("email", "unknown"), "refresh_token_reuse", "auth", outcome="failure", metadata={"session_id": session["_id"]})
                raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Refresh token mismatch")

            user = self.users.find_one(get_id_filter(session["user_id"]))
            if not user:
                raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="User no longer exists")

            access_token = self.tokens.create_access_token(user["_id"], session["_id"], user["role"], user["email"])
            new_refresh_token = self.tokens.create_refresh_token(user["_id"], session["_id"], user["role"], user["email"])
            # Cross-process atomicity: only the worker that still observes the
            # expected hash may install the next one (single conditional write;
            # atomic in Mongo and under the mock store's lock). A racing loser
            # gets a plain 401 — the sequential-reuse path above still revokes,
            # so a stolen token is detected on the legitimate client's next use.
            rotate_result = self.sessions.collection.update_one(
                {"_id": session["_id"], "refresh_token_hash": session.get("refresh_token_hash"), "revoked": False},
                {
                    "$set": {
                        "refresh_token_hash": self.tokens.token_hash(new_refresh_token),
                        "revoked": False,
                        "expires_at": (datetime.now() + timedelta(days=self.settings.refresh_token_ttl_days)).isoformat(),
                    }
                },
            )
            if getattr(rotate_result, "matched_count", 0) == 0:
                raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Refresh token mismatch")
            token_pair = {"access_token": access_token, "refresh_token": new_refresh_token}
            self.audit.record(user["email"], "refresh_tokens", "auth", metadata={"session_id": session["_id"]})
        return {
            "access_token": token_pair["access_token"],
            "refresh_token": token_pair["refresh_token"],
            "token_type": "Bearer",
            "expires_in": self.tokens.access_token_ttl_minutes * 60,
        }

    def get_current_user(self, request: Request):
        auth_header = request.headers.get("Authorization")
        if not auth_header or not auth_header.startswith("Bearer "):
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Missing or invalid Authorization header")

        token = auth_header.split(" ", 1)[1]
        try:
            claims = self.tokens.decode_token(token)
            if claims.get("type") != "access":
                raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid access token")
            session = self.sessions.find_one({"_id": claims.get("sid")})
            if not session or session.get("revoked"):
                raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Session has expired or is invalid")
            if session.get("user_id") != claims.get("sub"):
                # The session must belong to the token subject; otherwise any
                # valid session id could be combined with a forged identity.
                raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Session does not match token subject")
            if session.get("expires_at") and datetime.now() > datetime.fromisoformat(session["expires_at"]):
                raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Session has expired")
            user = self.users.find_one(get_id_filter(claims.get("sub")))
            if not user:
                raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="User associated with this session no longer exists")
            return public_user(user)
        except HTTPException:
            raise
        except Exception:
            # Legacy path for sessions issued before JWT auth existed. A raw
            # session id only works while the session has never held a refresh
            # token; once JWTs are issued, the session id inside them must NOT
            # double as a long-lived bearer credential. The whole path has a
            # sunset date, after which it is rejected outright.
            if date.today() > self.settings.legacy_auth_sunset_date:
                raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Legacy session tokens are no longer accepted")
            session = self.sessions.find_one({"_id": token})
            if not session or session.get("revoked") or session.get("refresh_token_hash"):
                raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Session has expired or is invalid")

            expires_at = datetime.fromisoformat(session["expires_at"])
            if datetime.now() > expires_at:
                self.sessions.delete(token)
                raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Session has expired")

            user = self.users.find_one(get_id_filter(session["user_id"]))
            if not user:
                raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="User associated with this session no longer exists")
            if not self._legacy_deprecation_logged:
                self._legacy_deprecation_logged = True
                self.logger.warning(
                    "Legacy raw-session-token authentication is deprecated and stops working after %s",
                    self.settings.legacy_auth_sunset,
                )
            return public_user(user)

    def logout(self, request: Request):
        auth_header = request.headers.get("Authorization")
        if auth_header and auth_header.startswith("Bearer "):
            token = auth_header.split(" ", 1)[1]
            session = self.sessions.find_one({"_id": token})
            if not session:
                try:
                    claims = self.tokens.decode_token(token)
                    session = self.sessions.find_one({"_id": claims.get("sid")})
                except Exception:
                    session = None
            if session:
                self.sessions.update(session["_id"], {"revoked": True})
                self.audit.record(session.get("user_id", "anonymous"), "logout", "auth", metadata={"session_id": session["_id"]})
        return {"message": "Logged out successfully"}
