"""Unit tests for token issuance/validation and password rules."""
from datetime import datetime, timedelta, timezone

import jwt
import pytest

import security


def test_access_token_roundtrip_carries_token_version():
    token = security.create_access_token(sub="u1", role="admin", extra={"tv": 3})
    payload = security.decode_access_token(token)
    assert payload["sub"] == "u1"
    assert payload["role"] == "admin"
    assert payload["tv"] == 3
    assert "exp" in payload


def test_access_token_rejects_wrong_secret():
    token = security.create_access_token(sub="u1", role="employee")
    with pytest.raises(jwt.PyJWTError):
        jwt.decode(token, "not-the-secret", algorithms=[security.ALGO])


def test_qr_token_has_expiry_and_decodes():
    token = security.create_qr_token("emp-123")
    payload = security.decode_qr_token(token)
    assert payload["sub"] == "emp-123"
    assert payload["typ"] == "qr"
    assert "exp" in payload


def test_expired_qr_token_is_rejected():
    now = datetime.now(timezone.utc)
    expired = jwt.encode(
        {"sub": "emp-1", "typ": "qr",
         "iat": int((now - timedelta(hours=48)).timestamp()),
         "exp": int((now - timedelta(hours=24)).timestamp())},
        security.QR_SECRET, algorithm=security.ALGO,
    )
    with pytest.raises(jwt.ExpiredSignatureError):
        security.decode_qr_token(expired)


def test_password_hash_verifies():
    hashed = security.hash_password("Sup3rSecret!")
    assert security.verify_password("Sup3rSecret!", hashed) is True
    assert security.verify_password("wrong", hashed) is False
