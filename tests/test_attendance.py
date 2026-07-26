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

    def __init__(self, find_one_result=None, insert_error: Exception | None = None, count: int = 0):
        self._find_one_result = find_one_result
        self._insert_error = insert_error
        self._count = count
        self.inserted: list = []
        self.updates: list = []

    async def find_one(self, filt=None, *args, **kwargs):
        if getattr(self, "docs", None) is not None and filt:
            for doc in self.docs:
                if all(doc.get(k) == v for k, v in filt.items()):
                    return doc
            return None
        return self._find_one_result

    async def insert_one(self, doc):
        if self._insert_error:
            raise self._insert_error
        self.inserted.append(doc)
        if getattr(self, "docs", None) is not None:
            self.docs.append(doc)
        elif self._find_one_result is None:
            self._find_one_result = doc
        return doc

    async def count_documents(self, *args, **kwargs):
        return self._count

    async def update_one(self, filt, update, upsert=False):
        self.updates.append({"filter": filt, "update": update, "upsert": upsert})
        if upsert and self._find_one_result is None:
            set_fields = (update or {}).get("$set") or {}
            insert_fields = (update or {}).get("$setOnInsert") or {}
            self._find_one_result = {**insert_fields, **set_fields}
        elif self._find_one_result is not None and "$set" in (update or {}):
            self._find_one_result = {**self._find_one_result, **update["$set"]}
        return None

    async def update_many(self, filt, update, **_kwargs):
        self.updates.append({"filter": filt, "update": update, "many": True})
        set_fields = (update or {}).get("$set") or {}
        for doc in getattr(self, "docs", []) or []:
            if all(doc.get(k) == v for k, v in (filt or {}).items()):
                doc.update(set_fields)
        return None

    async def find_one_and_update(self, filt, update, return_document=None):
        doc = await self.find_one(filt)
        if not doc:
            return None
        if not all(doc.get(k) == v for k, v in (filt or {}).items()):
            # find_one may ignore filter when only _find_one_result is set
            if getattr(self, "docs", None):
                doc = next((d for d in self.docs if all(d.get(k) == v for k, v in filt.items())), None)
                if not doc:
                    return None
        set_fields = (update or {}).get("$set") or {}
        doc.update(set_fields)
        if "$set" in (update or {}) and self._find_one_result is not None:
            self._find_one_result = {**self._find_one_result, **set_fields}
        self.updates.append({"filter": filt, "update": update, "find_one_and_update": True})
        return doc

    def find(self, filt=None, *args, **kwargs):
        filt = filt or {}
        docs = list(getattr(self, "docs", []) or [])
        if not docs and self._find_one_result is not None:
            docs = [self._find_one_result]
        matched = [d for d in docs if all(d.get(k) == v for k, v in filt.items())]
        return _FakeCursor(matched)


class _FakeCursor:
    def __init__(self, docs):
        self._docs = docs

    def sort(self, *_a, **_k):
        return self

    async def to_list(self, n):
        return self._docs[:n]

    def __aiter__(self):
        async def _gen():
            for d in self._docs:
                yield d
        return _gen()


def _patch_collections(monkeypatch, attendance=None, checkin=None):
    monkeypatch.setattr(server, "attendance_col", attendance or FakeCollection())
    monkeypatch.setattr(server, "checkins_col", checkin or FakeCollection())


async def _async_none(*_a, **_k):
    return None


def _patch_declare_window(monkeypatch, *, before_cutoff: bool = True):
    """Allow declare_in/out by putting now before a late cutoff (or after an early one)."""
    today = date.today()
    if before_cutoff:
        cutoff = time(23, 59)
        now = datetime(today.year, today.month, today.day, 8, 0)
    else:
        cutoff = time(8, 0)
        now = datetime(today.year, today.month, today.day, 12, 0)

    async def _cutoff():
        return cutoff

    async def _cutoff_str():
        return cutoff.strftime("%H:%M")

    monkeypatch.setattr(server, "_is_holiday", _async_none)
    monkeypatch.setattr(server, "_get_attendance_cutoff", _cutoff)
    monkeypatch.setattr(server, "_get_attendance_cutoff_str", _cutoff_str)
    monkeypatch.setattr(server, "_now_business", lambda: now)
    monkeypatch.setattr(server, "_audit", _async_none)


# ---------------- cutoff logic ----------------
def test_can_declare_blocks_after_cutoff_today():
    today = date.today()
    if today.weekday() >= 5:
        today = today - timedelta(days=today.weekday() - 4)  # Friday of this week
    ok, reason = server._can_declare(today, time(8, 0), datetime(today.year, today.month, today.day, 9, 0), False)
    assert ok is False
    assert reason == "cutoff"


def test_can_declare_allows_before_cutoff_today():
    today = date.today()
    if today.weekday() >= 5:
        today = today - timedelta(days=today.weekday() - 4)
    ok, reason = server._can_declare(today, time(9, 0), datetime(today.year, today.month, today.day, 8, 0), False)
    assert ok is True
    assert reason is None


def test_can_declare_blocks_holiday():
    tomorrow = date.today() + timedelta(days=1)
    while tomorrow.weekday() >= 5:
        tomorrow += timedelta(days=1)
    ok, reason = server._can_declare(tomorrow, time(8, 0), datetime.now(), True)
    assert ok is False
    assert reason == "holiday"


def test_can_declare_blocks_past_date():
    yesterday = date.today() - timedelta(days=1)
    while yesterday.weekday() >= 5:
        yesterday -= timedelta(days=1)
    ok, reason = server._can_declare(yesterday, time(8, 0), datetime.now(), False)
    assert ok is False
    assert reason == "past"


def test_can_declare_blocks_weekend():
    d = date.today()
    while d.weekday() != 5:
        d += timedelta(days=1)
    ok, reason = server._can_declare(d, time(23, 59), datetime.now(), False)
    assert ok is False
    assert reason == "weekend"
    sunday = d + timedelta(days=1)
    ok2, reason2 = server._can_declare(sunday, time(23, 59), datetime.now(), False)
    assert ok2 is False
    assert reason2 == "weekend"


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


# ---------------- collect blocks self mark-out + admin override ----------------
def test_attendance_status_flags_collection(monkeypatch):
    d = _next_weekday()
    _patch_collections(
        monkeypatch,
        attendance=FakeCollection({"status": "in", "id": "a1"}),
        checkin=FakeCollection(count=1),
    )
    _patch_declare_window(monkeypatch)
    status = _run(server._attendance_status_for(EMP["id"], d))
    assert status.status == "in"
    assert status.has_collection is True
    assert status.can_mark_out is False


def test_declare_out_blocked_when_collected(monkeypatch):
    from fastapi import HTTPException

    d = date.today().isoformat()
    while date.fromisoformat(d).weekday() >= 5:
        d = (date.fromisoformat(d) + timedelta(days=1)).isoformat()
    _patch_collections(
        monkeypatch,
        attendance=FakeCollection({"status": "in", "id": "a1"}),
        checkin=FakeCollection(count=1),
    )
    _patch_declare_window(monkeypatch)
    with pytest.raises(HTTPException) as err:
        _run(server.declare_out(d, user=EMP))
    assert err.value.status_code == 400
    assert "collected" in err.value.detail.lower()


def test_declare_out_allowed_without_collection(monkeypatch):
    d = date.today().isoformat()
    while date.fromisoformat(d).weekday() >= 5:
        d = (date.fromisoformat(d) + timedelta(days=1)).isoformat()
    att = FakeCollection({"status": "in", "id": "a1"})
    _patch_collections(monkeypatch, attendance=att, checkin=FakeCollection(count=0))
    _patch_declare_window(monkeypatch)
    result = _run(server.declare_out(d, user=EMP))
    assert result.status == "out"
    assert result.can_mark_out is True
    assert len(att.updates) == 1


def test_admin_override_requires_force_after_cutoff(monkeypatch):
    from fastapi import HTTPException
    from models import AdminAttendanceOverrideIn

    d = date.today().isoformat()
    users = FakeCollection({**EMP, "id": "e1"})
    att = FakeCollection()
    monkeypatch.setattr(server, "users_col", users)
    _patch_collections(monkeypatch, attendance=att, checkin=FakeCollection(count=0))
    _patch_declare_window(monkeypatch, before_cutoff=False)
    admin = {**EMP, "id": "admin1", "role": "admin"}
    body = AdminAttendanceOverrideIn(date=d, status="in", force=False)
    with pytest.raises(HTTPException) as err:
        _run(server.admin_override_attendance("e1", body, user=admin))
    assert err.value.status_code == 400
    assert "force" in err.value.detail.lower()


def test_admin_override_force_after_cutoff(monkeypatch):
    from models import AdminAttendanceOverrideIn

    d = date.today().isoformat()
    users = FakeCollection({**EMP, "id": "e1"})
    att = FakeCollection()
    monkeypatch.setattr(server, "users_col", users)
    _patch_collections(monkeypatch, attendance=att, checkin=FakeCollection(count=0))
    _patch_declare_window(monkeypatch, before_cutoff=False)
    admin = {**EMP, "id": "admin1", "role": "admin"}
    body = AdminAttendanceOverrideIn(date=d, status="in", force=True)
    result = _run(server.admin_override_attendance("e1", body, user=admin))
    assert result.status == "in"
    assert len(att.updates) == 1
    assert att.updates[0]["update"]["$set"]["source"] == "admin_override"


def test_admin_override_out_requires_force_when_collected(monkeypatch):
    from fastapi import HTTPException
    from models import AdminAttendanceOverrideIn

    d = _next_weekday()
    users = FakeCollection({**EMP, "id": "e1"})
    att = FakeCollection({"status": "in", "id": "a1"})
    monkeypatch.setattr(server, "users_col", users)
    _patch_collections(monkeypatch, attendance=att, checkin=FakeCollection(count=1))
    _patch_declare_window(monkeypatch, before_cutoff=True)
    admin = {**EMP, "id": "admin1", "role": "admin"}
    body = AdminAttendanceOverrideIn(date=d, status="out", force=False)
    with pytest.raises(HTTPException) as err:
        _run(server.admin_override_attendance("e1", body, user=admin))
    assert err.value.status_code == 400
    assert "collected" in err.value.detail.lower()

    body_force = AdminAttendanceOverrideIn(date=d, status="out", force=True)
    result = _run(server.admin_override_attendance("e1", body_force, user=admin))
    assert result.status == "out"
    assert result.has_collection is True


def test_admin_override_in_clears_prior_walkin_flag(monkeypatch):
    """Walk-in then late provision must not leave is_walk_in true (skews no-show counts)."""
    from models import AdminAttendanceOverrideIn

    d = date.today().isoformat()
    users = FakeCollection({**EMP, "id": "e1"})
    att = FakeCollection({"status": "out", "id": "a1"})
    checkin = FakeCollection(count=1)
    checkin.docs = [
        {
            "id": "c1",
            "employee_id": "e1",
            "date": d,
            "meal": "lunch",
            "is_walk_in": True,
            "attendance_id": None,
        }
    ]
    monkeypatch.setattr(server, "users_col", users)
    _patch_collections(monkeypatch, attendance=att, checkin=checkin)
    _patch_declare_window(monkeypatch, before_cutoff=False)
    admin = {**EMP, "id": "admin1", "role": "admin"}
    body = AdminAttendanceOverrideIn(date=d, status="in", force=True)
    result = _run(server.admin_override_attendance("e1", body, user=admin))
    assert result.status == "in"
    assert checkin.docs[0]["is_walk_in"] is False
    assert checkin.docs[0]["attendance_id"] == "a1"
    assert any(u.get("many") for u in checkin.updates)


class _FakeBackground:
    def __init__(self):
        self.tasks = []

    def add_task(self, fn, *args, **kwargs):
        self.tasks.append((fn, args, kwargs))


def test_late_arrival_request_rejected_while_declarable(monkeypatch):
    from fastapi import HTTPException
    from models import LateArrivalRequestIn

    lar = FakeCollection()
    lar.docs = []
    monkeypatch.setattr(server, "late_arrival_requests_col", lar)
    _patch_collections(monkeypatch)
    _patch_declare_window(monkeypatch, before_cutoff=True)
    # Force a weekday so lock is not weekend
    weekday = date.today()
    while weekday.weekday() >= 5:
        weekday -= timedelta(days=1)
    monkeypatch.setattr(server, "_today_iso", lambda: weekday.isoformat())
    monkeypatch.setattr(
        server,
        "_now_business",
        lambda: datetime(weekday.year, weekday.month, weekday.day, 8, 0),
    )
    with pytest.raises(HTTPException) as err:
        _run(
            server.create_late_arrival_request(
                LateArrivalRequestIn(reason="traffic"),
                background=_FakeBackground(),
                user=EMP,
            )
        )
    assert err.value.status_code == 400
    assert "still open" in err.value.detail.lower()


def test_late_arrival_request_and_approve(monkeypatch):
    from models import LateArrivalDecideIn, LateArrivalRequestIn

    lar = FakeCollection()
    lar.docs = []
    att = FakeCollection()
    monkeypatch.setattr(server, "late_arrival_requests_col", lar)
    monkeypatch.setattr(server, "users_col", FakeCollection({**EMP, "id": "e1"}))
    _patch_collections(monkeypatch, attendance=att, checkin=FakeCollection(count=0))
    _patch_declare_window(monkeypatch, before_cutoff=False)
    today = date.today().isoformat()
    monkeypatch.setattr(server, "_today_iso", lambda: today)
    bg = _FakeBackground()
    created = _run(
        server.create_late_arrival_request(
            LateArrivalRequestIn(reason="delayed train"),
            background=bg,
            user=EMP,
        )
    )
    assert created.status == "pending"
    assert created.reason == "delayed train"
    assert len(lar.docs) == 1
    assert len(bg.tasks) == 1

    admin = {**EMP, "id": "admin1", "role": "admin"}
    decided = _run(
        server.decide_late_arrival_request(
            created.id,
            LateArrivalDecideIn(decision="approve", note="ok"),
            user=admin,
        )
    )
    assert decided.status == "approved"
    assert att.updates
    assert att.updates[0]["update"]["$set"]["source"] == "late_arrival_approval"
    assert att.updates[0]["update"]["$set"]["status"] == "in"


def test_late_arrival_deny_leaves_attendance(monkeypatch):
    from models import LateArrivalDecideIn, LateArrivalRequestIn

    lar = FakeCollection()
    lar.docs = []
    att = FakeCollection()
    monkeypatch.setattr(server, "late_arrival_requests_col", lar)
    monkeypatch.setattr(server, "users_col", FakeCollection({**EMP, "id": "e1"}))
    _patch_collections(monkeypatch, attendance=att, checkin=FakeCollection(count=0))
    _patch_declare_window(monkeypatch, before_cutoff=False)
    today = date.today().isoformat()
    monkeypatch.setattr(server, "_today_iso", lambda: today)
    created = _run(
        server.create_late_arrival_request(
            LateArrivalRequestIn(reason=""),
            background=_FakeBackground(),
            user=EMP,
        )
    )
    admin = {**EMP, "id": "admin1", "role": "admin"}
    decided = _run(
        server.decide_late_arrival_request(
            created.id,
            LateArrivalDecideIn(decision="deny", note="no seats"),
            user=admin,
        )
    )
    assert decided.status == "denied"
    assert decided.admin_note == "no seats"
    assert not any(
        (u.get("update") or {}).get("$set", {}).get("status") == "in" for u in att.updates
    )


def test_late_arrival_duplicate_pending_blocked(monkeypatch):
    from fastapi import HTTPException
    from models import LateArrivalRequestIn

    today = date.today().isoformat()
    lar = FakeCollection()
    lar.docs = [
        {
            "id": "r1",
            "employee_id": "e1",
            "date": today,
            "status": "pending",
            "reason": "",
            "requested_at": "x",
        }
    ]
    monkeypatch.setattr(server, "late_arrival_requests_col", lar)
    _patch_collections(monkeypatch)
    _patch_declare_window(monkeypatch, before_cutoff=False)
    monkeypatch.setattr(server, "_today_iso", lambda: today)
    with pytest.raises(HTTPException) as err:
        _run(
            server.create_late_arrival_request(
                LateArrivalRequestIn(),
                background=_FakeBackground(),
                user=EMP,
            )
        )
    assert err.value.status_code == 400
    assert "pending" in err.value.detail.lower()
