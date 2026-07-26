"""Tests for MFA session flags, reset tokens, and decrypt-fail enroll repair."""
from __future__ import annotations

import os

os.environ.setdefault("ALLOW_INSECURE_SECRETS", "true")
os.environ.setdefault("JWT_SECRET", "test-jwt-secret-xxxxxxxx")
os.environ.setdefault("MFA_FERNET_KEY", "test-mfa-fernet-key-xxxxx")

from unittest.mock import AsyncMock, MagicMock

import pytest
from fastapi import HTTPException

from security import create_mfa_reset_token, decode_reset_token
import server as srv


def test_session_mfa_ok_requires_challenge_when_admin_mfa_enabled():
    admin = {"role": "admin", "mfa_enabled": True, "must_complete_setup": False}
    assert srv._session_mfa_ok(admin) is False


def test_session_mfa_ok_true_for_employee_and_unenrolled_admin():
    assert srv._session_mfa_ok({"role": "employee", "mfa_enabled": False}) is True
    assert srv._session_mfa_ok({"role": "admin", "mfa_enabled": False}) is True
    assert srv._session_mfa_ok({"role": "admin", "mfa_enabled": True, "must_complete_setup": True}) is True


def test_enforce_admin_mfa_blocks_unenrolled_and_unverified(monkeypatch: pytest.MonkeyPatch):
    with pytest.raises(HTTPException) as enrolled:
        srv._enforce_admin_mfa({"role": "admin", "mfa_enabled": False, "must_complete_setup": False})
    assert enrolled.value.status_code == 403
    assert "enrollment" in enrolled.value.detail.lower()
    monkeypatch.setattr(srv, "_admin_mfa_secret_readable", lambda _user: True)
    with pytest.raises(HTTPException) as verified:
        srv._enforce_admin_mfa({
            "role": "admin",
            "mfa_enabled": True,
            "_mfa_verified": False,
            "must_complete_setup": False,
        })
    assert verified.value.status_code == 403
    assert "verification" in verified.value.detail.lower()
    srv._enforce_admin_mfa({
        "role": "admin",
        "mfa_enabled": True,
        "_mfa_verified": True,
        "must_complete_setup": False,
    })
    srv._enforce_admin_mfa({"role": "employee"})


def test_create_mfa_reset_token_typ():
    token, jti = create_mfa_reset_token("admin-1")
    payload = decode_reset_token(token)
    assert payload["typ"] == "mfa_reset"
    assert payload["jti"] == jti
    assert payload["sub"] == "admin-1"


class _FakePasswordResetsCol:
    def __init__(self) -> None:
        self.docs: dict[str, dict] = {}

    def _matches(self, filt: dict, doc: dict) -> bool:
        if filt.get("jti") != doc.get("jti"):
            return False
        if filt.get("used") == {"$ne": True} and doc.get("used") is True:
            return False
        if "purpose" in filt and doc.get("purpose") != filt["purpose"]:
            return False
        if "$or" in filt:
            ok = False
            for clause in filt["$or"]:
                if "purpose" in clause and doc.get("purpose") == clause["purpose"]:
                    ok = True
                if clause.get("purpose") == {"$exists": False} and "purpose" not in doc:
                    ok = True
            if not ok:
                return False
        return True

    async def find_one_and_update(self, filt: dict, update: dict, return_document=None):
        jti = filt.get("jti")
        doc = self.docs.get(jti)
        if not doc or not self._matches(filt, doc):
            return None
        doc = {**doc, **update.get("$set", {})}
        self.docs[jti] = doc
        return doc


@pytest.mark.asyncio
async def test_mfa_reset_jti_consume_rejects_replay(monkeypatch: pytest.MonkeyPatch) -> None:
    fake = _FakePasswordResetsCol()
    token, jti = create_mfa_reset_token("admin-1")
    fake.docs[jti] = {"jti": jti, "user_id": "admin-1", "used": False, "purpose": "mfa_reset"}
    monkeypatch.setattr(srv, "password_resets_col", fake)
    first = await srv._consume_reset_jti(jti, purpose="mfa_reset")
    second = await srv._consume_reset_jti(jti, purpose="mfa_reset")
    assert first is not None and first["used"] is True
    assert second is None
    assert decode_reset_token(token)["jti"] == jti


@pytest.mark.asyncio
async def test_mfa_enroll_allows_repair_when_secret_undecryptable(monkeypatch: pytest.MonkeyPatch) -> None:
    user = {
        "id": "admin-1",
        "email": "admin@example.com",
        "role": "admin",
        "mfa_enabled": True,
        "mfa_secret_enc": "garbled",
        "must_complete_setup": False,
    }
    users = MagicMock()
    users.update_one = AsyncMock()
    monkeypatch.setattr(srv, "users_col", users)
    monkeypatch.setattr(srv.mfa_service, "decrypt_secret", lambda _enc: "")
    monkeypatch.setattr(srv.mfa_service, "generate_totp_secret", lambda: "NEWSECRETBASE32")
    monkeypatch.setattr(srv.mfa_service, "encrypt_secret", lambda s: f"enc:{s}")
    monkeypatch.setattr(
        srv.mfa_service,
        "provisioning_uri",
        lambda secret, account: f"otpauth://totp/{account}?secret={secret}",
    )

    # Invoke the route function body via Depends-free call pattern:
    # patch require_roles_pre_mfa by calling the coroutine with injected user.
    result = await srv.mfa_enroll(user=user)
    assert result["secret"] == "NEWSECRETBASE32"
    assert "otpauth://" in result["otpauth_url"]
    users.update_one.assert_awaited()
    set_doc = users.update_one.await_args.args[1]["$set"]
    assert set_doc["mfa_enabled"] is False


@pytest.mark.asyncio
async def test_mfa_enroll_rejects_when_secret_still_valid(monkeypatch: pytest.MonkeyPatch) -> None:
    user = {
        "id": "admin-1",
        "email": "admin@example.com",
        "role": "admin",
        "mfa_enabled": True,
        "mfa_secret_enc": "enc",
        "must_complete_setup": False,
    }
    monkeypatch.setattr(srv.mfa_service, "decrypt_secret", lambda _enc: "VALIDSECRET")
    with pytest.raises(HTTPException) as exc:
        await srv.mfa_enroll(user=user)
    assert exc.value.status_code == 400
    assert "already enabled" in exc.value.detail.lower()
