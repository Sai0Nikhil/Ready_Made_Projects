#!/usr/bin/env python3
"""Validate deployment environment files for the ReadyMade Projects stack.

Usage:
    python deploy/validate_env.py backend/.env.production
    python deploy/validate_env.py frontend-admin/.env.production --frontend

Exit code 0 means valid; 1 means one or more validation errors were found.
Standards enforced (backend files):
  - required keys present, no empty required values
  - JWT_SECRET: min 32 chars, not a known-weak value, reasonable entropy
  - ADMIN_DEFAULT_PASSWORD: min 12 chars, never the shipped default
  - URLs well-formed (http/https), MONGO_URI has a mongodb scheme
  - ports are integers in 1-65535 and never duplicated within a file
  - hostnames/domains well-formed (localhost and IPs allowed)
  - SMTP and Google OAuth credentials are all-or-nothing
  - APP_ENV=production applies the same strictness as app/core/config.py
"""
from __future__ import annotations

import re
import sys
from urllib.parse import urlparse

WEAK_SECRETS = {
    "secret", "changeme", "change-me", "change-me-in-production", "password",
    "jwt-secret", "jwt_secret", "0123456789", "abcdefghijklmnopqrstuvwxyz",
    "ci-build-only-not-a-real-secret-0123456789",
}
EMAIL_RE = re.compile(r"^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$")
HOST_RE = re.compile(
    r"^(localhost|(\d{1,3}\.){3}\d{1,3}|[A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?"
    r"(\.[A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?)*)$"
)
LOG_LEVELS = {"DEBUG", "INFO", "WARNING", "ERROR", "CRITICAL"}
BACKEND_REQUIRED = [
    "APP_ENV", "JWT_SECRET", "ADMIN_EMAIL", "ADMIN_DEFAULT_PASSWORD",
    "MONGO_URI", "MONGO_DB_NAME", "CORS_ORIGINS",
    "FRONTEND_CUSTOMER_URL", "FRONTEND_ADMIN_URL",
]
URL_KEYS = ["FRONTEND_CUSTOMER_URL", "FRONTEND_ADMIN_URL", "GOOGLE_REDIRECT_URI"]
INT_KEYS = ["MONGO_MAX_POOL_SIZE", "MONGO_MIN_POOL_SIZE",
            "MONGO_SERVER_SELECTION_TIMEOUT_MS", "PASSWORD_HASH_ITERATIONS"]
PORT_KEYS = ["SMTP_PORT", "BACKEND_PORT", "CUSTOMER_PORT", "ADMIN_PORT",
             "NGINX_HTTP_PORT", "NGINX_HTTPS_PORT", "MONGO_PORT"]


def load_env(path: str) -> dict[str, str]:
    values: dict[str, str] = {}
    with open(path, encoding="utf-8") as handle:
        for lineno, raw in enumerate(handle, 1):
            line = raw.strip()
            if not line or line.startswith("#"):
                continue
            if "=" not in line:
                print(f"error: line {lineno}: not a KEY=VALUE pair: {line!r}")
                values[f"__bad_line_{lineno}"] = line
                continue
            key, _, value = line.partition("=")
            values[key.strip()] = value.strip().strip('"').strip("'")
    return values


def is_valid_url(value: str, allow_relative: bool = False) -> bool:
    if allow_relative and value.startswith("/"):
        return True
    parsed = urlparse(value)
    return parsed.scheme in ("http", "https") and bool(parsed.netloc)


def check(errors: list[str], condition: bool, message: str) -> None:
    if not condition:
        errors.append(message)


def validate_backend(env: dict[str, str]) -> list[str]:
    errors: list[str] = []
    production = env.get("APP_ENV", "").strip().lower() in ("prod", "production")

    for key in BACKEND_REQUIRED:
        check(errors, key in env, f"missing required key: {key}")
        if key in env and key != "JWT_SECRET":
            check(errors, bool(env[key]), f"{key} must not be empty")

    jwt = env.get("JWT_SECRET", "")
    if production or jwt:
        check(errors, len(jwt) >= 32, f"JWT_SECRET too weak: {len(jwt)} chars (min 32)")
        check(errors, jwt.lower() not in WEAK_SECRETS, "JWT_SECRET is a known-weak value")
        check(errors, len(set(jwt)) >= 16, "JWT_SECRET entropy too low (repetitive value)")

    check(errors, bool(EMAIL_RE.match(env.get("ADMIN_EMAIL", ""))),
          f"ADMIN_EMAIL is not a valid email: {env.get('ADMIN_EMAIL')!r}")

    admin_pw = env.get("ADMIN_DEFAULT_PASSWORD", "")
    check(errors, admin_pw != "change-me-in-production",
          "ADMIN_DEFAULT_PASSWORD is still the shipped default")
    check(errors, len(admin_pw) >= 12,
          f"ADMIN_DEFAULT_PASSWORD too weak: {len(admin_pw)} chars (min 12)")

    check(errors, env.get("MONGO_URI", "").startswith(("mongodb://", "mongodb+srv://")),
          f"MONGO_URI has an invalid scheme: {env.get('MONGO_URI')!r}")

    for key in URL_KEYS:
        value = env.get(key, "")
        if value:
            check(errors, is_valid_url(value), f"{key} is not a valid http(s) URL: {value!r}")
            host = urlparse(value).hostname or ""
            check(errors, bool(HOST_RE.match(host)), f"{key} has a bad domain: {host!r}")

    origins = [o.strip() for o in env.get("CORS_ORIGINS", "").split(",") if o.strip()]
    check(errors, bool(origins), "CORS_ORIGINS must not be empty")
    for origin in origins:
        check(errors, is_valid_url(origin), f"CORS_ORIGINS entry invalid: {origin!r}")
    if production:
        check(errors, "*" not in origins, "wildcard CORS origin not allowed in production")

    smtp_user, smtp_pw = env.get("SMTP_USER", ""), env.get("SMTP_PASSWORD", "")
    check(errors, bool(smtp_user) == bool(smtp_pw),
          "SMTP_USER and SMTP_PASSWORD must be set together (or both empty = simulated email)")
    google_id, google_secret = env.get("GOOGLE_CLIENT_ID", ""), env.get("GOOGLE_CLIENT_SECRET", "")
    check(errors, bool(google_id) == bool(google_secret),
          "GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET must be set together (or both empty = OAuth disabled)")

    seen_ports: dict[str, str] = {}
    for key in PORT_KEYS:
        value = env.get(key, "")
        if not value:
            continue
        check(errors, value.isdigit() and 1 <= int(value) <= 65535,
              f"{key} is not a valid port: {value!r}")
        if value.isdigit():
            check(errors, value not in seen_ports,
                  f"duplicate port {value}: {key} conflicts with {seen_ports.get(value)}")
            seen_ports[value] = key

    for key in INT_KEYS:
        value = env.get(key, "")
        if value:
            check(errors, value.lstrip("-").isdigit(), f"{key} must be an integer: {value!r}")
    iterations = env.get("PASSWORD_HASH_ITERATIONS", "")
    if iterations.isdigit():
        check(errors, int(iterations) >= 100_000,
              f"PASSWORD_HASH_ITERATIONS too low: {iterations} (min 100000)")

    level = env.get("LOG_LEVEL", "INFO").upper()
    check(errors, level in LOG_LEVELS, f"LOG_LEVEL invalid: {level!r}")
    check(errors, env.get("APP_ENV", "").lower() in ("development", "production", "dev", "prod", "test"),
          f"APP_ENV unrecognized: {env.get('APP_ENV')!r}")
    return errors


def validate_frontend(env: dict[str, str]) -> list[str]:
    errors: list[str] = []
    base = env.get("VITE_API_BASE", "")
    check(errors, bool(base), "VITE_API_BASE must not be empty")
    if base:
        check(errors, is_valid_url(base, allow_relative=True),
              f"VITE_API_BASE is not a valid URL or absolute path: {base!r}")
        check(errors, not base.endswith("/"), "VITE_API_BASE must not have a trailing slash")
    return errors


def main() -> int:
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    frontend = "--frontend" in sys.argv
    if not args:
        print(__doc__)
        return 2
    path = args[0]
    env = load_env(path)
    errors = validate_frontend(env) if frontend else validate_backend(env)
    for key, value in env.items():
        if key.startswith("__bad_line_"):
            errors.append(f"unparseable line: {value!r}")
    if errors:
        print(f"FAIL {path}")
        for error in errors:
            print(f"  - {error}")
        return 1
    print(f"OK   {path}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
