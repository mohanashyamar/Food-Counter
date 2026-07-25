"""Opaque server-side session store (MongoDB).

Sessions are identified by a high-entropy id stored only in an httpOnly cookie.
Logout, password change, and idle/absolute expiry revoke access immediately.
"""
from __future__ import annotations

import os
import secrets
from datetime import datetime, timedelta, timezone
from typing import Any, Optional

SESSION_TTL_MINUTES = int(os.environ.get("SESSION_TTL_MINUTES", "720"))  # 12h absolute
SESSION_IDLE_MINUTES = int(os.environ.get("SESSION_IDLE_MINUTES", "30"))

_sessions_col = None


def init_sessions(collection) -> None:
    global _sessions_col
    _sessions_col = collection


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _require_col():
    if _sessions_col is None:
        raise RuntimeError("session store not initialized")
    return _sessions_col


async def create_session(user_id: str, *, role: str, mfa_verified: bool = False) -> dict[str, Any]:
    col = _require_col()
    now = _now()
    session = {
        "id": secrets.token_urlsafe(32),
        "user_id": user_id,
        "role": role,
        "created_at": now,
        "last_seen_at": now,
        "expires_at": now + timedelta(minutes=SESSION_TTL_MINUTES),
        "revoked": False,
        "mfa_verified": mfa_verified,
    }
    await col.insert_one(session)
    return session


async def get_session(session_id: str) -> Optional[dict[str, Any]]:
    col = _require_col()
    return await col.find_one({"id": session_id, "revoked": False})


async def touch_session(session_id: str) -> Optional[dict[str, Any]]:
    """Sliding idle window: extend last_seen; reject if absolute or idle expired."""
    col = _require_col()
    now = _now()
    doc = await col.find_one({"id": session_id, "revoked": False})
    if not doc:
        return None
    if doc["expires_at"].replace(tzinfo=timezone.utc) < now:
        await col.update_one({"id": session_id}, {"$set": {"revoked": True}})
        return None
    last = doc["last_seen_at"]
    if last.tzinfo is None:
        last = last.replace(tzinfo=timezone.utc)
    if last + timedelta(minutes=SESSION_IDLE_MINUTES) < now:
        await col.update_one({"id": session_id}, {"$set": {"revoked": True}})
        return None
    await col.update_one({"id": session_id}, {"$set": {"last_seen_at": now}})
    doc["last_seen_at"] = now
    return doc


async def revoke_session(session_id: str) -> None:
    col = _require_col()
    await col.update_one({"id": session_id}, {"$set": {"revoked": True}})


async def revoke_all_user_sessions(user_id: str) -> int:
    col = _require_col()
    result = await col.update_many(
        {"user_id": user_id, "revoked": False},
        {"$set": {"revoked": True}},
    )
    return int(result.modified_count)


async def mark_mfa_verified(session_id: str) -> None:
    col = _require_col()
    await col.update_one({"id": session_id}, {"$set": {"mfa_verified": True}})
