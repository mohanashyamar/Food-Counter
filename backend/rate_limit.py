"""Shared rate limiting for auth and abuse-prone endpoints.

Uses a MongoDB sliding-window store when configured (cross-process). Falls back
to an in-memory store for unit tests when no collection is configured.

X-Forwarded-For is only trusted when TRUST_PROXY=true (set behind a known reverse
proxy that strips/overwrites client-supplied XFF). Otherwise the peer address from
the socket is used so clients cannot rotate spoofed XFF values to bypass limits.
"""
from __future__ import annotations

import logging
import os
import time
from collections import defaultdict, deque
from datetime import datetime, timezone
from typing import Any, Deque, Dict, Optional

from fastapi import HTTPException, Request
from pymongo import ReturnDocument
from pymongo.errors import PyMongoError

_WINDOW_SECONDS = 60
_MAX_REQUESTS = 10
_MAX_MEMORY_KEYS = 10_000
_hits: Dict[str, Deque[float]] = defaultdict(deque)
_TRUST_PROXY = os.environ.get("TRUST_PROXY", "false").lower() == "true"
_col: Optional[Any] = None
log = logging.getLogger("rate_limit")

_AUTH_FAIL_CLOSED_MARKERS = (
    "login",
    "reset",
    "forgot",
    "mfa",
    "webauthn-login",
    "change-password",
    "first-login",
    "complete-setup",
)


def configure(collection: Any) -> None:
    """Attach the Mongo collection used for shared rate-limit state."""
    global _col
    _col = collection


def _client_ip(req: Request) -> str:
    if _TRUST_PROXY:
        forwarded = req.headers.get("x-forwarded-for")
        if forwarded:
            return forwarded.split(",")[0].strip()
    return req.client.host if req.client else "unknown"


def reset_hits_for_tests() -> None:
    """Clear in-memory buckets and detach Mongo (test helper only)."""
    global _col
    _hits.clear()
    _col = None


def _is_auth_sensitive_scope(scope: str) -> bool:
    return any(marker in scope for marker in _AUTH_FAIL_CLOSED_MARKERS)


def _prune_memory_buckets(now: float, window_seconds: int) -> None:
    stale = [
        key
        for key, bucket in _hits.items()
        if not bucket or bucket[-1] < now - window_seconds
    ]
    for key in stale:
        _hits.pop(key, None)
    if len(_hits) <= _MAX_MEMORY_KEYS:
        return
    # Evict oldest-idle keys first when over the hard cap.
    ordered = sorted(_hits.items(), key=lambda item: item[1][-1] if item[1] else 0.0)
    for key, _ in ordered[: len(_hits) - _MAX_MEMORY_KEYS]:
        _hits.pop(key, None)


async def _hit_memory(key: str, max_requests: int, window_seconds: int) -> None:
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
    _prune_memory_buckets(now, window_seconds)


async def _hit_mongo(
    key: str,
    max_requests: int,
    window_seconds: int,
    *,
    scope: str,
) -> None:
    now = time.time()
    cutoff = now - window_seconds
    expires_at = datetime.fromtimestamp(now + window_seconds, tz=timezone.utc)
    try:
        doc = await _col.find_one_and_update(
            {"_id": key},
            [
                {
                    "$set": {
                        "hits": {
                            "$concatArrays": [
                                {
                                    "$filter": {
                                        "input": {"$ifNull": ["$hits", []]},
                                        "as": "t",
                                        "cond": {"$gt": ["$$t", cutoff]},
                                    }
                                },
                                [now],
                            ]
                        },
                        "expires_at": expires_at,
                    }
                }
            ],
            upsert=True,
            return_document=ReturnDocument.AFTER,
        )
    except PyMongoError:
        log.exception("rate_limit mongo error for scope=%s key=%s", scope, key)
        if _is_auth_sensitive_scope(scope):
            raise HTTPException(
                status_code=503,
                detail="Service temporarily unavailable. Please try again.",
            )
        return
    hits = [float(t) for t in (doc or {}).get("hits", [])]
    if len(hits) > max_requests:
        retry_after = int(window_seconds - (now - hits[0])) + 1 if hits else window_seconds
        raise HTTPException(
            status_code=429,
            detail="Too many attempts. Please wait and try again.",
            headers={"Retry-After": str(max(retry_after, 1))},
        )


def rate_limit(
    scope: str,
    max_requests: int = _MAX_REQUESTS,
    window_seconds: int = _WINDOW_SECONDS,
):
    """Build a FastAPI dependency enforcing a per-IP sliding-window limit."""

    async def _dep(request: Request) -> None:
        key = f"{scope}:{_client_ip(request)}"
        if _col is not None:
            await _hit_mongo(key, max_requests, window_seconds, scope=scope)
        else:
            await _hit_memory(key, max_requests, window_seconds)

    return _dep
