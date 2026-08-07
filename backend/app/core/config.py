from __future__ import annotations

from dataclasses import dataclass
from datetime import date
from functools import lru_cache
import os
from typing import Tuple


def _int_env(name: str, default: int) -> int:
    raw_value = os.getenv(name)
    if raw_value is None:
        return default
    try:
        return int(raw_value)
    except ValueError:
        raise ValueError(f"{name} must be an integer") from None


def _csv_env(name: str, default: str) -> Tuple[str, ...]:
    raw_value = os.getenv(name, default)
    return tuple(item.strip() for item in raw_value.split(",") if item.strip())


@dataclass(frozen=True)
class Settings:
    app_name: str = "ReadyMade Projects API"
    app_description: str = "Course/project marketplace with ML price estimation, WhatsApp ordering, and delivery tracking."
    api_version: str = "1.0.0"
    api_prefix: str = "/api"
    environment: str = os.getenv("APP_ENV", os.getenv("ENVIRONMENT", "development")).strip().lower()
    admin_default_password: str = os.getenv("ADMIN_DEFAULT_PASSWORD", "change-me-in-production")
    admin_email: str = os.getenv("ADMIN_EMAIL", "admin@platform.com")
    frontend_customer_url: str = os.getenv("FRONTEND_CUSTOMER_URL", "http://localhost:5173")
    frontend_admin_url: str = os.getenv("FRONTEND_ADMIN_URL", "http://localhost:5174")
    google_client_id: str = os.getenv("GOOGLE_CLIENT_ID", "")
    google_client_secret: str = os.getenv("GOOGLE_CLIENT_SECRET", "")
    google_redirect_uri: str = os.getenv("GOOGLE_REDIRECT_URI", "http://localhost:8000/api/auth/callback")
    jwt_secret: str = os.getenv("JWT_SECRET", "")
    smtp_host: str = os.getenv("SMTP_HOST", "smtp.gmail.com")
    smtp_port: int = int(os.getenv("SMTP_PORT", "587"))
    smtp_user: str = os.getenv("SMTP_USER", "")
    smtp_password: str = os.getenv("SMTP_PASSWORD", "")
    email_log_file: str = os.getenv("EMAIL_LOG_FILE", os.path.join(os.path.dirname(__file__), "..", "..", "simulated_emails.log"))
    mongo_uri: str = os.getenv("MONGO_URI", "mongodb://mongodb:27017")
    mongo_db_name: str = os.getenv("MONGO_DB_NAME", "course_project_platform")
    mongo_max_pool_size: int = _int_env("MONGO_MAX_POOL_SIZE", 50)
    mongo_min_pool_size: int = _int_env("MONGO_MIN_POOL_SIZE", 0)
    mongo_server_selection_timeout_ms: int = _int_env("MONGO_SERVER_SELECTION_TIMEOUT_MS", 2000)
    cors_origins: Tuple[str, ...] = _csv_env(
        "CORS_ORIGINS",
        "http://localhost:5173,http://localhost:5174,http://localhost:3000",
    )
    password_reset_expiry_minutes: int = 15
    password_reset_max_attempts: int = 5
    access_token_ttl_minutes: int = _int_env("ACCESS_TOKEN_TTL_MINUTES", 15)
    refresh_token_ttl_days: int = _int_env("REFRESH_TOKEN_TTL_DAYS", 7)
    oauth_state_ttl_minutes: int = 10
    request_delivery_days: int = 3
    password_min_length: int = 8
    rate_limit_enabled: bool = os.getenv("RATE_LIMIT_ENABLED", "true").strip().lower() in {"1", "true", "yes"}
    rate_limit_per_minute: int = _int_env("RATE_LIMIT_PER_MINUTE", 30)
    rate_limit_auth_per_minute: int = _int_env("RATE_LIMIT_AUTH_PER_MINUTE", 10)
    # Proxy IPs/CIDRs whose X-Forwarded-For header is trusted for client-IP
    # resolution (rate limiting, audit). Empty = never trust the header.
    trusted_proxies: Tuple[str, ...] = _csv_env("TRUSTED_PROXIES", "")
    catalog_cache_ttl_seconds: int = _int_env("CATALOG_CACHE_TTL_SECONDS", 60)
    auth_purge_interval_minutes: int = _int_env("AUTH_PURGE_INTERVAL_MINUTES", 60)
    legacy_auth_sunset: str = os.getenv("LEGACY_AUTH_SUNSET", "2027-01-01")
    default_page_size: int = 20
    max_page_size: int = 100
    log_level: str = os.getenv("LOG_LEVEL", "INFO").upper()
    otel_service_name: str = os.getenv("OTEL_SERVICE_NAME", "readymade-projects-api")

    @property
    def is_production(self) -> bool:
        return self.environment in {"prod", "production"}

    @property
    def legacy_auth_sunset_date(self) -> date:
        """Legacy raw-session-token auth is rejected after this date.
        An unparseable value fails closed (legacy path disabled)."""
        try:
            return date.fromisoformat(self.legacy_auth_sunset)
        except ValueError:
            return date.min

    def validate(self) -> None:
        errors = []
        if self.is_production and self.admin_default_password == "change-me-in-production":
            errors.append("ADMIN_DEFAULT_PASSWORD must be set in production")
        if self.is_production and len(self.jwt_secret) < 32:
            errors.append("JWT_SECRET must be at least 32 characters in production")
        if self.is_production and not self.admin_email:
            errors.append("ADMIN_EMAIL must be set in production")
        if self.is_production and not self.cors_origins:
            errors.append("CORS_ORIGINS must not be empty in production")
        if self.is_production and "*" in self.cors_origins:
            errors.append("Wildcard CORS origins are not allowed in production")
        if errors:
            raise ValueError("; ".join(errors))


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    settings = Settings()
    settings.validate()
    return settings
