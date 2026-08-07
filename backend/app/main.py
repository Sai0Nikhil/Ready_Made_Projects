from __future__ import annotations

import asyncio
import ipaddress
import json
import logging
import math
import sys
import time
import uuid
from collections import defaultdict
from datetime import datetime, timezone
from typing import Any

from contextlib import asynccontextmanager

from fastapi import FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, Response

from app.api.routes import router as api_router
from app.core.config import get_settings
from app.core.context import get_request_id, set_request_context
from app.core.dependencies import get_services
from app.core.ratelimit import SlidingWindowRateLimiter
from app.services.services import build_services, purge_expired_auth_records
from database import db_wrapper

settings = get_settings()


class JsonLogFormatter(logging.Formatter):
    def format(self, record: logging.LogRecord) -> str:
        payload: dict[str, Any] = {
            "timestamp": datetime.now(timezone.utc).isoformat(),
            "level": record.levelname,
            "logger": record.name,
            "message": record.getMessage(),
        }
        for key in ("request_id", "trace_id", "client_ip", "method", "path", "status_code", "duration_ms"):
            value = getattr(record, key, None)
            if value is not None:
                payload[key] = value
        if record.exc_info:
            payload["exception"] = self.formatException(record.exc_info)
        return json.dumps(payload, default=str, separators=(",", ":"))


def configure_logging() -> None:
    root_logger = logging.getLogger()
    root_logger.handlers.clear()
    handler = logging.StreamHandler(sys.stdout)
    handler.setFormatter(JsonLogFormatter())
    root_logger.addHandler(handler)
    root_logger.setLevel(settings.log_level)
    for noisy_logger in ("uvicorn.access",):
        logging.getLogger(noisy_logger).handlers.clear()
        logging.getLogger(noisy_logger).propagate = True


configure_logging()
logger = logging.getLogger("backend.app")


class MetricsRegistry:
    def __init__(self) -> None:
        self.started_at = time.time()
        self.request_total: defaultdict[tuple[str, str, str], int] = defaultdict(int)
        self.request_latency_sum: defaultdict[tuple[str, str], float] = defaultdict(float)
        self.request_latency_count: defaultdict[tuple[str, str], int] = defaultdict(int)
        self.request_latency_buckets: defaultdict[tuple[str, str, float], int] = defaultdict(int)
        self.buckets = (0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1.0, 2.5, 5.0)

    def observe_request(self, method: str, route: str, status_code: int, duration_seconds: float) -> None:
        status_class = f"{int(status_code / 100)}xx"
        self.request_total[(method, route, status_class)] += 1
        self.request_latency_sum[(method, route)] += duration_seconds
        self.request_latency_count[(method, route)] += 1
        for bucket in self.buckets:
            if duration_seconds <= bucket:
                self.request_latency_buckets[(method, route, bucket)] += 1

    def render(self) -> str:
        lines = [
            "# HELP app_uptime_seconds Seconds since process start.",
            "# TYPE app_uptime_seconds gauge",
            f"app_uptime_seconds {time.time() - self.started_at:.3f}",
            "# HELP http_requests_total Total HTTP requests by route and status class.",
            "# TYPE http_requests_total counter",
        ]
        for (method, route, status_class), count in sorted(self.request_total.items()):
            lines.append(f'http_requests_total{{method="{method}",route="{route}",status_class="{status_class}"}} {count}')

        lines.extend(
            [
                "# HELP http_request_duration_seconds HTTP request duration histogram.",
                "# TYPE http_request_duration_seconds histogram",
            ]
        )
        for method, route in sorted(self.request_latency_count):
            cumulative = 0
            for bucket in self.buckets:
                cumulative += self.request_latency_buckets[(method, route, bucket)]
                lines.append(f'http_request_duration_seconds_bucket{{method="{method}",route="{route}",le="{bucket}"}} {cumulative}')
            count = self.request_latency_count[(method, route)]
            total = self.request_latency_sum[(method, route)]
            lines.append(f'http_request_duration_seconds_bucket{{method="{method}",route="{route}",le="+Inf"}} {count}')
            lines.append(f'http_request_duration_seconds_count{{method="{method}",route="{route}"}} {count}')
            lines.append(f'http_request_duration_seconds_sum{{method="{method}",route="{route}"}} {total:.6f}')

        lines.extend(
            [
                "# HELP app_database_connected Database readiness state, 1 when connected or mock mode is active.",
                "# TYPE app_database_connected gauge",
                f"app_database_connected {1 if getattr(db_wrapper, 'use_mock', False) or getattr(db_wrapper, 'client', None) is not None else 0}",
                "# HELP app_database_mock_mode Database mock mode state, 1 when JSON mock storage is active.",
                "# TYPE app_database_mock_mode gauge",
                f"app_database_mock_mode {1 if getattr(db_wrapper, 'use_mock', False) else 0}",
            ]
        )
        return "\n".join(lines) + "\n"


SECURITY_HEADERS = {
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "X-XSS-Protection": "0",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=()",
    "Cross-Origin-Opener-Policy": "same-origin",
    "Cross-Origin-Resource-Policy": "same-origin",
    "Content-Security-Policy": (
        "default-src 'self'; "
        "script-src 'self'; "
        "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://api.fontshare.com; "
        "font-src 'self' data: https://fonts.gstatic.com https://api.fontshare.com https://cdn.fontshare.com; "
        "img-src 'self' data:; "
        "connect-src 'self'; "
        "object-src 'none'; "
        "base-uri 'self'; "
        "form-action 'self'; "
        "frame-ancestors 'none'; "
        "upgrade-insecure-requests"
    ),
    "Strict-Transport-Security": "max-age=31536000; includeSubDomains",
}


def create_app() -> FastAPI:
    @asynccontextmanager
    async def lifespan(_: FastAPI):
        logger.info("Bootstrapping backend services")
        db_wrapper.ensure_indexes()
        services = get_services_from_app(app)
        services.pricing.warm_up()
        services.auth.seed_admin_user()
        purge_expired_auth_records()
        purge_task = _start_auth_purge_task()
        yield
        if purge_task is not None:
            purge_task.cancel()
            try:
                await purge_task
            except asyncio.CancelledError:
                pass
        client = getattr(db_wrapper, "client", None)
        if client is not None:
            client.close()
        logger.info("Backend shutdown complete")

    app = FastAPI(
        title=settings.app_name,
        description=settings.app_description,
        version=settings.api_version,
        lifespan=lifespan,
    )

    app.state.services = build_services()
    app.state.rate_limiter = SlidingWindowRateLimiter(window_seconds=60)
    app.state.metrics = MetricsRegistry()

    app.add_middleware(
        CORSMiddleware,
        allow_origins=list(settings.cors_origins),
        allow_credentials=False,
        allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
        allow_headers=["Authorization", "Content-Type", "X-Request-ID", "traceparent"],
        expose_headers=["X-Request-ID", "X-Trace-ID", "X-Response-Time-ms"],
    )

    @app.middleware("http")
    async def request_observability_middleware(request: Request, call_next):
        request_id = request.headers.get("X-Request-ID") or str(uuid.uuid4())
        trace_id = _extract_trace_id(request.headers.get("traceparent")) or request_id.replace("-", "")
        client_ip = _effective_client_ip(request)
        set_request_context(request_id, client_ip, trace_id)
        request.state.request_id = request_id
        request.state.trace_id = trace_id

        allowed, retry_after = _rate_limit_allow(app, request)
        if not allowed:
            response = JSONResponse(status_code=429, content={"success": False, "message": "Too many requests"})
            response.headers["Retry-After"] = str(retry_after)
            _apply_common_headers(response, request_id, trace_id, 0.0)
            app.state.metrics.observe_request(request.method, "rate_limited", 429, 0.0)
            logger.info(
                "Rate limit exceeded",
                extra={"request_id": request_id, "client_ip": client_ip, "method": request.method, "path": request.url.path},
            )
            return response

        started_at = time.perf_counter()
        status_code = 500
        try:
            response = await call_next(request)
            status_code = response.status_code
            return response
        except Exception:
            logger.exception(
                "Unhandled request failure",
                extra={"request_id": request_id, "trace_id": trace_id, "client_ip": client_ip, "method": request.method, "path": request.url.path},
            )
            raise
        finally:
            elapsed_seconds = time.perf_counter() - started_at
            route = _route_template(request)
            app.state.metrics.observe_request(request.method, route, status_code, elapsed_seconds)
            if "response" in locals():
                _apply_common_headers(response, request_id, trace_id, elapsed_seconds)
            logger.info(
                "HTTP request completed",
                extra={
                    "request_id": request_id,
                    "trace_id": trace_id,
                    "client_ip": client_ip,
                    "method": request.method,
                    "path": route,
                    "status_code": status_code,
                    "duration_ms": round(elapsed_seconds * 1000, 2),
                },
            )

    @app.exception_handler(HTTPException)
    async def http_exception_handler(_: Request, exc: HTTPException):
        return JSONResponse(status_code=exc.status_code, content={"success": False, "message": exc.detail}, headers={"X-Request-ID": get_request_id() or str(uuid.uuid4())})

    @app.exception_handler(RequestValidationError)
    async def validation_exception_handler(_: Request, exc: RequestValidationError):
        # Error payloads echo the offending input; non-finite floats (inf/nan)
        # are not JSON-serializable and would otherwise turn the 422 into a 500.
        return JSONResponse(status_code=422, content={"detail": _json_safe(exc.errors())}, headers={"X-Request-ID": get_request_id() or str(uuid.uuid4())})

    @app.exception_handler(Exception)
    async def unhandled_exception_handler(_: Request, exc: Exception):
        logger.exception("Unhandled application exception: %s", exc)
        return JSONResponse(status_code=500, content={"success": False, "message": "Internal server error"}, headers={"X-Request-ID": get_request_id() or str(uuid.uuid4())})

    @app.get(f"{settings.api_prefix}/metrics", include_in_schema=False)
    def metrics():
        return Response(app.state.metrics.render(), media_type="text/plain; version=0.0.4; charset=utf-8")

    for prefix in (settings.api_prefix, f"{settings.api_prefix}/v1"):
        app.include_router(api_router, prefix=prefix)

    return app


def get_services_from_app(app: FastAPI):
    return app.state.services


def _start_auth_purge_task() -> asyncio.Task | None:
    """Periodic sweeper for expired sessions/resets/OAuth states.

    The startup purge only runs once; without this, expired records accumulate
    until the next deploy. Interval is settings-driven; <= 0 disables it.
    """
    if settings.auth_purge_interval_minutes <= 0:
        return None

    async def _purge_loop() -> None:
        interval_seconds = settings.auth_purge_interval_minutes * 60
        while True:
            await asyncio.sleep(interval_seconds)
            try:
                await asyncio.to_thread(purge_expired_auth_records)
            except Exception:
                logger.exception("Periodic auth-record purge failed")

    return asyncio.create_task(_purge_loop())


def _json_safe(value: Any) -> Any:
    if value is None or isinstance(value, (str, int, bool)):
        return value
    if isinstance(value, float):
        return value if math.isfinite(value) else str(value)
    if isinstance(value, dict):
        return {key: _json_safe(item) for key, item in value.items()}
    if isinstance(value, (list, tuple)):
        return [_json_safe(item) for item in value]
    # Exceptions and other non-JSON-native objects (e.g. ctx.error on
    # model-validator failures) degrade to their string form.
    return str(value)


def _apply_common_headers(response: Response, request_id: str, trace_id: str, elapsed_seconds: float) -> None:
    response.headers["X-Request-ID"] = request_id
    response.headers["X-Trace-ID"] = trace_id
    response.headers["X-Response-Time-ms"] = f"{elapsed_seconds * 1000:.2f}"
    for header, value in SECURITY_HEADERS.items():
        response.headers.setdefault(header, value)


def _extract_trace_id(traceparent: str | None) -> str | None:
    if not traceparent:
        return None
    parts = traceparent.split("-")
    if len(parts) >= 4 and len(parts[1]) == 32:
        return parts[1]
    return None


def _route_template(request: Request) -> str:
    route = request.scope.get("route")
    return getattr(route, "path", "unmatched")


def _trusted_proxy_networks() -> tuple:
    networks = []
    for entry in settings.trusted_proxies:
        try:
            networks.append(ipaddress.ip_network(entry, strict=False))
        except ValueError:
            logger.warning("Ignoring invalid TRUSTED_PROXIES entry: %s", entry)
    return tuple(networks)


_TRUSTED_PROXY_NETWORKS = _trusted_proxy_networks()


def _effective_client_ip(request: Request) -> str:
    """Direct peer IP, unless the peer is a configured trusted proxy — then the
    client IP comes from X-Forwarded-For. With a single trusted hop appending
    to the header (the nginx reference proxy), the right-most entry is the one
    the proxy took from the TCP connection, so client-forged entries are ignored.
    """
    peer = request.client.host if request.client else "unknown"
    if not _TRUSTED_PROXY_NETWORKS or peer == "unknown":
        return peer
    try:
        peer_addr = ipaddress.ip_address(peer)
    except ValueError:
        return peer
    if not any(peer_addr in network for network in _TRUSTED_PROXY_NETWORKS):
        return peer
    forwarded_for = request.headers.get("X-Forwarded-For")
    if not forwarded_for:
        return peer
    return forwarded_for.split(",")[-1].strip() or peer


def _rate_limit_allow(app: FastAPI, request: Request) -> tuple[bool, int]:
    if not settings.rate_limit_enabled:
        return True, 0
    key = f"{_effective_client_ip(request)}:{request.url.path}"
    limit = settings.rate_limit_auth_per_minute if "/auth/" in request.url.path else settings.rate_limit_per_minute
    return app.state.rate_limiter.allow(key, limit)


app = create_app()
