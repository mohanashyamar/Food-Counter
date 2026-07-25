"""Lightweight in-process rate limiting for auth endpoints.

This is a defense-in-depth measure. It is per-process (each worker keeps its own
window), so for multi-worker deployments pair it with a reverse-proxy / gateway
limit. It intentionally has no external dependency.

X-Forwarded-For is only trusted when TRUST_PROXY=true (set behind a known reverse
proxy that strips/overwrites client-supplied XFF). Otherwise the peer address from
the socket is used so clients cannot rotate spoofed XFF values to bypass limits.
"""
import os
import time
from collections import defaultdict, deque
from typing import Deque, Dict

from fastapi import HTTPException, Request

_WINDOW_SECONDS = 60
_MAX_REQUESTS = 10
_hits: Dict[str, Deque[float]] = defaultdict(deque)
_TRUST_PROXY = os.environ.get("TRUST_PROXY", "false").lower() == "true"


def _client_ip(req: Request) -> str:
    if _TRUST_PROXY:
        forwarded = req.headers.get("x-forwarded-for")
        if forwarded:
            return forwarded.split(",")[0].strip()
    return req.client.host if req.client else "unknown"


def reset_hits_for_tests() -> None:
    """Clear in-memory buckets (test helper only)."""
    _hits.clear()


def rate_limit(
    scope: str,
    max_requests: int = _MAX_REQUESTS,
    window_seconds: int = _WINDOW_SECONDS,
):
    """Build a FastAPI dependency enforcing a per-IP sliding-window limit."""

    async def _dep(request: Request) -> None:
        key = f"{scope}:{_client_ip(request)}"
        now = time.monotonic()
        bucket = _hits[key]
        cutoff = now - window_seconds
        while bucket and bucket[0] < cutoff:
            bucket.popleft()
        if len(bucket) >= max_requests:
            retry_after = int(window_seconds - (now - bucket[0])) + 1
            raise HTTPException(
                status_code=429,
                detail="Too many attempts. Please wait and try again.",
                headers={"Retry-After": str(retry_after)},
            )
        bucket.append(now)

    return _dep
