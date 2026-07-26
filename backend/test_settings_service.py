"""Unit tests for settings_service masking, env fallback, and admin public shape."""
from __future__ import annotations

from typing import Any, Optional
from unittest.mock import AsyncMock

import pytest

import mfa_service
import settings_service as ss


class _FakeSettingsCol:
    """Minimal async collection stub for app_settings singleton tests."""

    def __init__(self, doc: Optional[dict[str, Any]] = None) -> None:
        self.doc = dict(doc) if doc else None
        self.update_one = AsyncMock(side_effect=self._update_one)

    async def find_one(self, query: dict[str, Any]) -> Optional[dict[str, Any]]:
        if self.doc and self.doc.get("_id") == query.get("_id"):
            return dict(self.doc)
        return None

    async def _update_one(self, query: dict[str, Any], ops: dict[str, Any], upsert: bool = False) -> None:
        if self.doc is None:
            if not upsert:
                return
            self.doc = {"_id": query["_id"]}
        if "$set" in ops:
            self.doc.update(ops["$set"])
        if "$unset" in ops:
            for key in ops["$unset"]:
                self.doc.pop(key, None)


@pytest.fixture(autouse=True)
def _reset_settings(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv("JWT_SECRET", "test-jwt-secret-for-settings-xxxxxxxx")
    monkeypatch.delenv("SENDGRID_API_KEY", raising=False)
    monkeypatch.delenv("FROM_EMAIL", raising=False)
    monkeypatch.delenv("FROM_NAME", raising=False)
    monkeypatch.delenv("VAPID_PRIVATE_KEY", raising=False)
    monkeypatch.delenv("VAPID_PUBLIC_KEY", raising=False)
    ss.invalidate_cache()
    ss.init_settings(None)
    yield
    ss.invalidate_cache()
    ss.init_settings(None)


def test_mask_last4():
    assert ss._mask_last4("") == ""
    assert ss._mask_last4("abcd") == "····"
    assert ss._mask_last4("SG.abcdefg") == "····defg"


def test_resolve_from_env(monkeypatch: pytest.MonkeyPatch):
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


def test_runtime_digest_has_no_secrets(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv("JWT_SECRET", "super-secret-value")
    monkeypatch.setenv("ENVIRONMENT", "production")
    monkeypatch.setenv("COOKIE_SECURE", "true")
    digest = ss.get_runtime_digest()
    assert "JWT" not in str(digest)
    assert digest["environment"] == "production"
    assert digest["cookie_secure"] is True


@pytest.mark.asyncio
async def test_get_public_admin_env_source_flags(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv("SENDGRID_API_KEY", "SG.env-key-xxxx")
    monkeypatch.setenv("FROM_EMAIL", "ops@example.com")
    monkeypatch.setenv("FROM_NAME", "Ops")
    col = _FakeSettingsCol()
    ss.init_settings(col)
    public = await ss.get_public_admin()
    assert public["sendgrid_configured"] is True
    assert public["sendgrid_last4"] == "····xxxx"
    assert public["sendgrid_from_env"] is True
    assert public["sendgrid_from_db"] is False
    assert public["from_email"] == "ops@example.com"
    assert public["from_name"] == "Ops"
    assert "SG.env-key-xxxx" not in str(public)
    assert "sendgrid_api_key" not in public


@pytest.mark.asyncio
async def test_get_public_admin_db_source_flags(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv("SENDGRID_API_KEY", "SG.env-fallback")
    enc = mfa_service.encrypt_secret("SG.db-stored-key")
    col = _FakeSettingsCol({"_id": ss.SETTINGS_ID, "sendgrid_api_key_enc": enc, "from_email": "db@example.com"})
    ss.init_settings(col)
    public = await ss.get_public_admin()
    assert public["sendgrid_configured"] is True
    assert public["sendgrid_from_db"] is True
    assert public["sendgrid_from_env"] is False
    assert public["from_email"] == "db@example.com"
    assert public["sendgrid_last4"].endswith("key")
    assert "SG.db-stored-key" not in str(public)


@pytest.mark.asyncio
async def test_patch_empty_sendgrid_key_leaves_existing(monkeypatch: pytest.MonkeyPatch):
    enc = mfa_service.encrypt_secret("SG.keep-me-please")
    col = _FakeSettingsCol({"_id": ss.SETTINGS_ID, "sendgrid_api_key_enc": enc, "from_name": "Before"})
    ss.init_settings(col)
    result = await ss.patch_settings({"from_name": "After", "sendgrid_api_key": ""})
    assert result["from_name"] == "After"
    assert result["sendgrid_configured"] is True
    assert result["sendgrid_from_db"] is True
    assert "sendgrid_api_key_enc" in col.doc
    assert mfa_service.decrypt_secret(col.doc["sendgrid_api_key_enc"]) == "SG.keep-me-please"


@pytest.mark.asyncio
async def test_patch_clear_sendgrid_falls_back_to_env(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv("SENDGRID_API_KEY", "SG.env-after-clear")
    enc = mfa_service.encrypt_secret("SG.db-only-key")
    col = _FakeSettingsCol({"_id": ss.SETTINGS_ID, "sendgrid_api_key_enc": enc})
    ss.init_settings(col)
    result = await ss.patch_settings({"clear_sendgrid_key": True})
    assert "sendgrid_api_key_enc" not in (col.doc or {})
    assert result["sendgrid_configured"] is True
    assert result["sendgrid_from_db"] is False
    assert result["sendgrid_from_env"] is True
    assert result["sendgrid_last4"] == "····lear"
    cfg = ss.get()
    assert cfg.sendgrid_api_key == "SG.env-after-clear"


@pytest.mark.asyncio
async def test_patch_sets_sendgrid_and_refreshes_cache(monkeypatch: pytest.MonkeyPatch):
    col = _FakeSettingsCol()
    ss.init_settings(col)
    result = await ss.patch_settings({
        "sendgrid_api_key": "SG.new-live-key",
        "from_email": "live@example.com",
        "sendgrid_sandbox": False,
    })
    assert result["sendgrid_configured"] is True
    assert result["sendgrid_from_db"] is True
    assert result["from_email"] == "live@example.com"
    assert result["sendgrid_sandbox"] is False
    assert "SG.new-live-key" not in str(result)
    cfg = ss.get()
    assert cfg.sendgrid_api_key == "SG.new-live-key"
    assert cfg.from_email == "live@example.com"
    assert cfg.sendgrid_sandbox is False
