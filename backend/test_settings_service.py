"""Unit tests for settings_service masking and env fallback."""
from __future__ import annotations

import settings_service as ss


def test_mask_last4():
    assert ss._mask_last4("") == ""
    assert ss._mask_last4("abcd") == "····"
    assert ss._mask_last4("SG.abcdefg") == "····defg"


def test_resolve_from_env(monkeypatch):
    monkeypatch.setenv("SENDGRID_API_KEY", "sg-secret-key")
    monkeypatch.setenv("FROM_EMAIL", "ops@example.com")
    monkeypatch.setenv("WEBAUTHN_ENABLED", "true")
    monkeypatch.setenv("APP_BASE_URL", "https://app.example.com")
    ss.invalidate_cache()
    cfg = ss._resolve_from_env_only()
    assert cfg.sendgrid_api_key == "sg-secret-key"
    assert cfg.from_email == "ops@example.com"
    assert cfg.passkeys_enabled is True
    assert cfg.app_base_url == "https://app.example.com"


def test_validate_passkeys_enable():
    assert ss.validate_passkeys_enable("https://app.example.com") is None
    assert ss.validate_passkeys_enable("http://localhost:3010") is None
    assert ss.validate_passkeys_enable("http://evil.example.com") is not None
    assert ss.validate_passkeys_enable("") is not None


def test_runtime_digest_has_no_secrets(monkeypatch):
    monkeypatch.setenv("JWT_SECRET", "super-secret-value")
    monkeypatch.setenv("ENVIRONMENT", "production")
    monkeypatch.setenv("COOKIE_SECURE", "true")
    digest = ss.get_runtime_digest()
    assert "JWT" not in str(digest)
    assert digest["environment"] == "production"
    assert digest["cookie_secure"] is True
