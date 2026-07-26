"""Fail fast when ENVIRONMENT=production is misconfigured for public deploy."""
from __future__ import annotations

import os
from typing import List
from urllib.parse import urlparse

from secrets_provider import get_secret


def collect_production_config_errors() -> List[str]:
    """Return human-readable config problems; empty when not production or OK."""
    if os.environ.get("ENVIRONMENT", "development").lower() != "production":
        return []
    errors: List[str] = []
    if os.environ.get("COOKIE_SECURE", "false").lower() != "true":
        errors.append("COOKIE_SECURE must be true (HTTPS cookies / HSTS)")
    if os.environ.get("TRUST_PROXY", "false").lower() != "true":
        errors.append("TRUST_PROXY must be true behind Emergent or another reverse proxy")
    cors = os.environ.get("CORS_ORIGINS", "").strip()
    cors_origins = {o.strip().rstrip("/") for o in cors.split(",") if o.strip()}
    if not cors:
        errors.append("CORS_ORIGINS must be set to your https origin(s)")
    elif "*" in cors_origins:
        errors.append("CORS_ORIGINS must not include *")
    elif not any(o.startswith("https://") for o in cors_origins):
        errors.append("CORS_ORIGINS must include at least one https:// origin")
    base = (os.environ.get("APP_BASE_URL") or "").strip().rstrip("/")
    if not base.startswith("https://"):
        errors.append("APP_BASE_URL must be an https:// URL (no trailing slash)")
    elif cors_origins and base not in cors_origins:
        # Also accept when only the host matches a listed origin (scheme+host).
        base_host = urlparse(base).netloc.lower()
        cors_hosts = {urlparse(o).netloc.lower() for o in cors_origins}
        if base_host not in cors_hosts:
            errors.append("APP_BASE_URL host must appear in CORS_ORIGINS")
    if os.environ.get("SEED_DEMO_DATA", "false").lower() == "true":
        errors.append("SEED_DEMO_DATA must be false in production")
    if os.environ.get("ALLOW_INSECURE_SECRETS", "").lower() == "true":
        errors.append("ALLOW_INSECURE_SECRETS must not be true in production")
    jwt_secret = (get_secret("JWT_SECRET") or "").strip()
    mfa_fernet = (get_secret("MFA_FERNET_KEY") or "").strip()
    if not jwt_secret or len(jwt_secret) < 16:
        errors.append("JWT_SECRET must be set to a strong secret (16+ chars)")
    if not mfa_fernet or len(mfa_fernet) < 16:
        errors.append(
            "MFA_FERNET_KEY must be set to a strong secret (16+ chars), "
            "independent of JWT_SECRET"
        )
    allow_shared = os.environ.get("ALLOW_SHARED_MFA_FERNET_KEY", "").lower() == "true"
    if jwt_secret and mfa_fernet and jwt_secret == mfa_fernet and not allow_shared:
        errors.append(
            "MFA_FERNET_KEY must differ from JWT_SECRET "
            "(set ALLOW_SHARED_MFA_FERNET_KEY=true only during temporary migration)"
        )
    if os.environ.get("WEBAUTHN_ENABLED", "false").lower() in {"1", "true", "yes", "on"}:
        origin = (os.environ.get("WEBAUTHN_ORIGIN") or "").strip()
        rp_id = (os.environ.get("WEBAUTHN_RP_ID") or "").strip()
        if not origin:
            # Derive from APP_BASE_URL when explicit WEBAUTHN_ORIGIN unset.
            if not base.startswith("https://"):
                errors.append("WEBAUTHN_ORIGIN or https APP_BASE_URL required when passkeys are enabled")
        elif not origin.startswith("https://"):
            errors.append("WEBAUTHN_ORIGIN must be https:// when passkeys are enabled")
        effective_rp = rp_id or (urlparse(base).hostname or "")
        if not effective_rp or effective_rp in {"localhost", "127.0.0.1"}:
            errors.append("WEBAUTHN_RP_ID must be your public hostname when passkeys are enabled")
    return errors


def assert_production_config() -> None:
    """Raise RuntimeError if production environment variables are unsafe."""
    errors = collect_production_config_errors()
    if errors:
        joined = "\n".join(f"  - {e}" for e in errors)
        raise RuntimeError(
            "Production misconfiguration (see backend/.env.production.example):\n" + joined
        )
