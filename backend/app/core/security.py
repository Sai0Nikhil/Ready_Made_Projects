from __future__ import annotations

import hashlib
import hmac
import os
import secrets


PASSWORD_HASH_ALGORITHM = "pbkdf2_sha256"
PASSWORD_HASH_ITERATIONS = int(os.getenv("PASSWORD_HASH_ITERATIONS", "310000"))

# Blocklist of very common passwords (exact, case-insensitive match).
# Deliberately short and conservative: length remains the primary strength
# signal (NIST 800-63B), this only rejects the most predictable choices.
COMMON_PASSWORDS = frozenset(
    {
        "password",
        "password1",
        "passw0rd",
        "qwerty123",
        "letmein123",
        "welcome123",
        "admin12345",
        "iloveyou123",
        "monkey123",
        "dragon123",
        "football123",
        "sunshine123",
        "master123",
    }
)


def hash_password(password: str, salt: str | None = None) -> str:
    if not salt:
        salt = secrets.token_hex(16)
    key = hashlib.pbkdf2_hmac(
        "sha256",
        password.encode("utf-8"),
        salt.encode("utf-8"),
        PASSWORD_HASH_ITERATIONS,
    )
    return f"{PASSWORD_HASH_ALGORITHM}${PASSWORD_HASH_ITERATIONS}${salt}${key.hex()}"


def verify_password(password: str, hashed_value: str | None) -> bool:
    if not hashed_value:
        return False
    try:
        if "$" in hashed_value:
            algorithm, iterations, salt, expected_hash = hashed_value.split("$", 3)
            if algorithm != PASSWORD_HASH_ALGORITHM:
                return False
            key = hashlib.pbkdf2_hmac(
                "sha256",
                password.encode("utf-8"),
                salt.encode("utf-8"),
                int(iterations),
            ).hex()
            return hmac.compare_digest(key, expected_hash)

        if ":" in hashed_value:
            salt, expected_hash = hashed_value.split(":", 1)
            key = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt.encode("utf-8"), 100000).hex()
            return hmac.compare_digest(key, expected_hash)
        return False
    except Exception:
        return False


def normalize_email(email: str) -> str:
    return email.strip().lower()


def validate_password_strength(password: str, email: str | None = None, min_length: int = 8) -> str:
    """Enforce the password policy. Raises ValueError on violation."""
    if len(password) < min_length:
        raise ValueError(f"Password must be at least {min_length} characters long")
    if len(set(password)) == 1:
        raise ValueError("Password must not be a single repeated character")
    if password.lower() in COMMON_PASSWORDS:
        raise ValueError("Password is too common; choose a less predictable one")
    if email:
        local_part = email.split("@", 1)[0].strip().lower()
        if len(local_part) >= 3 and local_part in password.lower():
            raise ValueError("Password must not contain your email address")
    return password
