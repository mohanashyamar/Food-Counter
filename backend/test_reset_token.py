"""Tests for single-use password reset tokens."""
from __future__ import annotations

import os

os.environ.setdefault("ALLOW_INSECURE_SECRETS", "true")
os.environ.setdefault("JWT_SECRET", "test-jwt-secret-xxxxxxxx")
os.environ.setdefault("MFA_FERNET_KEY", "test-mfa-fernet-key-xxxxx")

import pytest

from security import create_reset_token, decode_reset_token


def test_create_reset_token_includes_jti():
    token, jti = create_reset_token("user-1")
    payload = decode_reset_token(token)
    assert payload["sub"] == "user-1"
    assert payload["typ"] == "reset"
    assert payload["jti"] == jti
    assert jti


def test_reset_tokens_have_unique_jti():
    _, jti_a = create_reset_token("user-1")
    _, jti_b = create_reset_token("user-1")
    assert jti_a != jti_b


class _FakePasswordResetsCol:
    """Minimal collection stub matching the consume filter semantics."""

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
                if "purpose" in clause and clause["purpose"] != {"$exists": False}:
                    if doc.get("purpose") == clause["purpose"]:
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
async def test_reset_jti_consume_rejects_replay(monkeypatch: pytest.MonkeyPatch) -> None:
    """Prove the same jti cannot be consumed twice (single-use enforcement)."""
    import server as srv

    fake = _FakePasswordResetsCol()
    token, jti = create_reset_token("user-1")
    fake.docs[jti] = {"jti": jti, "user_id": "user-1", "used": False, "purpose": "password_reset"}
    monkeypatch.setattr(srv, "password_resets_col", fake)

    first = await srv._consume_reset_jti(jti, purpose="password_reset")
    second = await srv._consume_reset_jti(jti, purpose="password_reset")
    assert first is not None
    assert first["used"] is True
    assert second is None
    assert decode_reset_token(token)["jti"] == jti
