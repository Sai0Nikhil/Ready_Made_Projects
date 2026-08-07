from __future__ import annotations

import time
import unittest

from fastapi.testclient import TestClient

from main import app
from app.core.security import hash_password
from database import get_db_collection


class BackendHardeningTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.client = TestClient(app)
        cls.ts = int(time.time())
        cls.customer_email = f"hardening_customer_{cls.ts}@example.com"
        cls.admin_email = f"hardening_admin_{cls.ts}@example.com"

    def _signup(self, email: str, password: str = "secret123", name: str = "Test User"):
        response = self.client.post("/api/auth/signup", json={"email": email, "password": password, "name": name})
        self.assertEqual(response.status_code, 201)
        body = response.json()
        self.assertTrue(body["success"])
        self.assertIn("access_token", body)
        self.assertIn("refresh_token", body)
        return body

    def _login(self, email: str, password: str = "secret123"):
        response = self.client.post("/api/auth/login", json={"email": email, "password": password})
        self.assertEqual(response.status_code, 200)
        body = response.json()
        self.assertTrue(body["success"])
        return body

    def test_health_and_ready_endpoints(self):
        live = self.client.get("/api/live")
        ready = self.client.get("/api/ready")
        self.assertEqual(live.status_code, 200)
        self.assertEqual(ready.status_code, 200)
        self.assertEqual(live.headers.get("X-Request-ID") is not None, True)
        self.assertEqual(ready.headers.get("X-Request-ID") is not None, True)
        self.assertIn("X-Content-Type-Options", ready.headers)

    def test_request_id_is_returned(self):
        response = self.client.get("/api/health", headers={"X-Request-ID": "test-request-id"})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.headers.get("X-Request-ID"), "test-request-id")

    def test_refresh_token_flow(self):
        auth = self._signup(self.customer_email, name="Customer User")
        refresh = self.client.post("/api/auth/refresh", json={"refresh_token": auth["refresh_token"]})
        self.assertEqual(refresh.status_code, 200)
        body = refresh.json()
        self.assertIn("access_token", body)
        self.assertIn("refresh_token", body)

    def test_rbac_blocks_customer_admin_routes(self):
        auth = self._signup(f"{self.customer_email}.rbac", name="RBAC User")
        response = self.client.post(
            "/api/courses",
            json={"title": "RBAC Course", "description": "Restricted", "duration": "1 week", "tags": ["rbac"]},
            headers={"Authorization": f"Bearer {auth['access_token']}"},
        )
        self.assertEqual(response.status_code, 403)

    def test_admin_route_with_admin_token(self):
        admin_email = f"{self.admin_email}.admin"
        users = get_db_collection("users")
        existing = users.find_one({"email": admin_email})
        if not existing:
            users.insert_one(
                {
                    "email": admin_email,
                    "name": "Test Admin",
                    "role": "admin",
                    "password": hash_password("AdminPass123!"),
                    "created_at": "2026-08-06T00:00:00",
                }
            )

        admin_login = self._login(admin_email, "AdminPass123!")
        response = self.client.post(
            "/api/courses",
            json={"title": "Admin Course", "description": "Allowed", "duration": "2 weeks", "tags": ["admin"]},
            headers={"Authorization": f"Bearer {admin_login['access_token']}"},
        )
        self.assertIn(response.status_code, (200, 201))


class WorkflowGuardTests(unittest.TestCase):
    """Regression tests for the order state machine and session revocation guards."""

    @classmethod
    def setUpClass(cls):
        cls.client = TestClient(app)
        cls.ts = int(time.time())

    def _signup(self, email: str, password: str = "secret123", name: str = "Guard User"):
        response = self.client.post("/api/auth/signup", json={"email": email, "password": password, "name": name})
        self.assertEqual(response.status_code, 201)
        return response.json()

    def _admin_token(self):
        admin_email = f"guard_admin_{self.ts}@example.com"
        users = get_db_collection("users")
        if not users.find_one({"email": admin_email}):
            users.insert_one(
                {
                    "email": admin_email,
                    "name": "Guard Admin",
                    "role": "admin",
                    "password": hash_password("AdminPass123!"),
                    "created_at": "2026-08-06T00:00:00",
                }
            )
        login = self.client.post("/api/auth/login", json={"email": admin_email, "password": "AdminPass123!"})
        self.assertEqual(login.status_code, 200)
        return login.json()["access_token"]

    @staticmethod
    def _auth(token: str):
        return {"Authorization": f"Bearer {token}"}

    def _create_request(self, token: str) -> str:
        payload = {
            "project_title": "Guarded Flow Project",
            "customer_name": "Guard User",
            "customer_email": "guard_user@example.com",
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
        self.assertEqual(response.status_code, 201)
        return response.json()["id"]

    def test_start_without_payment_verification_is_rejected(self):
        auth = self._signup(f"guard_noverify_{self.ts}@example.com")
        admin_token = self._admin_token()
        request_id = self._create_request(auth["access_token"])
        response = self.client.post(
            f"/api/requests/{request_id}/start",
            json={},
            headers=self._auth(admin_token),
        )
        self.assertEqual(response.status_code, 400)

    def test_verify_start_flow_works_and_deliver_requires_start(self):
        customer = self._signup(f"guard_flow_{self.ts}@example.com")
        admin_token = self._admin_token()
        request_id = self._create_request(customer["access_token"])

        verify = self.client.post(
            f"/api/requests/{request_id}/verify-payment",
            json={"price": 123.0},
            headers=self._auth(admin_token),
        )
        self.assertEqual(verify.status_code, 200)

        deliver = self.client.post(
            f"/api/requests/{request_id}/deliver",
            json={},
            headers=self._auth(admin_token),
        )
        self.assertEqual(deliver.status_code, 400)

        start = self.client.post(
            f"/api/requests/{request_id}/start",
            json={},
            headers=self._auth(admin_token),
        )
        self.assertEqual(start.status_code, 200)

    def test_double_payment_verification_is_rejected(self):
        customer = self._signup(f"guard_doublev_{self.ts}@example.com")
        admin_token = self._admin_token()
        request_id = self._create_request(customer["access_token"])

        first = self.client.post(
            f"/api/requests/{request_id}/verify-payment",
            json={},
            headers=self._auth(admin_token),
        )
        self.assertEqual(first.status_code, 200)
        second = self.client.post(
            f"/api/requests/{request_id}/verify-payment",
            json={},
            headers=self._auth(admin_token),
        )
        self.assertEqual(second.status_code, 400)

    def _insert_legacy_session(self, token: str, user_id: str, revoked: bool):
        get_db_collection("auth_sessions").insert_one(
            {
                "_id": token,
                "user_id": user_id,
                "refresh_token_hash": None,
                "revoked": revoked,
                "created_at": "2026-08-06T00:00:00",
                "expires_at": "2999-01-01T00:00:00",
            }
        )

    def test_revoked_legacy_session_token_is_rejected(self):
        email = f"guard_legacy_{self.ts}@example.com"
        self._signup(email)
        user = get_db_collection("users").find_one({"email": email})
        token = f"legacy-revoked-{self.ts}"
        self._insert_legacy_session(token, user["_id"], revoked=True)
        response = self.client.get("/api/auth/me", headers=self._auth(token))
        self.assertEqual(response.status_code, 401)

    def test_active_legacy_session_token_still_accepted(self):
        email = f"guard_legacy_ok_{self.ts}@example.com"
        self._signup(email)
        user = get_db_collection("users").find_one({"email": email})
        token = f"legacy-active-{self.ts}"
        self._insert_legacy_session(token, user["_id"], revoked=False)
        response = self.client.get("/api/auth/me", headers=self._auth(token))
        self.assertEqual(response.status_code, 200)


class SecurityPostureTests(unittest.TestCase):
    """Negative-path and security-control tests: auth rejection, token rotation,
    password reset, security headers, metrics, and rate limiting."""

    @classmethod
    def setUpClass(cls):
        cls.client = TestClient(app)
        cls.ts = int(time.time())

    def _signup(self, email: str, password: str = "secret123", name: str = "Posture User"):
        response = self.client.post("/api/auth/signup", json={"email": email, "password": password, "name": name})
        self.assertEqual(response.status_code, 201)
        return response.json()

    def test_security_headers_present(self):
        response = self.client.get("/api/health")
        self.assertEqual(response.status_code, 200)
        self.assertIn("default-src", response.headers.get("content-security-policy", ""))
        self.assertIn("max-age", response.headers.get("strict-transport-security", ""))
        self.assertEqual(response.headers.get("x-frame-options"), "DENY")
        self.assertEqual(response.headers.get("x-content-type-options"), "nosniff")

    def test_metrics_endpoint(self):
        response = self.client.get("/api/metrics")
        self.assertEqual(response.status_code, 200)
        self.assertIn("app_uptime_seconds", response.text)

    def test_missing_or_garbage_token_rejected(self):
        self.assertEqual(self.client.get("/api/requests").status_code, 401)
        response = self.client.get("/api/requests", headers={"Authorization": "Bearer not-a-real-token"})
        self.assertEqual(response.status_code, 401)

    def test_access_token_cannot_be_used_as_refresh(self):
        auth = self._signup(f"posture_type_{self.ts}@example.com")
        response = self.client.post("/api/auth/refresh", json={"refresh_token": auth["access_token"]})
        self.assertEqual(response.status_code, 401)

    def test_refresh_token_reuse_revokes_session(self):
        auth = self._signup(f"posture_reuse_{self.ts}@example.com")
        rotated = self.client.post("/api/auth/refresh", json={"refresh_token": auth["refresh_token"]})
        self.assertEqual(rotated.status_code, 200)
        new_refresh = rotated.json()["refresh_token"]

        # Replaying the old token must fail and revoke the whole session...
        reuse = self.client.post("/api/auth/refresh", json={"refresh_token": auth["refresh_token"]})
        self.assertEqual(reuse.status_code, 401)

        # ...which also invalidates the legitimately rotated token.
        after_revoke = self.client.post("/api/auth/refresh", json={"refresh_token": new_refresh})
        self.assertEqual(after_revoke.status_code, 401)

    def test_password_reset_flow(self):
        from unittest import mock

        email = f"posture_reset_{self.ts}@example.com"
        self._signup(email, password="oldpass123")

        with mock.patch("app.services.services.secrets.randbelow", return_value=424242):
            forgot = self.client.post("/api/auth/forgot-password", json={"email": email})
        self.assertEqual(forgot.status_code, 200)

        wrong_code = self.client.post(
            "/api/auth/reset-password",
            json={"email": email, "code": "000000", "new_password": "newpass123"},
        )
        self.assertEqual(wrong_code.status_code, 400)

        reset = self.client.post(
            "/api/auth/reset-password",
            json={"email": email, "code": "424242", "new_password": "newpass123"},
        )
        self.assertEqual(reset.status_code, 200)

        old_login = self.client.post("/api/auth/login", json={"email": email, "password": "oldpass123"})
        self.assertEqual(old_login.status_code, 401)
        new_login = self.client.post("/api/auth/login", json={"email": email, "password": "newpass123"})
        self.assertEqual(new_login.status_code, 200)

    def test_rate_limit_returns_429(self):
        statuses = [self.client.get("/api/live").status_code for _ in range(35)]
        self.assertIn(429, statuses)


if __name__ == "__main__":
    unittest.main()
