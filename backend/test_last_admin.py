"""Unit tests for last-active-admin protection helpers."""
from __future__ import annotations

from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from fastapi import HTTPException

import server


@pytest.mark.asyncio
async def test_ensure_not_last_admin_blocks_demote(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(server, "_count_active_admins", AsyncMock(return_value=0))
    target = {"id": "a1", "role": "admin", "status": "active"}
    with pytest.raises(HTTPException) as exc:
        await server._ensure_not_last_admin(target, next_role="employee")
    assert exc.value.status_code == 400
    assert "last active admin" in exc.value.detail.lower()


@pytest.mark.asyncio
async def test_ensure_not_last_admin_allows_when_others_remain(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(server, "_count_active_admins", AsyncMock(return_value=1))
    target = {"id": "a1", "role": "admin", "status": "active"}
    await server._ensure_not_last_admin(target, next_role="counter")


@pytest.mark.asyncio
async def test_ensure_not_last_admin_ignores_non_admins() -> None:
    target = {"id": "e1", "role": "employee", "status": "active"}
    await server._ensure_not_last_admin(target, deleting=True)
