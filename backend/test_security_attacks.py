"""Adversarial security test suite (Security Engineer / QA audit).

Every test asserts the SECURE behavior. A FAILURE therefore means the attack
succeeded and the vulnerability is confirmed and reproducible.

Run:  FORCE_MOCK_DB=true python -m pytest test_security_attacks.py -v
"""
from __future__ import annotations

import base64
import hashlib
import hmac
import json
import time
import unittest
import uuid
from concurrent.futures import ThreadPoolExecutor
from unittest import mock

from fastapi.testclient import TestClient

from main import app
from app.core.ratelimit import SlidingWindowRateLimiter
from app.core.security import hash_password
from database import get_db_collection

DEV_FALLBACK_SECRET = "development-only-jwt-secret-do-not-use-in-production"


def _b64url(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def _b64url_decode(segment: str) -> bytes:
    padding = "=" * (-len(segment) % 4)
    return base64.urlsafe_b64decode(segment + padding)


def forge_jwt(payload: dict, secret: str, header: dict | None = None) -> str:
    header = header or {"alg": "HS256", "typ": "JWT"}
    h = _b64url(json.dumps(header, separators=(",", ":")).encode())
    p = _b64url(json.dumps(payload, separators=(",", ":")).encode())
    sig = _b64url(hmac.new(secret.encode(), f"{h}.{p}".encode("ascii"), hashlib.sha256).digest())
    return f"{h}.{p}.{sig}"


def decode_payload_unverified(token: str) -> dict:
    return json.loads(_b64url_decode(token.split(".")[1]))


class AttackBase(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.client = TestClient(app)

    def setUp(self):
        # Reset the shared rate-limiter buckets so tests are independent.
        app.state.rate_limiter = SlidingWindowRateLimiter(window_seconds=60)
        self.uid = uuid.uuid4().hex[:8]

    @staticmethod
    def _auth(token: str):
        return {"Authorization": f"Bearer {token}"}

    def _signup(self, email: str, password: str = "secret123", name: str = "Attacker"):
        response = self.client.post("/api/auth/signup", json={"email": email, "password": password, "name": name})
        self.assertEqual(response.status_code, 201, response.text)
        return response.json()

    def _admin_token(self) -> str:
        admin_email = f"attack_admin_{self.uid}@example.com"
        get_db_collection("users").insert_one(
            {
                "email": admin_email,
                "name": "Attack Admin",
                "role": "admin",
                "password": hash_password("AdminPass123!"),
                "created_at": "2026-08-06T00:00:00",
            }
        )
        login = self.client.post("/api/auth/login", json={"email": admin_email, "password": "AdminPass123!"})
        self.assertEqual(login.status_code, 200, login.text)
        return login.json()["access_token"]

    def _create_request(self, token: str) -> str:
        payload = {
            "project_title": "Attack Flow Project",
            "customer_name": "Attack User",
            "customer_email": "attack_user@example.com",
            "specs": {
                "colors": "blue",
                "color_type": "standard",
                "features": ["Auth"],
                "num_features": 1,
                "num_pages": 2,
                "urgency": "standard",
                "custom_requirements": "",
            },
        }
        response = self.client.post("/api/requests", json=payload, headers=self._auth(token))
        self.assertEqual(response.status_code, 201, response.text)
        return response.json()["id"]


# ---------------------------------------------------------------------------
# 1. Authentication / JWT
# ---------------------------------------------------------------------------
class JwtAttackTests(AttackBase):
    def _claims(self, sub: str, sid: str, **overrides):
        claims = {
            "sub": sub,
            "sid": sid,
            "role": "customer",
            "email": "forged@example.com",
            "type": "access",
            "iat": int(time.time()),
            "jti": str(uuid.uuid4()),
        }
        claims.update(overrides)
        return claims

    def test_alg_none_token_rejected(self):
        auth = self._signup(f"jwt_none_{self.uid}@example.com")
        real = decode_payload_unverified(auth["access_token"])
        token = forge_jwt(real, secret="", header={"alg": "none", "typ": "JWT"})
        token = token.rsplit(".", 1)[0] + "."
        response = self.client.get("/api/auth/me", headers=self._auth(token))
        self.assertEqual(response.status_code, 401)

    def test_forged_token_wrong_secret_rejected(self):
        auth = self._signup(f"jwt_wrong_{self.uid}@example.com")
        real = decode_payload_unverified(auth["access_token"])
        token = forge_jwt(real, secret="attacker-controlled-secret-000000")
        response = self.client.get("/api/auth/me", headers=self._auth(token))
        self.assertEqual(response.status_code, 401)

    def test_forged_token_with_expired_exp_rejected(self):
        auth = self._signup(f"jwt_exp_{self.uid}@example.com")
        real = decode_payload_unverified(auth["access_token"])
        real["exp"] = int(time.time()) - 3600
        token = forge_jwt(real, secret=DEV_FALLBACK_SECRET)
        response = self.client.get("/api/auth/me", headers=self._auth(token))
        self.assertEqual(response.status_code, 401)

    def test_public_dev_secret_cannot_forge_tokens(self):
        """APP_ENV is 'development' here, so the well-known committed fallback
        secret is live. If this returns 200, any internet host running the
        image without APP_ENV=production is fully forgeable."""
        auth = self._signup(f"jwt_devsec_{self.uid}@example.com")
        real = decode_payload_unverified(auth["access_token"])
        token = forge_jwt(real, secret=DEV_FALLBACK_SECRET)
        response = self.client.get("/api/auth/me", headers=self._auth(token))
        self.assertEqual(response.status_code, 401, "VULN CONFIRMED: public dev fallback secret signs valid tokens")

    def test_forged_token_without_exp_rejected(self):
        """exp is optional in decode_token -> forged tokens never expire."""
        auth = self._signup(f"jwt_noexp_{self.uid}@example.com")
        real = decode_payload_unverified(auth["access_token"])
        real.pop("exp", None)
        token = forge_jwt(real, secret=DEV_FALLBACK_SECRET)
        response = self.client.get("/api/auth/me", headers=self._auth(token))
        self.assertEqual(response.status_code, 401, "VULN CONFIRMED: token without exp accepted")

    def test_session_not_bound_to_subject(self):
        """Forge a token with the VICTIM's sub but the ATTACKER's sid.
        get_current_user never checks session.user_id == claims.sub."""
        attacker = self._signup(f"jwt_attacker_{self.uid}@example.com")
        victim = self._signup(f"jwt_victim_{self.uid}@example.com", name="Victim")
        attacker_claims = decode_payload_unverified(attacker["access_token"])
        victim_user = get_db_collection("users").find_one({"email": f"jwt_victim_{self.uid}@example.com"})

        forged = forge_jwt(
            self._claims(sub=victim_user["_id"], sid=attacker_claims["sid"], email=victim_user["email"]),
            secret=DEV_FALLBACK_SECRET,
        )
        response = self.client.get("/api/auth/me", headers=self._auth(forged))
        self.assertEqual(response.status_code, 401, "VULN CONFIRMED: session not bound to token subject (impersonation)")
        if response.status_code == 200:
            self.assertNotEqual(response.json().get("data", {}).get("email"), victim_user["email"])

    def test_session_id_not_usable_as_bearer_token(self):
        """The legacy fallback in get_current_user treats any undecodable
        bearer value as a session _id. The sid is base64-readable inside every
        JWT, so every access token doubles as a 7-day credential."""
        auth = self._signup(f"jwt_sid_{self.uid}@example.com")
        sid = decode_payload_unverified(auth["access_token"])["sid"]
        response = self.client.get("/api/auth/me", headers=self._auth(sid))
        self.assertEqual(response.status_code, 401, "VULN CONFIRMED: raw session id works as a bearer token")

    def test_refresh_token_not_usable_as_access(self):
        auth = self._signup(f"jwt_type_{self.uid}@example.com")
        response = self.client.get("/api/auth/me", headers=self._auth(auth["refresh_token"]))
        self.assertEqual(response.status_code, 401)


# ---------------------------------------------------------------------------
# 2. Session management / refresh flow
# ---------------------------------------------------------------------------
class SessionAttackTests(AttackBase):
    def test_logout_invalidates_access_token(self):
        auth = self._signup(f"sess_logout_{self.uid}@example.com")
        out = self.client.post("/api/auth/logout", headers=self._auth(auth["access_token"]))
        self.assertEqual(out.status_code, 200)
        response = self.client.get("/api/auth/me", headers=self._auth(auth["access_token"]))
        self.assertEqual(response.status_code, 401)

    def test_logout_also_kills_sid_bearer(self):
        auth = self._signup(f"sess_logoutsid_{self.uid}@example.com")
        sid = decode_payload_unverified(auth["access_token"])["sid"]
        self.client.post("/api/auth/logout", headers=self._auth(auth["access_token"]))
        response = self.client.get("/api/auth/me", headers=self._auth(sid))
        self.assertEqual(response.status_code, 401)

    def test_password_reset_revokes_existing_access_token(self):
        """Canonical account-recovery check: after a password reset, previously
        issued sessions (possibly attacker-held) must die."""
        email = f"sess_reset_{self.uid}@example.com"
        auth = self._signup(email, password="oldpass123")
        with mock.patch("app.services.services.secrets.randbelow", return_value=424242):
            self.client.post("/api/auth/forgot-password", json={"email": email})
        reset = self.client.post(
            "/api/auth/reset-password",
            json={"email": email, "code": "424242", "new_password": "newpass123"},
        )
        self.assertEqual(reset.status_code, 200)
        response = self.client.get("/api/auth/me", headers=self._auth(auth["access_token"]))
        self.assertEqual(response.status_code, 401, "VULN CONFIRMED: sessions survive a password reset")

    def test_password_reset_revokes_existing_refresh_token(self):
        email = f"sess_resetrf_{self.uid}@example.com"
        auth = self._signup(email, password="oldpass123")
        with mock.patch("app.services.services.secrets.randbelow", return_value=424242):
            self.client.post("/api/auth/forgot-password", json={"email": email})
        self.client.post(
            "/api/auth/reset-password",
            json={"email": email, "code": "424242", "new_password": "newpass123"},
        )
        response = self.client.post("/api/auth/refresh", json={"refresh_token": auth["refresh_token"]})
        self.assertEqual(response.status_code, 401, "VULN CONFIRMED: refresh token survives a password reset")

    def test_concurrent_refresh_has_single_winner(self):
        """Rotation is check-then-act: parallel refreshes with the same token
        should produce exactly one winner; more means reuse detection is racy."""
        auth = self._signup(f"sess_race_{self.uid}@example.com")
        refresh_token = auth["refresh_token"]

        def attempt(_):
            client = TestClient(app)
            return client.post("/api/auth/refresh", json={"refresh_token": refresh_token}).status_code

        with ThreadPoolExecutor(max_workers=8) as pool:
            statuses = list(pool.map(attempt, range(8)))

        winners = statuses.count(200)
        self.assertLessEqual(winners, 1, f"VULN CONFIRMED: {winners} concurrent refreshes succeeded with the same token")


# ---------------------------------------------------------------------------
# 3. Password reset
# ---------------------------------------------------------------------------
class PasswordResetAttackTests(AttackBase):
    def _forgot(self, email: str, code: int = 424242):
        with mock.patch("app.services.services.secrets.randbelow", return_value=code):
            response = self.client.post("/api/auth/forgot-password", json={"email": email})
        self.assertEqual(response.status_code, 200)

    def test_reset_attempt_cap_locks_out_code(self):
        email = f"reset_cap_{self.uid}@example.com"
        self._signup(email)
        self._forgot(email)
        for _ in range(5):
            bad = self.client.post(
                "/api/auth/reset-password",
                json={"email": email, "code": "000000", "new_password": "newpass123"},
            )
            self.assertEqual(bad.status_code, 400)
        # 6th attempt with the CORRECT code must now fail (record destroyed).
        response = self.client.post(
            "/api/auth/reset-password",
            json={"email": email, "code": "424242", "new_password": "newpass123"},
        )
        self.assertEqual(response.status_code, 400)

    def test_reset_code_single_use(self):
        email = f"reset_reuse_{self.uid}@example.com"
        self._signup(email)
        self._forgot(email)
        first = self.client.post(
            "/api/auth/reset-password",
            json={"email": email, "code": "424242", "new_password": "newpass123"},
        )
        self.assertEqual(first.status_code, 200)
        second = self.client.post(
            "/api/auth/reset-password",
            json={"email": email, "code": "424242", "new_password": "otherpass123"},
        )
        self.assertEqual(second.status_code, 400)

    def test_reset_code_bound_to_email(self):
        email_a = f"reset_a_{self.uid}@example.com"
        email_b = f"reset_b_{self.uid}@example.com"
        self._signup(email_a)
        self._signup(email_b)
        self._forgot(email_a)
        response = self.client.post(
            "/api/auth/reset-password",
            json={"email": email_b, "code": "424242", "new_password": "newpass123"},
        )
        self.assertEqual(response.status_code, 400)

    def test_forgot_password_response_is_uniform(self):
        email = f"reset_enum_{self.uid}@example.com"
        self._signup(email)
        existing = self.client.post("/api/auth/forgot-password", json={"email": email})
        missing = self.client.post("/api/auth/forgot-password", json={"email": f"no_such_{self.uid}@example.com"})
        self.assertEqual(existing.status_code, missing.status_code)
        self.assertEqual(existing.json(), missing.json())


# ---------------------------------------------------------------------------
# 4. Authorization / IDOR / information disclosure
# ---------------------------------------------------------------------------
class AuthorizationAttackTests(AttackBase):
    def test_customer_blocked_from_all_admin_transitions(self):
        auth = self._signup(f"authz_cust_{self.uid}@example.com")
        request_id = self._create_request(auth["access_token"])
        for method, url, body in (
            ("post", f"/api/requests/{request_id}/estimate", {"price": 10.0}),
            ("post", f"/api/requests/{request_id}/start", {}),
            ("post", f"/api/requests/{request_id}/deliver", {}),
            ("post", "/api/courses", {"title": "x", "description": "x", "duration": "1d", "tags": []}),
        ):
            response = getattr(self.client, method)(url, json=body, headers=self._auth(auth["access_token"]))
            self.assertEqual(response.status_code, 403, f"{url} returned {response.status_code}")

    def test_idor_cannot_read_other_users_request(self):
        alice = self._signup(f"authz_alice_{self.uid}@example.com")
        bob = self._signup(f"authz_bob_{self.uid}@example.com")
        request_id = self._create_request(alice["access_token"])
        response = self.client.get(f"/api/requests/{request_id}", headers=self._auth(bob["access_token"]))
        self.assertIn(response.status_code, (403, 404))

    def test_idor_cannot_respond_to_other_users_offer(self):
        alice = self._signup(f"authz_alice2_{self.uid}@example.com")
        bob = self._signup(f"authz_bob2_{self.uid}@example.com")
        admin_token = self._admin_token()
        request_id = self._create_request(alice["access_token"])
        offer = self.client.post(
            f"/api/requests/{request_id}/estimate", json={"price": 100.0}, headers=self._auth(admin_token)
        )
        self.assertEqual(offer.status_code, 200)
        response = self.client.post(
            f"/api/requests/{request_id}/respond", json={"action": "accept"}, headers=self._auth(bob["access_token"])
        )
        self.assertEqual(response.status_code, 403)

    def test_signup_role_mass_assignment_ignored(self):
        email = f"authz_role_{self.uid}@example.com"
        response = self.client.post(
            "/api/auth/signup",
            json={"email": email, "password": "secret123", "name": "Wannabe Admin", "role": "admin"},
        )
        self.assertEqual(response.status_code, 201)
        token = response.json()["access_token"]
        escalate = self.client.post(
            "/api/courses",
            json={"title": "x", "description": "x", "duration": "1d", "tags": []},
            headers=self._auth(token),
        )
        self.assertEqual(escalate.status_code, 403)
        user = get_db_collection("users").find_one({"email": email})
        self.assertEqual(user.get("role"), "customer")

    def test_auth_me_does_not_leak_password_hash(self):
        auth = self._signup(f"authz_leak_{self.uid}@example.com")
        for path in ("/api/auth/me", "/api/auth/session"):
            response = self.client.get(path, headers=self._auth(auth["access_token"]))
            self.assertEqual(response.status_code, 200)
            body = json.dumps(response.json())
            self.assertNotIn("password", body, f"VULN CONFIRMED: {path} leaks the password hash")
            self.assertNotIn("pbkdf2", body)
            self.assertNotIn("failed_login_attempts", body)
            self.assertNotIn("lockout_until", body)

    def test_cors_reflects_only_allowlisted_origins(self):
        response = self.client.get("/api/health", headers={"Origin": "https://evil.example.com"})
        allowed = response.headers.get("access-control-allow-origin", "")
        self.assertNotIn("evil.example.com", allowed)
        self.assertNotEqual(allowed, "*")


# ---------------------------------------------------------------------------
# 5. Order workflow
# ---------------------------------------------------------------------------
class OrderWorkflowAttackTests(AttackBase):
    def _offered_request(self):
        customer = self._signup(f"flow_cust_{self.uid}_{uuid.uuid4().hex[:4]}@example.com")
        admin_token = self._admin_token()
        request_id = self._create_request(customer["access_token"])
        offer = self.client.post(
            f"/api/requests/{request_id}/estimate", json={"price": 100.0}, headers=self._auth(admin_token)
        )
        self.assertEqual(offer.status_code, 200)
        return customer, admin_token, request_id

    def _get_request(self, token, request_id):
        return self.client.get(f"/api/requests/{request_id}", headers=self._auth(token))

    def test_double_accept_rejected(self):
        customer, _, request_id = self._offered_request()
        first = self.client.post(
            f"/api/requests/{request_id}/respond", json={"action": "accept"}, headers=self._auth(customer["access_token"])
        )
        self.assertEqual(first.status_code, 200)
        second = self.client.post(
            f"/api/requests/{request_id}/respond", json={"action": "accept"}, headers=self._auth(customer["access_token"])
        )
        self.assertEqual(second.status_code, 400)

    def test_accept_after_reject_rejected(self):
        customer, _, request_id = self._offered_request()
        reject = self.client.post(
            f"/api/requests/{request_id}/respond", json={"action": "reject"}, headers=self._auth(customer["access_token"])
        )
        self.assertEqual(reject.status_code, 200)
        accept = self.client.post(
            f"/api/requests/{request_id}/respond", json={"action": "accept"}, headers=self._auth(customer["access_token"])
        )
        self.assertEqual(accept.status_code, 400)

    def test_start_before_approval_rejected(self):
        _, admin_token, request_id = self._offered_request()
        response = self.client.post(f"/api/requests/{request_id}/start", json={}, headers=self._auth(admin_token))
        self.assertEqual(response.status_code, 400)

    def test_reoffer_after_approval_rejected(self):
        customer, admin_token, request_id = self._offered_request()
        self.client.post(
            f"/api/requests/{request_id}/respond", json={"action": "accept"}, headers=self._auth(customer["access_token"])
        )
        response = self.client.post(
            f"/api/requests/{request_id}/estimate", json={"price": 1.0}, headers=self._auth(admin_token)
        )
        self.assertEqual(response.status_code, 400)

    def test_accept_binds_the_price_the_customer_saw(self):
        """The accept action carries no price. If the admin re-offers between
        the customer viewing price X and clicking accept, the customer
        silently approves whatever price is current."""
        customer, admin_token, request_id = self._offered_request()  # offered at 100.0
        # Admin (or a race) swaps the price while the offer is on screen:
        swap = self.client.post(
            f"/api/requests/{request_id}/estimate", json={"price": 9999.0}, headers=self._auth(admin_token)
        )
        self.assertEqual(swap.status_code, 200)
        accept = self.client.post(
            f"/api/requests/{request_id}/respond", json={"action": "accept"}, headers=self._auth(customer["access_token"])
        )
        self.assertEqual(accept.status_code, 200)
        doc = get_db_collection("requests").find_one({"_id": request_id})
        self.assertEqual(
            float(doc.get("admin_final_price")),
            100.0,
            f"VULN CONFIRMED: customer approved {doc.get('admin_final_price')} after seeing 100.0 (no price binding)",
        )

    def test_infinite_price_rejected(self):
        customer = self._signup(f"flow_inf_{self.uid}@example.com")
        admin_token = self._admin_token()
        request_id = self._create_request(customer["access_token"])
        response = self.client.post(
            f"/api/requests/{request_id}/estimate",
            content=b'{"price": Infinity}',
            headers={**self._auth(admin_token), "Content-Type": "application/json"},
        )
        self.assertIn(response.status_code, (400, 422), "VULN CONFIRMED: non-finite price accepted")

    def test_negative_price_rejected(self):
        customer = self._signup(f"flow_neg_{self.uid}@example.com")
        admin_token = self._admin_token()
        request_id = self._create_request(customer["access_token"])
        response = self.client.post(
            f"/api/requests/{request_id}/estimate", json={"price": -50.0}, headers=self._auth(admin_token)
        )
        self.assertIn(response.status_code, (400, 422))


# ---------------------------------------------------------------------------
# 6. Injection
# ---------------------------------------------------------------------------
class InjectionAttackTests(AttackBase):
    def test_nosql_operator_in_login_email_rejected(self):
        self._signup(f"nosql_{self.uid}@example.com", password="secret123")
        response = self.client.post(
            "/api/auth/login",
            content=b'{"email": {"$gt": ""}, "password": "secret123"}',
            headers={"Content-Type": "application/json"},
        )
        self.assertIn(response.status_code, (400, 422))
        if response.status_code == 200:
            self.fail("VULN CONFIRMED: NoSQL operator injection bypassed login")

    def test_nosql_operator_in_reset_code_rejected(self):
        email = f"nosql_reset_{self.uid}@example.com"
        self._signup(email)
        with mock.patch("app.services.services.secrets.randbelow", return_value=424242):
            self.client.post("/api/auth/forgot-password", json={"email": email})
        response = self.client.post(
            "/api/auth/reset-password",
            content=b'{"email": "%s", "code": {"$gt": ""}, "new_password": "newpass123"}' % email.encode(),
            headers={"Content-Type": "application/json"},
        )
        self.assertIn(response.status_code, (400, 422))

    def test_regex_search_is_escaped(self):
        # A catastrophic-backtracking / wildcard pattern must be treated literally.
        response = self.client.get("/api/courses", params={"search": ".*(.*)*$"})
        self.assertEqual(response.status_code, 200)


# ---------------------------------------------------------------------------
# 7. Rate limiting
# ---------------------------------------------------------------------------
class RateLimitAttackTests(AttackBase):
    def test_xff_spoofing_does_not_bypass_rate_limit(self):
        statuses = [
            self.client.get("/api/live", headers={"X-Forwarded-For": f"203.0.113.{i}"}).status_code
            for i in range(35)
        ]
        self.assertIn(429, statuses, "VULN CONFIRMED: X-Forwarded-For spoofing bypasses the rate limiter")


if __name__ == "__main__":
    unittest.main()
