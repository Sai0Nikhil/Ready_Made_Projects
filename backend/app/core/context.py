from __future__ import annotations

from contextvars import ContextVar

request_id_context: ContextVar[str | None] = ContextVar("request_id", default=None)
client_ip_context: ContextVar[str | None] = ContextVar("client_ip", default=None)
trace_id_context: ContextVar[str | None] = ContextVar("trace_id", default=None)


def set_request_context(request_id: str, client_ip: str | None = None, trace_id: str | None = None) -> None:
    request_id_context.set(request_id)
    client_ip_context.set(client_ip)
    trace_id_context.set(trace_id)


def get_request_id() -> str | None:
    return request_id_context.get()


def get_client_ip() -> str | None:
    return client_ip_context.get()


def get_trace_id() -> str | None:
    return trace_id_context.get()
