"""Tests for single-use password reset tokens."""
from __future__ import annotations

import os

os.environ.setdefault("ALLOW_INSECURE_SECRETS", "true")
os.environ.setdefault("JWT_SECRET", "test-jwt-secret-xxxxxxxx")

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
