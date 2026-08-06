from __future__ import annotations

import threading
from collections import defaultdict, deque
from datetime import datetime, timedelta, timezone


class SlidingWindowRateLimiter:
    """In-process sliding-window rate limiter.

    Thread-safe and suitable for a single uvicorn worker. Multi-instance
    deployments should move this state to a shared store (e.g. Redis);
    until then, per-instance limits apply.
    """

    # Hard bound on tracked keys so a flood of unique client keys cannot
    # grow memory without limit.
    MAX_TRACKED_KEYS = 10_000

    def __init__(self, window_seconds: int = 60) -> None:
        self._window = timedelta(seconds=window_seconds)
        self._entries: defaultdict[str, deque] = defaultdict(deque)
        self._lock = threading.Lock()

    def allow(self, key: str, limit: int) -> tuple[bool, int]:
        """Record one hit for `key`. Returns (allowed, retry_after_seconds)."""
        now = datetime.now(timezone.utc)
        with self._lock:
            if key not in self._entries and len(self._entries) >= self.MAX_TRACKED_KEYS:
                self._evict_stale(now)
                if len(self._entries) >= self.MAX_TRACKED_KEYS:
                    # Still saturated with fresh keys: reset rather than grow
                    # unboundedly (momentarily fail-open beats a memory leak).
                    self._entries.clear()
            entries = self._entries[key]
            while entries and now - entries[0] > self._window:
                entries.popleft()
            if not entries:
                # All timestamps expired: drop the key so idle clients do not accumulate.
                self._entries.pop(key, None)
                entries = self._entries[key]
            if len(entries) >= limit:
                retry_after = max(1, int((entries[0] + self._window - now).total_seconds()))
                return False, retry_after
            entries.append(now)
            return True, 0

    def _evict_stale(self, now: datetime) -> None:
        for key in list(self._entries):
            entries = self._entries[key]
            while entries and now - entries[0] > self._window:
                entries.popleft()
            if not entries:
                self._entries.pop(key, None)

    def reset(self) -> None:
        """Drop all recorded hits (used by tests to isolate cases)."""
        with self._lock:
            self._entries.clear()
