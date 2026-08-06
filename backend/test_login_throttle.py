from __future__ import annotations

import time
import unittest
from datetime import datetime, timedelta
from types import SimpleNamespace

from fastapi import HTTPException

from main import app
from database import get_db_collection


class LoginThrottleTests(unittest.TestCase):
    """Per-account login throttling: direct service calls, bypassing the
    HTTP per-IP rate limit on /api/auth/login."""

    @classmethod
    def setUpClass(cls):
        cls.auth = app.state.services.auth
        cls.users = get_db_collection("users")
        cls.ts = int(time.time() * 1000)

    def _signup(self, email: str, password: str):
        self.auth.signup(SimpleNamespace(email=email, password=password, name="Throttle Tester"))

    def _login(self, email: str, password: str):
        return self.auth.login(SimpleNamespace(email=email, password=password))

    def _user_doc(self, email: str):
        return self.users.find_one({"email": email})

    def test_lockout_after_five_failures_rejects_correct_password(self):
        email = f"throttle_lock_{self.ts}@example.com"
        password = "correct-pass-123"
        self._signup(email, password)

        for _ in range(5):
            with self.assertRaises(HTTPException) as ctx:
                self._login(email, "wrong-pass")
            self.assertEqual(ctx.exception.status_code, 401)
            self.assertEqual(ctx.exception.detail, "Invalid email or password")

        user = self._user_doc(email)
        self.assertTrue(user.get("lockout_until"))

        # While locked, even the correct password is rejected.
        with self.assertRaises(HTTPException) as ctx:
            self._login(email, password)
        self.assertEqual(ctx.exception.status_code, 401)
        self.assertIn("locked", ctx.exception.detail.lower())

        # The lockout transition is recorded in the audit trail.
        events = get_db_collection("audit_events").find({"actor": email, "action": "account_lockout"})
        self.assertTrue(any(event.get("outcome") == "failure" for event in events))

    def test_expired_lockout_clears_on_next_attempt(self):
        email = f"throttle_expire_{self.ts}@example.com"
        password = "correct-pass-456"
        self._signup(email, password)

        for _ in range(5):
            with self.assertRaises(HTTPException):
                self._login(email, "wrong-pass")

        # Backdate the lockout so it is already expired.
        user = self._user_doc(email)
        backdated = (datetime.now() - timedelta(minutes=1)).isoformat()
        self.users.update_one({"_id": user["_id"]}, {"$set": {"lockout_until": backdated}})

        response = self._login(email, password)
        self.assertIn("access_token", response)

        user = self._user_doc(email)
        self.assertFalse(user.get("lockout_until"))
        self.assertFalse(user.get("failed_login_attempts"))

    def test_partial_failures_reset_on_successful_login(self):
        email = f"throttle_ok_{self.ts}@example.com"
        password = "correct-pass-789"
        self._signup(email, password)

        for _ in range(2):
            with self.assertRaises(HTTPException):
                self._login(email, "wrong-pass")

        user = self._user_doc(email)
        self.assertEqual(user.get("failed_login_attempts"), 2)
        self.assertFalse(user.get("lockout_until"))

        response = self._login(email, password)
        self.assertIn("access_token", response)

        user = self._user_doc(email)
        self.assertFalse(user.get("failed_login_attempts"))
        self.assertFalse(user.get("lockout_until"))

        # Normal login keeps working afterwards.
        response = self._login(email, password)
        self.assertIn("access_token", response)

    def test_nonexistent_account_stays_generic_and_untracked(self):
        email = f"throttle_ghost_{self.ts}@example.com"
        for _ in range(7):
            with self.assertRaises(HTTPException) as ctx:
                self._login(email, "whatever-pass")
            self.assertEqual(ctx.exception.status_code, 401)
            self.assertEqual(ctx.exception.detail, "Invalid email or password")
        self.assertIsNone(self._user_doc(email))


if __name__ == "__main__":
    unittest.main()
