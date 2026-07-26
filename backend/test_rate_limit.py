"""Unit tests for in-process auth rate limiting."""
from __future__ import annotations

from unittest.mock import AsyncMock, MagicMock

import pytest
from fastapi import HTTPException
from pymongo.errors import PyMongoError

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


@pytest.mark.asyncio
async def test_hit_mongo_over_limit_raises_429() -> None:
    rl.reset_hits_for_tests()
    col = MagicMock()
    col.find_one_and_update = AsyncMock(
        return_value={"_id": "login:1.1.1.1", "hits": [1.0, 2.0, 3.0]}
    )
    rl.configure(col)
    with pytest.raises(HTTPException) as exc:
        await rl._hit_mongo("login:1.1.1.1", max_requests=2, window_seconds=60, scope="login")
    assert exc.value.status_code == 429
    col.find_one_and_update.assert_awaited_once()


@pytest.mark.asyncio
async def test_hit_mongo_auth_scope_fails_closed_on_error() -> None:
    rl.reset_hits_for_tests()
    col = MagicMock()
    col.find_one_and_update = AsyncMock(side_effect=PyMongoError("down"))
    rl.configure(col)
    with pytest.raises(HTTPException) as exc:
        await rl._hit_mongo("login:1.1.1.1", max_requests=10, window_seconds=60, scope="login")
    assert exc.value.status_code == 503


@pytest.mark.asyncio
async def test_hit_mongo_non_auth_scope_fails_open_on_error() -> None:
    rl.reset_hits_for_tests()
    col = MagicMock()
    col.find_one_and_update = AsyncMock(side_effect=PyMongoError("down"))
    rl.configure(col)
    await rl._hit_mongo(
        "counter-checkin:1.1.1.1",
        max_requests=10,
        window_seconds=60,
        scope="counter-checkin",
    )
