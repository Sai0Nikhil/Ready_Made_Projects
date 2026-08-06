from __future__ import annotations

import base64
import hashlib
import hmac
import json
import logging
import secrets
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any

from fastapi import HTTPException, status

from app.core.config import Settings
from app.core.context import get_client_ip, get_request_id, get_trace_id
from app.db.repositories import BaseRepository
from database import db_wrapper

logger = logging.getLogger("backend.enterprise")
# Fallback defaults only; the effective TTLs come from Settings (see TokenService).
ACCESS_TOKEN_TTL_MINUTES = 15
REFRESH_TOKEN_TTL_DAYS = 7


def _b64url_encode(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def _b64url_decode(value: str) -> bytes:
    padding = "=" * (-len(value) % 4)
    return base64.urlsafe_b64decode(value + padding)


class AuditService:
    def __init__(self):
        self.events = BaseRepository("audit_events")

    def record(self, actor: str, action: str, resource: str, outcome: str = "success", metadata: dict[str, Any] | None = None) -> None:
        event = {
            "actor": actor,
            "action": action,
            "resource": resource,
            "outcome": outcome,
            "request_id": get_request_id(),
            "trace_id": get_trace_id(),
            "client_ip": get_client_ip(),
            "metadata": metadata or {},
            "timestamp": datetime.now().isoformat(),
        }
        try:
            self.events.create(event)
        except Exception:
            logger.exception("Failed to persist audit event")
        logger.info("AUDIT %s", json.dumps(event, default=str))


class TokenService:
    def __init__(self, settings: Settings):
        self.settings = settings
        self.algorithm = "HS256"
        self._ephemeral_secret: str | None = None

    def _secret(self) -> str:
        secret = self.settings.jwt_secret
        if secret:
            if self.settings.is_production and len(secret) < 32:
                raise ValueError("JWT secret material is not configured for production")
            return secret
        if self.settings.is_production:
            raise ValueError("JWT secret material is not configured for production")
        # Development fallback: a process-random secret instead of a well-known
        # committed constant, so tokens cannot be forged from source code.
        # Issued tokens die on process restart; set JWT_SECRET to avoid that.
        if self._ephemeral_secret is None:
            self._ephemeral_secret = secrets.token_urlsafe(48)
            logger.warning("JWT_SECRET is not set; using an ephemeral per-process signing secret (development only)")
        return self._ephemeral_secret

    @property
    def access_token_ttl_minutes(self) -> int:
        return self.settings.access_token_ttl_minutes

    @property
    def refresh_token_ttl_days(self) -> int:
        return self.settings.refresh_token_ttl_days

    def token_hash(self, token: str) -> str:
        return hmac.new(self._secret().encode("utf-8"), token.encode("utf-8"), hashlib.sha256).hexdigest()

    def create_access_token(self, user_id: str, session_id: str, role: str, email: str) -> str:
        return self._encode_token(
            {
                "sub": str(user_id),
                "sid": session_id,
                "role": role,
                "email": email,
                "type": "access",
                "exp": int((datetime.now(timezone.utc) + timedelta(minutes=self.access_token_ttl_minutes)).timestamp()),
                "iat": int(datetime.now(timezone.utc).timestamp()),
                "jti": str(uuid.uuid4()),
            }
        )

    def create_refresh_token(self, user_id: str, session_id: str, role: str, email: str) -> str:
        return self._encode_token(
            {
                "sub": str(user_id),
                "sid": session_id,
                "role": role,
                "email": email,
                "type": "refresh",
                "exp": int((datetime.now(timezone.utc) + timedelta(days=self.refresh_token_ttl_days)).timestamp()),
                "iat": int(datetime.now(timezone.utc).timestamp()),
                "jti": str(uuid.uuid4()),
            }
        )

    def decode_token(self, token: str) -> dict[str, Any]:
        parts = token.split(".")
        if len(parts) != 3:
            raise ValueError("Malformed token")
        header_segment, payload_segment, signature_segment = parts
        signing_input = f"{header_segment}.{payload_segment}".encode("ascii")
        expected_signature = hmac.new(self._secret().encode("utf-8"), signing_input, hashlib.sha256).digest()
        if not hmac.compare_digest(_b64url_encode(expected_signature), signature_segment):
            raise ValueError("Invalid signature")

        header = json.loads(_b64url_decode(header_segment).decode("utf-8"))
        if header.get("alg") != self.algorithm or header.get("typ") != "JWT":
            raise ValueError("Unsupported token header")

        payload = json.loads(_b64url_decode(payload_segment).decode("utf-8"))
        exp = payload.get("exp")
        if exp is None:
            raise ValueError("Missing token claim: exp")
        if int(exp) < int(datetime.now(timezone.utc).timestamp()):
            raise ValueError("Token expired")
        for required_claim in ("sub", "sid", "type", "iat", "jti"):
            if not payload.get(required_claim):
                raise ValueError(f"Missing token claim: {required_claim}")
        return payload

    def _encode_token(self, payload: dict[str, Any]) -> str:
        header = {"alg": self.algorithm, "typ": "JWT"}
        header_segment = _b64url_encode(json.dumps(header, separators=(",", ":")).encode("utf-8"))
        payload_segment = _b64url_encode(json.dumps(payload, separators=(",", ":"), default=str).encode("utf-8"))
        signing_input = f"{header_segment}.{payload_segment}".encode("ascii")
        signature = hmac.new(self._secret().encode("utf-8"), signing_input, hashlib.sha256).digest()
        return f"{header_segment}.{payload_segment}.{_b64url_encode(signature)}"


class SystemService:
    def __init__(self, settings: Settings):
        self.settings = settings

    def liveness(self) -> dict[str, Any]:
        return {"status": "alive", "environment": self.settings.environment}

    def readiness(self) -> dict[str, Any]:
        if self.settings.is_production and getattr(db_wrapper, "use_mock", False):
            raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail="Production database is not connected")

        client = getattr(db_wrapper, "client", None)
        if client is not None and not getattr(db_wrapper, "use_mock", True):
            try:
                client.admin.command("ping")
            except Exception as exc:
                raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=f"Database unavailable: {exc}")
        return {"status": "ready", "database": "mock" if getattr(db_wrapper, "use_mock", False) else "mongo"}
