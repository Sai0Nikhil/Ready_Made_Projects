from __future__ import annotations

import time
import unittest
from unittest import mock

from fastapi.testclient import TestClient

from main import app


class PasswordPolicyTests(unittest.TestCase):
    """Enforces the raised minimum password length (8) on signup and reset."""

    @classmethod
    def setUpClass(cls):
        cls.client = TestClient(app)
        cls.ts = int(time.time() * 1000)

    def test_signup_rejects_seven_char_password(self):
        email = f"pw_short_{self.ts}@example.com"
        response = self.client.post(
            "/api/auth/signup",
            json={"email": email, "password": "1234567", "name": "Short Pass"},
        )
        self.assertIn(response.status_code, (400, 422))

    def test_signup_accepts_eight_char_password(self):
        email = f"pw_ok_{self.ts}@example.com"
        response = self.client.post(
            "/api/auth/signup",
            json={"email": email, "password": "12345678", "name": "Long Enough"},
        )
        self.assertEqual(response.status_code, 201)
        body = response.json()
        self.assertTrue(body["success"])
        self.assertIn("access_token", body)

    def test_reset_password_rejects_short_new_password(self):
        email = f"pw_reset_{self.ts}@example.com"
        signup = self.client.post(
            "/api/auth/signup",
            json={"email": email, "password": "oldpass123", "name": "Reset User"},
        )
        self.assertEqual(signup.status_code, 201)

        with mock.patch("app.services.services.secrets.randbelow", return_value=424242):
            forgot = self.client.post("/api/auth/forgot-password", json={"email": email})
        self.assertEqual(forgot.status_code, 200)

        reset = self.client.post(
            "/api/auth/reset-password",
            json={"email": email, "code": "424242", "new_password": "1234567"},
        )
        self.assertIn(reset.status_code, (400, 422))

        # The rejected reset must leave the original password intact.
        login = self.client.post("/api/auth/login", json={"email": email, "password": "oldpass123"})
        self.assertEqual(login.status_code, 200)


if __name__ == "__main__":
    unittest.main()
