"""Unit tests for webauthn_service (mocked py_webauthn crypto)."""
from __future__ import annotations

from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from fastapi import HTTPException

import settings_service
import webauthn_service as wa


@pytest.fixture(autouse=True)
def _enable_passkeys(monkeypatch: pytest.MonkeyPatch):
    cfg = settings_service.ResolvedSettings(
        sendgrid_api_key="",
        from_email="noreply@example.com",
        from_name="Meal",
        sendgrid_sandbox=True,
        vapid_public_key="",
        vapid_private_key="",
        vapid_subject="mailto:x@example.com",
        push_reminders_enabled=False,
        push_reminder_lead_minutes=30,
        business_tz="Asia/Kolkata",
        passkeys_enabled=True,
        app_base_url="http://localhost:3010",
    )
    monkeypatch.setattr(settings_service, "get", lambda: cfg)
    monkeypatch.setenv("WEBAUTHN_RP_ID", "localhost")
    monkeypatch.setenv("WEBAUTHN_ORIGIN", "http://localhost:3010")
    creds = AsyncMock()
    challenges = AsyncMock()
    wa.init_webauthn(creds, challenges)
    return creds, challenges


def test_is_enabled_false_when_flag_off(monkeypatch: pytest.MonkeyPatch):
    cfg = settings_service.get()
    monkeypatch.setattr(
        settings_service,
        "get",
        lambda: settings_service.ResolvedSettings(**{**cfg.__dict__, "passkeys_enabled": False}),
    )
    assert wa.is_enabled() is False


def test_require_enabled_raises_when_off(monkeypatch: pytest.MonkeyPatch):
    cfg = settings_service.get()
    monkeypatch.setattr(
        settings_service,
        "get",
        lambda: settings_service.ResolvedSettings(**{**cfg.__dict__, "passkeys_enabled": False}),
    )
    with pytest.raises(HTTPException) as exc:
        wa.require_enabled()
    assert exc.value.status_code == 503


@pytest.mark.asyncio
async def test_begin_registration_returns_options(_enable_passkeys):
    creds, challenges = _enable_passkeys
    cursor = MagicMock()
    cursor.to_list = AsyncMock(return_value=[])
    creds.find = MagicMock(return_value=cursor)
    challenges.insert_one = AsyncMock()
    fake_opts = SimpleNamespace(challenge=b"chal-bytes")
    with patch("webauthn_service.generate_registration_options", return_value=fake_opts) as gen_reg, \
         patch("webauthn_service.options_to_json", return_value='{"challenge":"Y2hhbC1ieXRlcw","rp":{"id":"localhost"}}'), \
         patch("webauthn_service.bytes_to_base64url", return_value="chal"):
        result = await wa.begin_registration({
            "id": "user-1",
            "email": "a@example.com",
            "name": "Ada",
        })
    assert "challenge_id" in result
    assert result["options"]["rp"]["id"] == "localhost"
    challenges.insert_one.assert_awaited()
    selection = gen_reg.call_args.kwargs["authenticator_selection"]
    assert selection.authenticator_attachment == wa.AuthenticatorAttachment.PLATFORM
    assert selection.user_verification == wa.UserVerificationRequirement.REQUIRED


@pytest.mark.asyncio
async def test_begin_authentication_requires_user_verification(_enable_passkeys):
    _creds, challenges = _enable_passkeys
    challenges.insert_one = AsyncMock()
    fake_opts = SimpleNamespace(challenge=b"auth-chal")
    with patch("webauthn_service.generate_authentication_options", return_value=fake_opts) as gen_auth, \
         patch("webauthn_service.options_to_json", return_value='{"challenge":"x"}'), \
         patch("webauthn_service.bytes_to_base64url", return_value="chal"):
        await wa.begin_authentication_for_user(None, [])
    assert gen_auth.call_args.kwargs["user_verification"] == wa.UserVerificationRequirement.REQUIRED


@pytest.mark.asyncio
async def test_begin_registration_rejects_at_max(_enable_passkeys):
    creds, _challenges = _enable_passkeys
    existing = [{"credential_id": f"c{i}", "id": f"i{i}"} for i in range(5)]
    cursor = MagicMock()
    cursor.to_list = AsyncMock(return_value=existing)
    creds.find = MagicMock(return_value=cursor)
    with pytest.raises(HTTPException) as exc:
        await wa.begin_registration({"id": "u1", "email": "a@example.com", "name": "A"})
    assert exc.value.status_code == 400


@pytest.mark.asyncio
async def test_begin_authentication_anti_enumeration(_enable_passkeys):
    _creds, challenges = _enable_passkeys
    challenges.insert_one = AsyncMock()
    fake_opts = SimpleNamespace(challenge=b"auth-chal")
    with patch("webauthn_service.generate_authentication_options", return_value=fake_opts), \
         patch("webauthn_service.options_to_json", return_value='{"challenge":"x"}'), \
         patch("webauthn_service.bytes_to_base64url", return_value="chal"):
        result = await wa.begin_authentication_for_user(None, [])
    assert "challenge_id" in result
    assert "options" in result


@pytest.mark.asyncio
async def test_finish_authentication_updates_sign_count(_enable_passkeys):
    creds, challenges = _enable_passkeys
    challenges.find_one_and_delete = AsyncMock(return_value={
        "id": "ch1",
        "kind": "authentication",
        "challenge": "Y2hhbA",
        "user_id": "user-1",
        "expires_at": datetime.now(timezone.utc) + timedelta(minutes=5),
    })
    creds.find_one = AsyncMock(return_value={
        "id": "doc1",
        "user_id": "user-1",
        "credential_id": "cred-abc",
        "public_key": "cHVi",
        "sign_count": 1,
    })
    creds.update_one = AsyncMock()
    verified = SimpleNamespace(new_sign_count=2)
    with patch("webauthn_service.verify_authentication_response", return_value=verified), \
         patch("webauthn_service.base64url_to_bytes", side_effect=lambda v: b"x"):
        doc = await wa.finish_authentication(
            challenge_id="ch1",
            credential={"id": "cred-abc", "type": "public-key", "response": {}},
        )
    assert doc["id"] == "doc1"
    assert doc["sign_count"] == 2
    creds.update_one.assert_awaited()


def test_rp_derived_from_app_base_url(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.delenv("WEBAUTHN_RP_ID", raising=False)
    monkeypatch.delenv("WEBAUTHN_ORIGIN", raising=False)
    cfg = settings_service.get()
    monkeypatch.setattr(
        settings_service,
        "get",
        lambda: settings_service.ResolvedSettings(
            **{**cfg.__dict__, "app_base_url": "https://meals.example.com"}
        ),
    )
    assert wa._rp_id() == "meals.example.com"
    assert wa._origin() == "https://meals.example.com"
