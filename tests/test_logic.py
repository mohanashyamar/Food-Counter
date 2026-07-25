"""Unit tests for cutoff logic, timezone handling, and password validation."""
from datetime import date, datetime, time, timedelta

import pytest
from fastapi import HTTPException

import server


def _at(hour: int, minute: int = 0, day: date | None = None) -> datetime:
    day = day or date.today()
    return datetime(day.year, day.month, day.day, hour, minute)


def test_can_register_blocks_past_date():
    yesterday = date.today() - timedelta(days=1)
    ok, reason = server._can_register(yesterday, time(10, 30), _at(9), holiday=False)
    assert ok is False
    assert reason == "past"


def test_can_register_blocks_holiday():
    tomorrow = date.today() + timedelta(days=1)
    ok, reason = server._can_register(tomorrow, time(10, 30), _at(9), holiday=True)
    assert ok is False
    assert reason == "holiday"


def test_can_register_blocks_after_cutoff_today():
    today = date.today()
    ok, reason = server._can_register(today, time(10, 30), _at(11, 0, today), holiday=False)
    assert ok is False
    assert reason == "cutoff"


def test_can_register_allows_before_cutoff_today():
    today = date.today()
    ok, reason = server._can_register(today, time(10, 30), _at(9, 0, today), holiday=False)
    assert ok is True
    assert reason is None


def test_can_register_allows_future_date():
    future = date.today() + timedelta(days=3)
    ok, reason = server._can_register(future, time(8, 0), _at(23, 59), holiday=False)
    assert ok is True
    assert reason is None


def test_now_business_is_timezone_aware():
    now = server._now_business()
    assert now.tzinfo is not None
    assert str(now.tzinfo) == "Asia/Kolkata"


def test_validate_password_requires_min_length():
    with pytest.raises(HTTPException):
        server._validate_password("Ab1")


def test_validate_password_requires_letters_and_digits():
    with pytest.raises(HTTPException):
        server._validate_password("onlyletters")
    with pytest.raises(HTTPException):
        server._validate_password("12345678")


def test_validate_password_accepts_strong_password():
    server._validate_password("Str0ngPass")
