"""App settings singleton with encrypted secrets and env fallback.

Admins configure SendGrid / VAPID / timezone / passkeys via the UI. Platform
secrets (JWT, Mongo, cookies, CORS, APP_BASE_URL) stay in host env only.
"""
from __future__ import annotations

import base64
import logging
import os
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Any, Optional
from urllib.parse import urlparse

from cryptography.hazmat.primitives import serialization
from py_vapid import Vapid02

import mfa_service
from secrets_provider import get_secret

log = logging.getLogger("settings_service")

SETTINGS_ID = "singleton"
COMMON_TIMEZONES = (
    "Asia/Kolkata",
    "Asia/Dubai",
    "Asia/Singapore",
    "Asia/Tokyo",
    "Europe/London",
    "Europe/Paris",
    "America/New_York",
    "America/Chicago",
    "America/Los_Angeles",
    "UTC",
)

_col = None
_cache: Optional["ResolvedSettings"] = None


@dataclass(frozen=True)
class ResolvedSettings:
    sendgrid_api_key: str
    from_email: str
    from_name: str
    sendgrid_sandbox: bool
    vapid_public_key: str
    vapid_private_key: str
    vapid_subject: str
    push_reminders_enabled: bool
    push_reminder_lead_minutes: int
    business_tz: str
    passkeys_enabled: bool
    app_base_url: str


def init_settings(col) -> None:
    global _col
    _col = col


def invalidate_cache() -> None:
    global _cache
    _cache = None


def get() -> ResolvedSettings:
    """Sync resolver for email/push/threadpool callers (uses memory cache)."""
    if _cache is not None:
        return _cache
    return _resolve_from_env_only()


def _env(name: str, default: str = "") -> str:
    return (get_secret(name, os.environ.get(name, default)) or default).strip()


def _env_bool(name: str, default: str = "false") -> bool:
    return _env(name, default).lower() in {"1", "true", "yes", "on"}


def _env_int(name: str, default: int) -> int:
    raw = _env(name, str(default))
    try:
        return int(raw)
    except ValueError:
        return default


def _resolve_from_env_only() -> ResolvedSettings:
    return ResolvedSettings(
        sendgrid_api_key=_env("SENDGRID_API_KEY"),
        from_email=_env("FROM_EMAIL", "noreply@example.com") or "noreply@example.com",
        from_name=_env("FROM_NAME", "Meal Registration") or "Meal Registration",
        sendgrid_sandbox=_env_bool("SENDGRID_SANDBOX", "true"),
        vapid_public_key=_env("VAPID_PUBLIC_KEY"),
        vapid_private_key=_env("VAPID_PRIVATE_KEY"),
        vapid_subject=_env("VAPID_SUBJECT", "mailto:noreply@example.com") or "mailto:noreply@example.com",
        push_reminders_enabled=_env_bool("PUSH_REMINDERS_ENABLED", "true"),
        push_reminder_lead_minutes=_env_int("PUSH_REMINDER_LEAD_MINUTES", 30),
        business_tz=_env("BUSINESS_TZ", "Asia/Kolkata") or "Asia/Kolkata",
        passkeys_enabled=_env_bool("WEBAUTHN_ENABLED", "false"),
        app_base_url=_env("APP_BASE_URL", "http://localhost:3000").rstrip("/") or "http://localhost:3000",
    )


def _mask_last4(value: str) -> str:
    if not value:
        return ""
    if len(value) <= 4:
        return "····"
    return f"····{value[-4:]}"


def _decrypt_field(doc: dict, enc_key: str) -> str:
    enc = doc.get(enc_key) or ""
    if not enc:
        return ""
    return mfa_service.decrypt_secret(enc)


async def _load_doc() -> dict:
    if _col is None:
        return {}
    doc = await _col.find_one({"_id": SETTINGS_ID})
    return doc or {}


async def refresh_cache() -> ResolvedSettings:
    """Load DB overrides and refresh process cache. Call on startup and after PATCH."""
    global _cache
    doc = await _load_doc()
    env_base = _resolve_from_env_only()
    sendgrid_key = _decrypt_field(doc, "sendgrid_api_key_enc") or env_base.sendgrid_api_key
    vapid_private = _decrypt_field(doc, "vapid_private_key_enc") or env_base.vapid_private_key
    if "from_email" in doc and doc.get("from_email"):
        from_email = str(doc["from_email"]).strip()
    else:
        from_email = env_base.from_email
    if "from_name" in doc and doc.get("from_name"):
        from_name = str(doc["from_name"]).strip()
    else:
        from_name = env_base.from_name
    if "sendgrid_sandbox" in doc:
        sandbox = bool(doc["sendgrid_sandbox"])
    else:
        sandbox = env_base.sendgrid_sandbox
    if "vapid_public_key" in doc and doc.get("vapid_public_key"):
        vapid_public = str(doc["vapid_public_key"]).strip()
    else:
        vapid_public = env_base.vapid_public_key
    if "vapid_subject" in doc and doc.get("vapid_subject"):
        vapid_subject = str(doc["vapid_subject"]).strip()
    else:
        vapid_subject = env_base.vapid_subject
    if "push_reminders_enabled" in doc:
        push_enabled = bool(doc["push_reminders_enabled"])
    else:
        push_enabled = env_base.push_reminders_enabled
    if "push_reminder_lead_minutes" in doc:
        try:
            lead = int(doc["push_reminder_lead_minutes"])
        except (TypeError, ValueError):
            lead = env_base.push_reminder_lead_minutes
    else:
        lead = env_base.push_reminder_lead_minutes
    if "business_tz" in doc and doc.get("business_tz"):
        business_tz = str(doc["business_tz"]).strip()
    else:
        business_tz = env_base.business_tz
    if "passkeys_enabled" in doc:
        passkeys = bool(doc["passkeys_enabled"])
    else:
        passkeys = env_base.passkeys_enabled
    _cache = ResolvedSettings(
        sendgrid_api_key=sendgrid_key,
        from_email=from_email,
        from_name=from_name,
        sendgrid_sandbox=sandbox,
        vapid_public_key=vapid_public,
        vapid_private_key=vapid_private,
        vapid_subject=vapid_subject,
        push_reminders_enabled=push_enabled,
        push_reminder_lead_minutes=max(1, min(lead, 180)),
        business_tz=business_tz,
        passkeys_enabled=passkeys,
        app_base_url=env_base.app_base_url,
    )
    return _cache


async def get_public_admin() -> dict[str, Any]:
    """Admin GET shape — never returns raw secret values."""
    cfg = await refresh_cache()
    doc = await _load_doc()
    env_base = _resolve_from_env_only()
    sg_key = cfg.sendgrid_api_key
    vapid_priv = cfg.vapid_private_key
    sendgrid_from_db = bool(_decrypt_field(doc, "sendgrid_api_key_enc"))
    vapid_private_from_db = bool(_decrypt_field(doc, "vapid_private_key_enc"))
    return {
        "sendgrid_configured": bool(sg_key),
        "sendgrid_last4": _mask_last4(sg_key) if sg_key else "",
        "sendgrid_from_db": sendgrid_from_db,
        "sendgrid_from_env": bool(env_base.sendgrid_api_key) and not sendgrid_from_db,
        "from_email": cfg.from_email,
        "from_name": cfg.from_name,
        "sendgrid_sandbox": cfg.sendgrid_sandbox,
        "vapid_configured": bool(cfg.vapid_public_key and vapid_priv),
        "vapid_public_key": cfg.vapid_public_key,
        "vapid_private_last4": _mask_last4(vapid_priv) if vapid_priv else "",
        "vapid_private_from_db": vapid_private_from_db,
        "vapid_private_from_env": bool(env_base.vapid_private_key) and not vapid_private_from_db,
        "vapid_subject": cfg.vapid_subject,
        "push_reminders_enabled": cfg.push_reminders_enabled,
        "push_reminder_lead_minutes": cfg.push_reminder_lead_minutes,
        "business_tz": cfg.business_tz,
        "passkeys_enabled": cfg.passkeys_enabled,
        "app_base_url": cfg.app_base_url,
        "common_timezones": list(COMMON_TIMEZONES),
        "has_db_overrides": bool(doc),
    }


def get_runtime_digest() -> dict[str, Any]:
    """Read-only deploy flags (no secrets)."""
    return {
        "environment": _env("ENVIRONMENT", "development") or "development",
        "cookie_secure": _env_bool("COOKIE_SECURE", "false"),
        "trust_proxy": _env_bool("TRUST_PROXY", "false"),
        "app_base_url": _env("APP_BASE_URL", "").rstrip("/"),
        "cors_origins": _env("CORS_ORIGINS", ""),
        "session_ttl_minutes": _env_int("SESSION_TTL_MINUTES", 720),
    }


def validate_passkeys_enable(app_base_url: str) -> Optional[str]:
    """Return error message if passkeys cannot be enabled, else None."""
    base = (app_base_url or "").strip().rstrip("/")
    if not base:
        return "APP_BASE_URL must be set before enabling passkeys"
    parsed = urlparse(base)
    host = (parsed.hostname or "").lower()
    if not host:
        return "APP_BASE_URL must include a valid hostname"
    if parsed.scheme == "https":
        return None
    if host in {"localhost", "127.0.0.1"} and parsed.scheme == "http":
        return None
    return "Passkeys require HTTPS APP_BASE_URL (or http://localhost for development)"


async def patch_settings(body: dict[str, Any]) -> dict[str, Any]:
    """Apply partial admin updates. Empty secret strings leave existing values."""
    if _col is None:
        raise RuntimeError("settings collection not initialized")
    doc = await _load_doc()
    updates: dict[str, Any] = {}
    unset: dict[str, str] = {}
    audit_meta: dict[str, Any] = {}
    if "from_email" in body and body["from_email"] is not None:
        updates["from_email"] = str(body["from_email"]).strip().lower()
        audit_meta["from_email"] = updates["from_email"]
    if "from_name" in body and body["from_name"] is not None:
        updates["from_name"] = str(body["from_name"]).strip()
        audit_meta["from_name"] = updates["from_name"]
    if "sendgrid_sandbox" in body and body["sendgrid_sandbox"] is not None:
        updates["sendgrid_sandbox"] = bool(body["sendgrid_sandbox"])
        audit_meta["sendgrid_sandbox"] = updates["sendgrid_sandbox"]
    if body.get("clear_sendgrid_key"):
        unset["sendgrid_api_key_enc"] = ""
        audit_meta["sendgrid_key"] = "cleared"
    elif body.get("sendgrid_api_key"):
        key = str(body["sendgrid_api_key"]).strip()
        updates["sendgrid_api_key_enc"] = mfa_service.encrypt_secret(key)
        audit_meta["sendgrid_key"] = f"set:{_mask_last4(key)}"
    if "vapid_public_key" in body and body["vapid_public_key"] is not None:
        updates["vapid_public_key"] = str(body["vapid_public_key"]).strip()
        audit_meta["vapid_public_key"] = "updated" if updates["vapid_public_key"] else "cleared"
    if body.get("clear_vapid_private"):
        unset["vapid_private_key_enc"] = ""
        audit_meta["vapid_private"] = "cleared"
    elif body.get("vapid_private_key"):
        priv = str(body["vapid_private_key"]).strip()
        updates["vapid_private_key_enc"] = mfa_service.encrypt_secret(priv)
        audit_meta["vapid_private"] = f"set:{_mask_last4(priv)}"
    if "vapid_subject" in body and body["vapid_subject"] is not None:
        updates["vapid_subject"] = str(body["vapid_subject"]).strip()
        audit_meta["vapid_subject"] = updates["vapid_subject"]
    if "push_reminders_enabled" in body and body["push_reminders_enabled"] is not None:
        updates["push_reminders_enabled"] = bool(body["push_reminders_enabled"])
        audit_meta["push_reminders_enabled"] = updates["push_reminders_enabled"]
    if "push_reminder_lead_minutes" in body and body["push_reminder_lead_minutes"] is not None:
        lead = int(body["push_reminder_lead_minutes"])
        updates["push_reminder_lead_minutes"] = max(1, min(lead, 180))
        audit_meta["push_reminder_lead_minutes"] = updates["push_reminder_lead_minutes"]
    if "business_tz" in body and body["business_tz"] is not None:
        updates["business_tz"] = str(body["business_tz"]).strip()
        audit_meta["business_tz"] = updates["business_tz"]
    if "passkeys_enabled" in body and body["passkeys_enabled"] is not None:
        enabled = bool(body["passkeys_enabled"])
        if enabled:
            err = validate_passkeys_enable(_resolve_from_env_only().app_base_url)
            if err:
                raise ValueError(err)
        updates["passkeys_enabled"] = enabled
        audit_meta["passkeys_enabled"] = enabled
    if not updates and not unset:
        return await get_public_admin()
    updates["updated_at"] = datetime.now(timezone.utc).isoformat()
    ops: dict[str, Any] = {"$set": updates}
    if unset:
        ops["$unset"] = unset
    await _col.update_one({"_id": SETTINGS_ID}, ops, upsert=True)
    invalidate_cache()
    public = await refresh_cache()
    public_dict = await get_public_admin()
    public_dict["_audit_meta"] = audit_meta
    _ = public
    return public_dict


def generate_vapid_keypair() -> tuple[str, str]:
    """Return (public_b64url, private_pem)."""
    vapid = Vapid02()
    vapid.generate_keys()
    public_bytes = vapid.public_key.public_bytes(
        encoding=serialization.Encoding.X962,
        format=serialization.PublicFormat.UncompressedPoint,
    )
    public_b64 = base64.urlsafe_b64encode(public_bytes).decode().rstrip("=")
    private_pem = vapid.private_pem().decode()
    return public_b64, private_pem


async def store_generated_vapid() -> dict[str, str]:
    if _col is None:
        raise RuntimeError("settings collection not initialized")
    public_b64, private_pem = generate_vapid_keypair()
    await _col.update_one(
        {"_id": SETTINGS_ID},
        {
            "$set": {
                "vapid_public_key": public_b64,
                "vapid_private_key_enc": mfa_service.encrypt_secret(private_pem),
                "updated_at": datetime.now(timezone.utc).isoformat(),
            }
        },
        upsert=True,
    )
    invalidate_cache()
    await refresh_cache()
    return {"vapid_public_key": public_b64}
