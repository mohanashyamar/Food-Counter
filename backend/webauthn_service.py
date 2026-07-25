"""WebAuthn / passkey enrollment and login.

Feature is gated by WEBAUTHN_ENABLED. When disabled, status reports false and
mutating/auth endpoints raise HTTP 503 so the rest of the app can still boot.
"""
from __future__ import annotations

import os
from datetime import datetime, timezone
from typing import Any, Optional

from fastapi import HTTPException

from secrets_provider import get_secret

_credentials = None
_challenges = None


def init_webauthn(credentials_col, challenges_col) -> None:
    global _credentials, _challenges
    _credentials = credentials_col
    _challenges = challenges_col


def is_enabled() -> bool:
    raw = get_secret("WEBAUTHN_ENABLED", os.environ.get("WEBAUTHN_ENABLED", "false"))
    return str(raw or "false").strip().lower() in {"1", "true", "yes", "on"}


def require_enabled() -> None:
    if not is_enabled():
        raise HTTPException(503, "Passkeys are not enabled on this server")


def _rp_id() -> str:
    return get_secret("WEBAUTHN_RP_ID", os.environ.get("WEBAUTHN_RP_ID", "localhost")) or "localhost"


def _origin() -> str:
    return (
        get_secret("WEBAUTHN_ORIGIN", os.environ.get("WEBAUTHN_ORIGIN", "http://localhost:3010"))
        or "http://localhost:3010"
    )


def _rp_name() -> str:
    return get_secret("WEBAUTHN_RP_NAME", os.environ.get("WEBAUTHN_RP_NAME", "Meal Register")) or "Meal Register"


async def list_active_credentials(user_id: str) -> list[dict]:
    require_enabled()
    if _credentials is None:
        return []
    cursor = _credentials.find({"user_id": user_id, "revoked_at": {"$exists": False}})
    return await cursor.to_list(100)


async def begin_registration(user: dict) -> dict:
    require_enabled()
    raise HTTPException(501, "Passkey enrollment is not available in this build")


async def finish_registration(
    user: dict,
    *,
    challenge_id: str,
    credential: dict,
    device_label: Optional[str] = None,
) -> dict:
    require_enabled()
    raise HTTPException(501, "Passkey enrollment is not available in this build")


async def revoke_credential(user_id: str, credential_id: str) -> bool:
    require_enabled()
    if _credentials is None:
        return False
    result = await _credentials.update_one(
        {"id": credential_id, "user_id": user_id, "revoked_at": {"$exists": False}},
        {"$set": {"revoked_at": datetime.now(timezone.utc).isoformat()}},
    )
    return result.modified_count > 0


async def begin_authentication_for_user(user: Optional[dict], credentials: list) -> dict:
    require_enabled()
    raise HTTPException(501, "Passkey login is not available in this build")


async def finish_authentication(*, challenge_id: str, credential: dict) -> dict[str, Any]:
    require_enabled()
    raise HTTPException(501, "Passkey login is not available in this build")
