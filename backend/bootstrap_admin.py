"""Provisional first-admin bootstrap (admin / admin) until setup completes.

On startup:
- Empty DB → create provisional admin ``admin`` / ``admin`` with ``must_complete_setup``.
- Only incomplete provisional users → wipe and recreate (restart from the beginning).
- Any completed/normal user exists → no-op.

First login must call ``POST /auth/complete-setup`` with a real email + password.
Until that succeeds, credentials remain ``admin`` / ``admin``.
"""
from __future__ import annotations

import logging
import secrets
from typing import Any, Callable, Optional

from security import hash_password

log = logging.getLogger(__name__)

PROVISIONAL_LOGIN = "admin"
PROVISIONAL_PASSWORD = "admin"
PROVISIONAL_NAME = "Provisional Admin"
PROVISIONAL_CODE = "ADM001"


def build_provisional_admin_doc(*, now_iso: str, user_id: Optional[str] = None) -> dict:
    """Return the Mongo document for the provisional first admin."""
    return {
        "id": user_id or secrets.token_hex(8),
        "email": PROVISIONAL_LOGIN,
        "name": PROVISIONAL_NAME,
        "employee_code": PROVISIONAL_CODE,
        "department": "Facilities",
        "phone": "",
        "role": "admin",
        "status": "active",
        "password_hash": hash_password(PROVISIONAL_PASSWORD),
        "password_set": False,
        "must_complete_setup": True,
        "temp_password": None,
        "token_version": 0,
        "created_at": now_iso,
    }


async def ensure_provisional_admin(
    users_col: Any,
    *,
    now_iso: Callable[[], str],
    sessions_col: Any = None,
) -> str:
    """Ensure provisional admin exists when setup is incomplete.

    Returns one of: ``created``, ``reset``, ``skipped``.
    """
    total = await users_col.count_documents({})
    if total == 0:
        await users_col.insert_one(build_provisional_admin_doc(now_iso=now_iso()))
        log.warning(
            "Created provisional admin — login with %s / %s and complete first-time setup",
            PROVISIONAL_LOGIN,
            PROVISIONAL_PASSWORD,
        )
        return "created"
    incomplete = await users_col.count_documents({"must_complete_setup": True})
    if incomplete == total:
        await users_col.delete_many({})
        if sessions_col is not None:
            await sessions_col.delete_many({})
        await users_col.insert_one(build_provisional_admin_doc(now_iso=now_iso()))
        log.warning(
            "First-time setup was incomplete — reset to provisional admin %s / %s",
            PROVISIONAL_LOGIN,
            PROVISIONAL_PASSWORD,
        )
        return "reset"
    return "skipped"
