from __future__ import annotations

import time
import unittest
from unittest import mock

from fastapi.testclient import TestClient

from main import app
from app.core.security import hash_password
from database import get_db_collection


class PasswordPolicyEdgeTests(unittest.TestCase):
    """Policy rules beyond minimum length: email-derived, common, repeated."""

    @classmethod
    def setUpClass(cls):
        cls.client = TestClient(app)
        cls.ts = int(time.time() * 1000)

    def _signup_status(self, email: str, password: str) -> int:
        return self.client.post("/api/auth/signup", json={"email": email, "password": password, "name": "Policy"}).status_code

    def test_password_containing_email_local_part_rejected(self):
        email = f"polalice_{self.ts}@example.com"
        self.assertEqual(self._signup_status(email, f"polalice_{self.ts}#9"), 422)

    def test_common_password_rejected(self):
        self.assertEqual(self._signup_status(f"pol_common_{self.ts}@example.com", "password"), 422)

    def test_repeated_character_password_rejected(self):
        self.assertEqual(self._signup_status(f"pol_repeat_{self.ts}@example.com", "aaaaaaaa"), 422)

    def test_reset_password_policy_applies(self):
        email = f"pol_reset_{self.ts}@example.com"
        self.assertEqual(self._signup_status(email, "Initial-987"), 201)
        with mock.patch("app.services.services.secrets.randbelow", return_value=424242):
            self.assertEqual(self.client.post("/api/auth/forgot-password", json={"email": email}).status_code, 200)
        reset = self.client.post(
            "/api/auth/reset-password",
            json={"email": email, "code": "424242", "new_password": "password"},
        )
        self.assertEqual(reset.status_code, 422)


class CatalogCacheTests(unittest.TestCase):
    """List responses are cached; admin writes invalidate the cache."""

    @classmethod
    def setUpClass(cls):
        cls.client = TestClient(app)
        cls.ts = int(time.time() * 1000)

    def _admin_token(self) -> str:
        admin_email = f"cache_admin_{self.ts}@example.com"
        users = get_db_collection("users")
        if not users.find_one({"email": admin_email}):
            users.insert_one(
                {
                    "email": admin_email,
                    "name": "Cache Admin",
                    "role": "admin",
                    "password": hash_password("AdminPass123!"),
                    "created_at": "2026-08-06T00:00:00",
                }
            )
        login = self.client.post("/api/auth/login", json={"email": admin_email, "password": "AdminPass123!"})
        self.assertEqual(login.status_code, 200)
        return login.json()["access_token"]

    def test_list_cached_and_invalidated_on_create(self):
        catalog = app.state.services.catalog
        catalog._invalidate_cache()
        with mock.patch.object(catalog.courses, "find_many", wraps=catalog.courses.find_many) as spy:
            first = self.client.get("/api/courses")
            second = self.client.get("/api/courses")
            self.assertEqual(first.status_code, 200)
            self.assertEqual(second.status_code, 200)
            self.assertEqual(spy.call_count, 1, "second identical list should hit the cache")

            token = self._admin_token()
            title = f"Cache Buster {self.ts}"
            created = self.client.post(
                "/api/courses",
                json={"title": title, "description": "invalidates the cache", "duration": "1 week", "tags": []},
                headers={"Authorization": f"Bearer {token}"},
            )
            self.assertEqual(created.status_code, 201)

            third = self.client.get("/api/courses")
            self.assertEqual(spy.call_count, 2, "list after a write must reload from the store")
            titles = [item["title"] for item in third.json()["data"]["items"]]
            self.assertIn(title, titles)


class RateLimitHeaderTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.client = TestClient(app)

    def test_429_includes_retry_after(self):
        last = None
        for _ in range(35):
            last = self.client.get("/api/live")
        self.assertEqual(last.status_code, 429)
        retry_after = last.headers.get("Retry-After")
        self.assertIsNotNone(retry_after)
        self.assertGreaterEqual(int(retry_after), 1)


class LegacySunsetTests(unittest.TestCase):
    """Raw pre-JWT session tokens are rejected after LEGACY_AUTH_SUNSET."""

    @classmethod
    def setUpClass(cls):
        cls.client = TestClient(app)
        cls.ts = int(time.time() * 1000)

    def test_legacy_token_rejected_after_sunset(self):
        import dataclasses

        email = f"sunset_{self.ts}@example.com"
        signup = self.client.post("/api/auth/signup", json={"email": email, "password": "secret123", "name": "Sunset"})
        self.assertEqual(signup.status_code, 201)
        user = get_db_collection("users").find_one({"email": email})
        token = f"legacy-sunset-{self.ts}"
        get_db_collection("auth_sessions").insert_one(
            {
                "_id": token,
                "user_id": user["_id"],
                "refresh_token_hash": None,
                "revoked": False,
                "created_at": "2026-08-06T00:00:00",
                "expires_at": "2999-01-01T00:00:00",
            }
        )

        # Control: before the sunset the legacy token still authenticates.
        ok = self.client.get("/api/auth/me", headers={"Authorization": f"Bearer {token}"})
        self.assertEqual(ok.status_code, 200)

        auth = app.state.services.auth
        expired_settings = dataclasses.replace(auth.settings, legacy_auth_sunset="2000-01-01")
        with mock.patch.object(auth, "settings", expired_settings):
            rejected = self.client.get("/api/auth/me", headers={"Authorization": f"Bearer {token}"})
        self.assertEqual(rejected.status_code, 401)


class MockStoreCacheTests(unittest.TestCase):
    """The mock store serves reads from memory and writes through to disk."""

    def test_write_through_to_disk_and_shared_cache(self):
        import json
        import tempfile
        from database import JSONCollection

        with tempfile.TemporaryDirectory() as tmp:
            db_file = f"{tmp}/cache_test.json"
            coll = JSONCollection(db_file, "things")
            coll.insert_one({"name": "widget"})

            # Write-through: the file on disk holds the document.
            with open(db_file) as handle:
                on_disk = json.load(handle)
            self.assertEqual(len(on_disk["things"]), 1)

            # Shared cache: a separate collection object sees the same data.
            other = JSONCollection(db_file, "things")
            self.assertEqual(other.find_one({"name": "widget"})["name"], "widget")

            # Reads return copies: mutating the result must not corrupt the store.
            doc = other.find_one({"name": "widget"})
            doc["name"] = "corrupted"
            self.assertEqual(other.find_one({"name": "widget"})["name"], "widget")


class ClientIpResolutionTests(unittest.TestCase):
    """X-Forwarded-For is honored only from configured trusted proxies."""

    def test_untrusted_peer_ignores_xff(self):
        from app.main import _effective_client_ip
        from types import SimpleNamespace

        request = SimpleNamespace(client=SimpleNamespace(host="198.51.100.10"), headers={"X-Forwarded-For": "203.0.113.99"})
        with mock.patch("app.main._TRUSTED_PROXY_NETWORKS", ()):
            self.assertEqual(_effective_client_ip(request), "198.51.100.10")

    def test_trusted_peer_honors_xff_rightmost(self):
        import ipaddress
        from app.main import _effective_client_ip
        from types import SimpleNamespace

        request = SimpleNamespace(
            client=SimpleNamespace(host="10.0.0.2"),
            headers={"X-Forwarded-For": "203.0.113.99, 10.0.0.2"},
        )
        with mock.patch("app.main._TRUSTED_PROXY_NETWORKS", (ipaddress.ip_network("10.0.0.0/8"),)):
            self.assertEqual(_effective_client_ip(request), "10.0.0.2")


if __name__ == "__main__":
    unittest.main()
