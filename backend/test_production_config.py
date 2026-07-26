"""Unit tests for production environment guards."""
from __future__ import annotations

import pytest

import production_config as pc


def test_collect_errors_empty_outside_production(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("ENVIRONMENT", "development")
    monkeypatch.delenv("COOKIE_SECURE", raising=False)
    assert pc.collect_production_config_errors() == []


def test_collect_errors_when_production_insecure(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("ENVIRONMENT", "production")
    monkeypatch.setenv("COOKIE_SECURE", "false")
    monkeypatch.setenv("TRUST_PROXY", "false")
    monkeypatch.setenv("CORS_ORIGINS", "*")
    monkeypatch.setenv("APP_BASE_URL", "http://example.com")
    monkeypatch.setenv("SEED_DEMO_DATA", "true")
    monkeypatch.setenv("JWT_SECRET", "short")
    monkeypatch.setenv("MFA_FERNET_KEY", "short")
    errors = pc.collect_production_config_errors()
    assert any("COOKIE_SECURE" in e for e in errors)
    assert any("TRUST_PROXY" in e for e in errors)
    assert any("CORS_ORIGINS" in e for e in errors)
    assert any("APP_BASE_URL" in e for e in errors)
    assert any("SEED_DEMO_DATA" in e for e in errors)
    assert any("MFA_FERNET_KEY" in e for e in errors)


def test_assert_ok_when_production_configured(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("ENVIRONMENT", "production")
    monkeypatch.setenv("COOKIE_SECURE", "true")
    monkeypatch.setenv("TRUST_PROXY", "true")
    monkeypatch.setenv("CORS_ORIGINS", "https://meals.example.com")
    monkeypatch.setenv("APP_BASE_URL", "https://meals.example.com")
    monkeypatch.setenv("SEED_DEMO_DATA", "false")
    monkeypatch.setenv("ALLOW_INSECURE_SECRETS", "false")
    monkeypatch.setenv("JWT_SECRET", "x" * 32)
    monkeypatch.setenv("MFA_FERNET_KEY", "z" * 32)
    monkeypatch.setenv("WEBAUTHN_ENABLED", "false")
    assert pc.collect_production_config_errors() == []
    pc.assert_production_config()


def test_app_base_url_must_appear_in_cors(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("ENVIRONMENT", "production")
    monkeypatch.setenv("COOKIE_SECURE", "true")
    monkeypatch.setenv("TRUST_PROXY", "true")
    monkeypatch.setenv("CORS_ORIGINS", "https://other.example.com")
    monkeypatch.setenv("APP_BASE_URL", "https://meals.example.com")
    monkeypatch.setenv("SEED_DEMO_DATA", "false")
    monkeypatch.setenv("JWT_SECRET", "x" * 32)
    monkeypatch.setenv("MFA_FERNET_KEY", "z" * 32)
    monkeypatch.setenv("WEBAUTHN_ENABLED", "false")
    errors = pc.collect_production_config_errors()
    assert any("APP_BASE_URL host must appear in CORS_ORIGINS" in e for e in errors)


def test_mfa_fernet_key_required_in_production(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("ENVIRONMENT", "production")
    monkeypatch.setenv("COOKIE_SECURE", "true")
    monkeypatch.setenv("TRUST_PROXY", "true")
    monkeypatch.setenv("CORS_ORIGINS", "https://meals.example.com")
    monkeypatch.setenv("APP_BASE_URL", "https://meals.example.com")
    monkeypatch.setenv("SEED_DEMO_DATA", "false")
    monkeypatch.setenv("JWT_SECRET", "x" * 32)
    monkeypatch.delenv("MFA_FERNET_KEY", raising=False)
    monkeypatch.setenv("WEBAUTHN_ENABLED", "false")
    errors = pc.collect_production_config_errors()
    assert any("MFA_FERNET_KEY" in e for e in errors)


def test_mfa_fernet_must_differ_from_jwt_secret(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("ENVIRONMENT", "production")
    monkeypatch.setenv("COOKIE_SECURE", "true")
    monkeypatch.setenv("TRUST_PROXY", "true")
    monkeypatch.setenv("CORS_ORIGINS", "https://meals.example.com")
    monkeypatch.setenv("APP_BASE_URL", "https://meals.example.com")
    monkeypatch.setenv("SEED_DEMO_DATA", "false")
    monkeypatch.setenv("ALLOW_INSECURE_SECRETS", "false")
    monkeypatch.setenv("JWT_SECRET", "same-secret-value-xxxxxxxx")
    monkeypatch.setenv("MFA_FERNET_KEY", "same-secret-value-xxxxxxxx")
    monkeypatch.delenv("ALLOW_SHARED_MFA_FERNET_KEY", raising=False)
    monkeypatch.setenv("WEBAUTHN_ENABLED", "false")
    errors = pc.collect_production_config_errors()
    assert any("must differ from JWT_SECRET" in e for e in errors)


def test_shared_mfa_fernet_allowed_with_override(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("ENVIRONMENT", "production")
    monkeypatch.setenv("COOKIE_SECURE", "true")
    monkeypatch.setenv("TRUST_PROXY", "true")
    monkeypatch.setenv("CORS_ORIGINS", "https://meals.example.com")
    monkeypatch.setenv("APP_BASE_URL", "https://meals.example.com")
    monkeypatch.setenv("SEED_DEMO_DATA", "false")
    monkeypatch.setenv("ALLOW_INSECURE_SECRETS", "false")
    monkeypatch.setenv("JWT_SECRET", "same-secret-value-xxxxxxxx")
    monkeypatch.setenv("MFA_FERNET_KEY", "same-secret-value-xxxxxxxx")
    monkeypatch.setenv("ALLOW_SHARED_MFA_FERNET_KEY", "true")
    monkeypatch.setenv("WEBAUTHN_ENABLED", "false")
    assert pc.collect_production_config_errors() == []
