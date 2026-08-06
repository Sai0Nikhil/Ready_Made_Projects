from __future__ import annotations

import logging
from datetime import datetime

# Kept importable for backwards compatibility: test suites patch
# ``app.services.services.secrets.randbelow`` to make reset codes deterministic.
# The module object is a singleton, so patching it here also affects the auth
# service module, which calls ``secrets.randbelow`` at runtime.
import secrets  # noqa: F401

from app.core.config import Settings, get_settings
from app.db.repositories import BaseRepository
from app.db.transactions import mongo_transaction  # noqa: F401  (re-export)
from app.services.auth import (  # noqa: F401  (re-exports)
    LOGIN_LOCKOUT_MINUTES,
    MAX_FAILED_LOGIN_ATTEMPTS,
    AuthService,
)
from app.services.catalog import CatalogService  # noqa: F401  (re-export)
from app.services.enterprise import (
    ACCESS_TOKEN_TTL_MINUTES,  # noqa: F401  (re-export, default only)
    REFRESH_TOKEN_TTL_DAYS,  # noqa: F401  (re-export, default only)
    AuditService,
    SystemService,
    TokenService,
)
from app.services.notifications import NotificationService  # noqa: F401  (re-export)
from app.services.pricing import PricingService  # noqa: F401  (re-export)
from app.services.requests import RequestService  # noqa: F401  (re-export)

logger = logging.getLogger("backend.services")


class AppServices:
    def __init__(self, settings: Settings):
        self.settings = settings
        self.notifications = NotificationService(settings)
        self.audit = AuditService()
        self.tokens = TokenService(settings)
        self.pricing = PricingService()
        self.auth = AuthService(settings, self.notifications, self.audit, self.tokens)
        self.catalog = CatalogService(settings)
        self.requests = RequestService(settings, self.pricing, self.notifications)
        self.system = SystemService(settings)


def purge_expired_auth_records() -> None:
    """Remove expired sessions, password resets, and OAuth states (best effort)."""
    cutoff = datetime.now().isoformat()
    for collection_name in ("auth_sessions", "password_resets", "oauth_states"):
        try:
            removed = BaseRepository(collection_name).delete_expired("expires_at", cutoff)
            if removed:
                logger.info("Purged %s expired records from %s", removed, collection_name)
        except Exception:
            logger.exception("Failed to purge expired records from %s", collection_name)


def build_services() -> AppServices:
    settings = get_settings()
    return AppServices(settings)
