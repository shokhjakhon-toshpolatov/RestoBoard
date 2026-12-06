"""In-memory sliding-window rate limits (per process). Enough for one server process; behind several workers or machines,
put the same limits in the reverse proxy or move the counters to Redis.

Client IP = request.client.host. Behind a reverse proxy run uvicorn with --proxy-headers --forwarded-allow-ips=<proxy ip>
so that this is the visitor's address and not the proxy's."""
from __future__ import annotations

import math
import threading
import time
from collections import deque

from fastapi import Request

from .errors import ApiError

_hits: dict[str, deque] = {}
_lock = threading.Lock()
_last_sweep = 0.0


def _sweep(now: float) -> None:
    """Drop idle keys now and then so the table cannot grow without bound."""
    global _last_sweep
    if now - _last_sweep < 60:
        return
    _last_sweep = now
    for k in [k for k, q in _hits.items() if not q or q[-1] < now - 3600]:
        del _hits[k]


def count(key: str, window: float) -> int:
    now = time.monotonic()
    with _lock:
        q = _hits.get(key)
        if not q:
            return 0
        while q and q[0] <= now - window:
            q.popleft()
        return len(q)


def hit(key: str, limit: int, window: float, record: bool = True) -> None:
    """Raise 429 if `key` already had `limit` hits in the last `window` seconds; otherwise record this one."""
    now = time.monotonic()
    with _lock:
        _sweep(now)
        q = _hits.setdefault(key, deque())
        while q and q[0] <= now - window:
            q.popleft()
        if len(q) >= limit:
            retry = max(1, math.ceil(q[0] + window - now))
            err = ApiError(429, "rate_limited", "Too many requests. Please wait a moment and try again.", retry_after=retry)
            err.headers = {"Retry-After": str(retry)}
            raise err
        if record:
            q.append(now)


def clear(key: str) -> None:
    with _lock:
        _hits.pop(key, None)


def reset() -> None:
    """Forget everything (tests)."""
    with _lock:
        _hits.clear()


def client_ip(request: Request) -> str:
    return request.client.host if request.client else "unknown"


def limit(name: str, times: int, seconds: float):
    """Dependency: at most `times` requests per `seconds` per client IP for this endpoint group."""
    def dep(request: Request) -> None:
        hit(f"{name}:{client_ip(request)}", times, seconds)
    return dep
