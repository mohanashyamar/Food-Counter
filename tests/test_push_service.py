"""Unit tests for push_service.send_push (mocked webpush, no network)."""
from unittest.mock import MagicMock, patch

from pywebpush import WebPushException

import push_service


def test_send_push_reports_unconfigured_when_keys_missing():
    with patch.object(push_service, "VAPID_PUBLIC_KEY", ""), patch.object(push_service, "VAPID_PRIVATE_KEY", ""):
        result = push_service.send_push({"endpoint": "https://example.com/x", "keys": {}}, "T", "B")
    assert result["sent_ok"] is False
    assert result["expired"] is False
    assert result["config_error"] is True


def test_send_push_marks_config_error_on_401():
    resp = MagicMock(status_code=401)
    with patch.object(push_service, "VAPID_PUBLIC_KEY", "pub"), patch.object(push_service, "VAPID_PRIVATE_KEY", "priv"), \
         patch("push_service.webpush", side_effect=WebPushException("unauthorized", response=resp)):
        result = push_service.send_push({"endpoint": "https://example.com/x", "keys": {}}, "T", "B")
    assert result["sent_ok"] is False
    assert result["expired"] is False
    assert result["config_error"] is True


def test_send_push_success():
    with patch.object(push_service, "VAPID_PUBLIC_KEY", "pub"), patch.object(push_service, "VAPID_PRIVATE_KEY", "priv"), \
         patch("push_service.webpush", return_value=None):
        result = push_service.send_push({"endpoint": "https://example.com/x", "keys": {}}, "T", "B")
    assert result["sent_ok"] is True
    assert result["expired"] is False
    assert result["config_error"] is False


def test_send_push_marks_expired_on_410():
    resp = MagicMock(status_code=410)
    with patch.object(push_service, "VAPID_PUBLIC_KEY", "pub"), patch.object(push_service, "VAPID_PRIVATE_KEY", "priv"), \
         patch("push_service.webpush", side_effect=WebPushException("gone", response=resp)):
        result = push_service.send_push({"endpoint": "https://example.com/x", "keys": {}}, "T", "B")
    assert result["sent_ok"] is False
    assert result["expired"] is True


def test_send_push_does_not_mark_expired_on_other_errors():
    resp = MagicMock(status_code=500)
    with patch.object(push_service, "VAPID_PUBLIC_KEY", "pub"), patch.object(push_service, "VAPID_PRIVATE_KEY", "priv"), \
         patch("push_service.webpush", side_effect=WebPushException("server error", response=resp)):
        result = push_service.send_push({"endpoint": "https://example.com/x", "keys": {}}, "T", "B")
    assert result["sent_ok"] is False
    assert result["expired"] is False
