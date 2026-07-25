"""Unit tests for in-process auth rate limiting."""
from __future__ import annotations

from unittest.mock import MagicMock

import pytest
from fastapi import HTTPException

import rate_limit as rl


def _request(host: str = "127.0.0.1") -> MagicMock:
    req = MagicMock()
    req.client = MagicMock()
    req.client.host = host
    req.headers = {}
    return req


@pytest.mark.asyncio
async def test_mfa_verify_limit_returns_429_after_five() -> None:
    rl.reset_hits_for_tests()
    dep = rl.rate_limit("mfa-verify", max_requests=5, window_seconds=60)
    req = _request()
    for _ in range(5):
        await dep(req)
    with pytest.raises(HTTPException) as exc:
        await dep(req)
    assert exc.value.status_code == 429
    assert "Retry-After" in (exc.value.headers or {})


@pytest.mark.asyncio
async def test_change_password_default_limit() -> None:
    rl.reset_hits_for_tests()
    dep = rl.rate_limit("change-password", max_requests=10, window_seconds=60)
    req = _request("10.0.0.2")
    for _ in range(10):
        await dep(req)
    with pytest.raises(HTTPException) as exc:
        await dep(req)
    assert exc.value.status_code == 429


@pytest.mark.asyncio
async def test_scopes_are_independent() -> None:
    rl.reset_hits_for_tests()
    mfa = rl.rate_limit("mfa-verify", max_requests=5, window_seconds=60)
    enroll = rl.rate_limit("mfa-enroll", max_requests=5, window_seconds=60)
    req = _request("10.0.0.3")
    for _ in range(5):
        await mfa(req)
    await enroll(req)
