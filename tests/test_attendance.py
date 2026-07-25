"""Unit tests for daily attendance cutoff logic and self-collect walk-in semantics."""
import asyncio
from datetime import date, datetime, time, timedelta

import pytest
from pymongo.errors import DuplicateKeyError

import server

EMP = {"id": "e1", "name": "Alice", "employee_code": "E001", "department": "Eng", "status": "active"}


def _run(coro):
    return asyncio.run(coro)


def _next_weekday() -> str:
    d = date.today()
    while d.weekday() >= 5:
        d += timedelta(days=1)
    return d.isoformat()


def _next_saturday() -> str:
    d = date.today()
    while d.weekday() != 5:
        d += timedelta(days=1)
    return d.isoformat()


def _next_sunday() -> str:
    d = date.today()
    while d.weekday() != 6:
        d += timedelta(days=1)
    return d.isoformat()


class FakeCollection:
    """Minimal async stand-in for a Motor collection used by _do_checkin."""

    def __init__(self, find_one_result=None, insert_error: Exception | None = None):
        self._find_one_result = find_one_result
        self._insert_error = insert_error
        self.inserted: list = []

    async def find_one(self, *args, **kwargs):
        return self._find_one_result

    async def insert_one(self, doc):
        if self._insert_error:
            raise self._insert_error
        self.inserted.append(doc)
        return doc


def _patch_collections(monkeypatch, attendance=None, checkin=None):
    monkeypatch.setattr(server, "attendance_col", attendance or FakeCollection())
    monkeypatch.setattr(server, "checkins_col", checkin or FakeCollection())


# ---------------- cutoff logic ----------------
def test_can_declare_blocks_after_cutoff_today():
    today = date.today()
    ok, reason = server._can_declare(today, time(8, 0), datetime(today.year, today.month, today.day, 9, 0), False)
    assert ok is False
    assert reason == "cutoff"


def test_can_declare_allows_before_cutoff_today():
    today = date.today()
    ok, reason = server._can_declare(today, time(9, 0), datetime(today.year, today.month, today.day, 8, 0), False)
    assert ok is True
    assert reason is None


def test_can_declare_blocks_holiday():
    tomorrow = date.today() + timedelta(days=1)
    ok, reason = server._can_declare(tomorrow, time(8, 0), datetime.now(), True)
    assert ok is False
    assert reason == "holiday"


def test_can_declare_blocks_past_date():
    yesterday = date.today() - timedelta(days=1)
    ok, reason = server._can_declare(yesterday, time(8, 0), datetime.now(), False)
    assert ok is False
    assert reason == "past"


def test_parse_hhmm_parses_time():
    assert server._parse_hhmm("08:30") == time(8, 30)


# ---------------- walk-in / collection semantics ----------------
def test_checkin_walkin_required_when_not_declared_on_weekday(monkeypatch):
    _patch_collections(monkeypatch)
    result = _run(server._do_checkin(EMP, "lunch", _next_weekday(), actor_id="e1"))
    assert result.status == "walkin_required"


def test_checkin_walkin_blocked_on_saturday(monkeypatch):
    _patch_collections(monkeypatch)
    result = _run(server._do_checkin(EMP, "lunch", _next_saturday(), actor_id="e1"))
    assert result.status == "walkin_blocked"


def test_checkin_walkin_blocked_on_sunday(monkeypatch):
    _patch_collections(monkeypatch)
    result = _run(server._do_checkin(EMP, "lunch", _next_sunday(), actor_id="e1"))
    assert result.status == "walkin_blocked"


def test_checkin_ok_when_declared_in(monkeypatch):
    checkin = FakeCollection(find_one_result=None)
    _patch_collections(monkeypatch, attendance=FakeCollection({"id": "a1"}), checkin=checkin)
    result = _run(server._do_checkin(EMP, "lunch", _next_weekday(), actor_id="e1"))
    assert result.status == "ok"
    assert result.is_walk_in is False
    assert len(checkin.inserted) == 1
    assert checkin.inserted[0]["attendance_id"] == "a1"


def test_checkin_force_walkin_on_weekday_records_walk_in(monkeypatch):
    checkin = FakeCollection(find_one_result=None)
    _patch_collections(monkeypatch, attendance=FakeCollection(None), checkin=checkin)
    result = _run(server._do_checkin(EMP, "lunch", _next_weekday(), actor_id="e1", force_walkin=True))
    assert result.status == "ok"
    assert result.is_walk_in is True
    assert checkin.inserted[0]["attendance_id"] is None


def test_checkin_duplicate_when_already_collected(monkeypatch):
    _patch_collections(
        monkeypatch,
        attendance=FakeCollection({"id": "a1"}),
        checkin=FakeCollection({"id": "c1", "is_walk_in": False}),
    )
    result = _run(server._do_checkin(EMP, "lunch", _next_weekday(), actor_id="e1"))
    assert result.status == "duplicate"


def test_checkin_duplicate_on_race_insert(monkeypatch):
    checkin = FakeCollection(find_one_result={"id": "c9", "is_walk_in": True}, insert_error=DuplicateKeyError("dup"))
    _patch_collections(monkeypatch, attendance=FakeCollection({"id": "a1"}), checkin=checkin)
    result = _run(server._do_checkin(EMP, "lunch", _next_weekday(), actor_id="e1"))
    assert result.status == "duplicate"


def test_checkin_invalid_meal(monkeypatch):
    _patch_collections(monkeypatch)
    result = _run(server._do_checkin(EMP, "brunch", _next_weekday(), actor_id="e1"))
    assert result.status == "invalid"


def test_checkin_inactive_employee(monkeypatch):
    _patch_collections(monkeypatch)
    inactive = {**EMP, "status": "inactive"}
    result = _run(server._do_checkin(inactive, "lunch", _next_weekday(), actor_id="e1"))
    assert result.status == "inactive"
