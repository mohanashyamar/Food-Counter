"""Fail fast when ENVIRONMENT=production is misconfigured for public deploy."""
from __future__ import annotations

import os
from typing import List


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
    if not cors:
        errors.append("CORS_ORIGINS must be set to your https origin(s)")
    elif "*" in {o.strip() for o in cors.split(",")}:
        errors.append("CORS_ORIGINS must not include *")
    elif not any(o.strip().startswith("https://") for o in cors.split(",") if o.strip()):
        errors.append("CORS_ORIGINS must include at least one https:// origin")
    base = (os.environ.get("APP_BASE_URL") or "").strip().rstrip("/")
    if not base.startswith("https://"):
        errors.append("APP_BASE_URL must be an https:// URL (no trailing slash)")
    if os.environ.get("SEED_DEMO_DATA", "false").lower() == "true":
        errors.append("SEED_DEMO_DATA must be false in production")
    if os.environ.get("ALLOW_INSECURE_SECRETS", "").lower() == "true":
        errors.append("ALLOW_INSECURE_SECRETS must not be true in production")
    jwt_secret = (os.environ.get("JWT_SECRET") or "").strip()
    qr_secret = (os.environ.get("QR_SECRET") or "").strip()
    if not jwt_secret or len(jwt_secret) < 16:
        errors.append("JWT_SECRET must be set to a strong secret (16+ chars)")
    if not qr_secret or len(qr_secret) < 16:
        errors.append("QR_SECRET must be set to a strong secret (16+ chars)")
    if os.environ.get("WEBAUTHN_ENABLED", "false").lower() in {"1", "true", "yes", "on"}:
        origin = (os.environ.get("WEBAUTHN_ORIGIN") or "").strip()
        rp_id = (os.environ.get("WEBAUTHN_RP_ID") or "").strip()
        if not origin.startswith("https://"):
            errors.append("WEBAUTHN_ORIGIN must be https:// when passkeys are enabled")
        if not rp_id or rp_id in {"localhost", "127.0.0.1"}:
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
