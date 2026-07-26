"""WebAuthn / passkey enrollment and login.

Feature is gated by settings passkeys_enabled (DB) or WEBAUTHN_ENABLED (env).
RP ID / origin prefer explicit WEBAUTHN_* env, else derive from APP_BASE_URL.
"""
from __future__ import annotations

import json
import logging
import os
import secrets
from datetime import datetime, timedelta, timezone
from typing import Any, Optional
from urllib.parse import urlparse

from fastapi import HTTPException
from webauthn import (
    generate_authentication_options,
    generate_registration_options,
    options_to_json,
    verify_authentication_response,
    verify_registration_response,
)
from webauthn.helpers import bytes_to_base64url, base64url_to_bytes
from webauthn.helpers.structs import (
    AuthenticatorAttachment,
    AuthenticatorSelectionCriteria,
    PublicKeyCredentialDescriptor,
    ResidentKeyRequirement,
    UserVerificationRequirement,
)

import settings_service
from secrets_provider import get_secret

log = logging.getLogger("webauthn_service")

MAX_CREDENTIALS_PER_USER = 5
CHALLENGE_TTL_SECONDS = 300

_credentials = None
_challenges = None
_crypto_ok = True


def init_webauthn(credentials_col, challenges_col) -> None:
    global _credentials, _challenges
    _credentials = credentials_col
    _challenges = challenges_col


def is_enabled() -> bool:
    if not _crypto_ok:
        return False
    return bool(settings_service.get().passkeys_enabled)


def require_enabled() -> None:
    if not is_enabled():
        raise HTTPException(503, "Passkeys are not enabled on this server")


def _env(name: str, default: str = "") -> str:
    return (get_secret(name, os.environ.get(name, default)) or default).strip()


def _rp_id() -> str:
    explicit = _env("WEBAUTHN_RP_ID")
    if explicit:
        return explicit
    base = settings_service.get().app_base_url
    host = urlparse(base).hostname
    return host or "localhost"


def _origin() -> str:
    explicit = _env("WEBAUTHN_ORIGIN")
    if explicit:
        return explicit.rstrip("/")
    base = settings_service.get().app_base_url.rstrip("/")
    parsed = urlparse(base)
    if parsed.scheme and parsed.netloc:
        return f"{parsed.scheme}://{parsed.netloc}"
    return base or "http://localhost:3010"


def _rp_name() -> str:
    return _env("WEBAUTHN_RP_NAME", "Meal Register") or "Meal Register"


def _now() -> datetime:
    return datetime.now(timezone.utc)


async def list_active_credentials(user_id: str) -> list[dict]:
    if _credentials is None:
        return []
    cursor = _credentials.find({"user_id": user_id, "revoked_at": {"$exists": False}})
    return await cursor.to_list(100)


async def _store_challenge(*, kind: str, challenge_b64: str, user_id: Optional[str] = None) -> str:
    challenge_id = secrets.token_urlsafe(16)
    expires = _now() + timedelta(seconds=CHALLENGE_TTL_SECONDS)
    doc = {
        "id": challenge_id,
        "kind": kind,
        "challenge": challenge_b64,
        "user_id": user_id,
        "expires_at": expires,
        "created_at": _now().isoformat(),
    }
    await _challenges.insert_one(doc)
    return challenge_id


async def _consume_challenge(challenge_id: str, kind: str) -> dict:
    doc = await _challenges.find_one_and_delete({"id": challenge_id, "kind": kind})
    if not doc:
        raise HTTPException(400, "Challenge expired or invalid")
    expires = doc.get("expires_at")
    if isinstance(expires, datetime):
        exp = expires if expires.tzinfo else expires.replace(tzinfo=timezone.utc)
        if exp < _now():
            raise HTTPException(400, "Challenge expired or invalid")
    return doc


def _transports_from_credential(credential: dict) -> list[str]:
    response = credential.get("response") or {}
    transports = response.get("transports")
    if isinstance(transports, list):
        return [str(t) for t in transports][:8]
    return []


async def begin_registration(user: dict) -> dict:
    require_enabled()
    if _credentials is None or _challenges is None:
        raise HTTPException(503, "Passkeys are not available")
    existing = await list_active_credentials(user["id"])
    if len(existing) >= MAX_CREDENTIALS_PER_USER:
        raise HTTPException(400, f"Maximum of {MAX_CREDENTIALS_PER_USER} passkeys reached")
    exclude = []
    for cred in existing:
        try:
            exclude.append(
                PublicKeyCredentialDescriptor(id=base64url_to_bytes(cred["credential_id"]))
            )
        except Exception:
            continue
    options = generate_registration_options(
        rp_id=_rp_id(),
        rp_name=_rp_name(),
        user_name=user.get("email") or user["id"],
        user_id=user["id"].encode("utf-8"),
        user_display_name=user.get("name") or user.get("email") or "User",
        exclude_credentials=exclude or None,
        authenticator_selection=AuthenticatorSelectionCriteria(
            # Prefer device biometrics (Face ID / fingerprint / Windows Hello) over roaming keys.
            authenticator_attachment=AuthenticatorAttachment.PLATFORM,
            resident_key=ResidentKeyRequirement.PREFERRED,
            user_verification=UserVerificationRequirement.REQUIRED,
        ),
    )
    challenge_b64 = bytes_to_base64url(options.challenge)
    challenge_id = await _store_challenge(
        kind="registration",
        challenge_b64=challenge_b64,
        user_id=user["id"],
    )
    return {
        "challenge_id": challenge_id,
        "options": json.loads(options_to_json(options)),
    }


async def finish_registration(
    user: dict,
    *,
    challenge_id: str,
    credential: dict,
    device_label: Optional[str] = None,
) -> dict:
    require_enabled()
    if _credentials is None or _challenges is None:
        raise HTTPException(503, "Passkeys are not available")
    existing = await list_active_credentials(user["id"])
    if len(existing) >= MAX_CREDENTIALS_PER_USER:
        raise HTTPException(400, f"Maximum of {MAX_CREDENTIALS_PER_USER} passkeys reached")
    challenge_doc = await _consume_challenge(challenge_id, "registration")
    if challenge_doc.get("user_id") != user["id"]:
        raise HTTPException(400, "Challenge expired or invalid")
    try:
        verified = verify_registration_response(
            credential=credential,
            expected_challenge=base64url_to_bytes(challenge_doc["challenge"]),
            expected_rp_id=_rp_id(),
            expected_origin=_origin(),
            require_user_verification=False,
        )
    except Exception as err:
        log.warning("webauthn registration verify failed: %s", err)
        raise HTTPException(400, "Passkey verification failed") from err
    cred_id_b64 = bytes_to_base64url(verified.credential_id)
    dup = await _credentials.find_one({"credential_id": cred_id_b64, "revoked_at": {"$exists": False}})
    if dup:
        raise HTTPException(400, "This passkey is already registered")
    label = (device_label or "Passkey").strip()[:64] or "Passkey"
    doc_id = secrets.token_hex(8)
    now_iso = _now().isoformat()
    doc = {
        "id": doc_id,
        "user_id": user["id"],
        "credential_id": cred_id_b64,
        "public_key": bytes_to_base64url(verified.credential_public_key),
        "sign_count": int(verified.sign_count),
        "transports": _transports_from_credential(credential),
        "device_label": label,
        "aaguid": verified.aaguid,
        "created_at": now_iso,
        "last_used_at": None,
    }
    await _credentials.insert_one(doc)
    return {
        "id": doc_id,
        "device_label": label,
        "created_at": now_iso,
        "transports": doc["transports"],
    }


async def revoke_credential(user_id: str, credential_id: str) -> bool:
    require_enabled()
    if _credentials is None:
        return False
    result = await _credentials.update_one(
        {"id": credential_id, "user_id": user_id, "revoked_at": {"$exists": False}},
        {"$set": {"revoked_at": _now().isoformat()}},
    )
    return result.modified_count > 0


async def begin_authentication_for_user(user: Optional[dict], credentials: list) -> dict:
    """Return authentication options. When user/creds missing, still return plausible options."""
    require_enabled()
    if _challenges is None:
        raise HTTPException(503, "Passkeys are not available")
    allow: list[PublicKeyCredentialDescriptor] = []
    for cred in credentials or []:
        try:
            allow.append(
                PublicKeyCredentialDescriptor(
                    id=base64url_to_bytes(cred["credential_id"]),
                    transports=None,
                )
            )
        except Exception:
            continue
    options = generate_authentication_options(
        rp_id=_rp_id(),
        allow_credentials=allow or None,
        user_verification=UserVerificationRequirement.REQUIRED,
    )
    challenge_b64 = bytes_to_base64url(options.challenge)
    user_id = user["id"] if user else None
    challenge_id = await _store_challenge(
        kind="authentication",
        challenge_b64=challenge_b64,
        user_id=user_id,
    )
    return {
        "challenge_id": challenge_id,
        "options": json.loads(options_to_json(options)),
    }


async def finish_authentication(*, challenge_id: str, credential: dict) -> dict[str, Any]:
    require_enabled()
    if _credentials is None or _challenges is None:
        raise HTTPException(503, "Passkeys are not available")
    challenge_doc = await _consume_challenge(challenge_id, "authentication")
    cred_id = credential.get("id") or ""
    if not cred_id:
        raise HTTPException(401, "Invalid credentials")
    cred_doc = await _credentials.find_one(
        {"credential_id": cred_id, "revoked_at": {"$exists": False}}
    )
    if not cred_doc:
        raise HTTPException(401, "Invalid credentials")
    expected_user = challenge_doc.get("user_id")
    if expected_user and cred_doc.get("user_id") != expected_user:
        raise HTTPException(401, "Invalid credentials")
    try:
        verified = verify_authentication_response(
            credential=credential,
            expected_challenge=base64url_to_bytes(challenge_doc["challenge"]),
            expected_rp_id=_rp_id(),
            expected_origin=_origin(),
            credential_public_key=base64url_to_bytes(cred_doc["public_key"]),
            credential_current_sign_count=int(cred_doc.get("sign_count") or 0),
            require_user_verification=False,
        )
    except Exception as err:
        log.warning("webauthn authentication verify failed: %s", err)
        raise HTTPException(401, "Invalid credentials") from err
    now_iso = _now().isoformat()
    await _credentials.update_one(
        {"id": cred_doc["id"]},
        {"$set": {"sign_count": int(verified.new_sign_count), "last_used_at": now_iso}},
    )
    cred_doc["sign_count"] = int(verified.new_sign_count)
    cred_doc["last_used_at"] = now_iso
    return cred_doc
