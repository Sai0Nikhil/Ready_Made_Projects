from __future__ import annotations

import pytest

from main import app


@pytest.fixture(autouse=True)
def reset_rate_limiter():
    """Isolate the in-memory rate limiter between tests.

    The limiter is per-process, so without a reset, requests from earlier
    tests (across modules sharing the singleton app) can push later tests
    over the limit and produce spurious 429s.
    """
    limiter = getattr(app.state, "rate_limiter", None)
    if limiter is not None:
        limiter.reset()
    yield
