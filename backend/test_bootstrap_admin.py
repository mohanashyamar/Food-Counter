"""Unit tests for provisional first-admin bootstrap."""
from __future__ import annotations

import os
from typing import Any, Dict, List

os.environ.setdefault("ALLOW_INSECURE_SECRETS", "true")
os.environ.setdefault("JWT_SECRET", "test-jwt-secret-xxxxxxxx")
os.environ.setdefault("MFA_FERNET_KEY", "test-mfa-fernet-key-xxxxx")

import pytest

import bootstrap_admin as ba


class _FakeCol:
    def __init__(self, existing: List[Dict[str, Any]] | None = None) -> None:
        self.docs: List[Dict[str, Any]] = list(existing or [])

    async def count_documents(self, query: Dict[str, Any]) -> int:
        if not query:
            return len(self.docs)
        if query == {"must_complete_setup": True}:
            return sum(1 for d in self.docs if d.get("must_complete_setup") is True)
        raise AssertionError(f"unexpected query: {query}")

    async def insert_one(self, doc: Dict[str, Any]) -> None:
        self.docs.append(doc)

    async def delete_many(self, _query: Dict[str, Any]) -> None:
        self.docs.clear()


@pytest.mark.asyncio
async def test_creates_provisional_when_empty() -> None:
    users = _FakeCol()
    result = await ba.ensure_provisional_admin(users, now_iso=lambda: "2026-07-25T00:00:00+00:00")
    assert result == "created"
    assert len(users.docs) == 1
    admin = users.docs[0]
    assert admin["email"] == "admin"
    assert admin["must_complete_setup"] is True
    assert admin["role"] == "admin"
    assert admin["password_set"] is False


@pytest.mark.asyncio
async def test_resets_when_only_incomplete_users() -> None:
    users = _FakeCol([
        {
            "id": "old",
            "email": "admin",
            "must_complete_setup": True,
            "password_hash": "stale",
        }
    ])
    sessions = _FakeCol([{"id": "s1"}])
    result = await ba.ensure_provisional_admin(
        users,
        now_iso=lambda: "2026-07-25T00:00:00+00:00",
        sessions_col=sessions,
    )
    assert result == "reset"
    assert len(users.docs) == 1
    assert users.docs[0]["email"] == "admin"
    assert users.docs[0]["id"] != "old"
    assert sessions.docs == []


@pytest.mark.asyncio
async def test_skips_when_setup_already_completed() -> None:
    users = _FakeCol([
        {"id": "u1", "email": "ops@company.com", "must_complete_setup": False, "role": "admin"},
    ])
    result = await ba.ensure_provisional_admin(users, now_iso=lambda: "2026-07-25T00:00:00+00:00")
    assert result == "skipped"
    assert len(users.docs) == 1
    assert users.docs[0]["email"] == "ops@company.com"
