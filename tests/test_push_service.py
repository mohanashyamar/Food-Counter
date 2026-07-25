"""Unit tests for push_service.send_push (mocked webpush, no network)."""
from dataclasses import replace
from unittest.mock import MagicMock, patch

from pywebpush import WebPushException

import push_service
import settings_service


def _cfg(**overrides):
    base = settings_service.ResolvedSettings(
        sendgrid_api_key="",
        from_email="noreply@example.com",
        from_name="Meal Registration",
        sendgrid_sandbox=True,
        vapid_public_key="",
        vapid_private_key="",
        vapid_subject="mailto:noreply@example.com",
        push_reminders_enabled=True,
        push_reminder_lead_minutes=30,
        business_tz="Asia/Kolkata",
        passkeys_enabled=False,
        app_base_url="http://localhost:3000",
    )
    return replace(base, **overrides)


def test_send_push_reports_unconfigured_when_keys_missing():
    with patch.object(settings_service, "get", return_value=_cfg()):
        result = push_service.send_push({"endpoint": "https://example.com/x", "keys": {}}, "T", "B")
    assert result["sent_ok"] is False
    assert result["expired"] is False
    assert result["config_error"] is True


def test_send_push_marks_config_error_on_401():
    resp = MagicMock(status_code=401)
    with patch.object(settings_service, "get", return_value=_cfg(vapid_public_key="pub", vapid_private_key="priv")), \
         patch("push_service.webpush", side_effect=WebPushException("unauthorized", response=resp)):
        result = push_service.send_push({"endpoint": "https://example.com/x", "keys": {}}, "T", "B")
    assert result["sent_ok"] is False
    assert result["expired"] is False
    assert result["config_error"] is True


def test_send_push_success():
    with patch.object(settings_service, "get", return_value=_cfg(vapid_public_key="pub", vapid_private_key="priv")), \
         patch("push_service.webpush", return_value=None):
        result = push_service.send_push({"endpoint": "https://example.com/x", "keys": {}}, "T", "B")
    assert result["sent_ok"] is True
    assert result["expired"] is False
    assert result["config_error"] is False


def test_send_push_marks_expired_on_410():
    resp = MagicMock(status_code=410)
    with patch.object(settings_service, "get", return_value=_cfg(vapid_public_key="pub", vapid_private_key="priv")), \
         patch("push_service.webpush", side_effect=WebPushException("gone", response=resp)):
        result = push_service.send_push({"endpoint": "https://example.com/x", "keys": {}}, "T", "B")
    assert result["sent_ok"] is False
    assert result["expired"] is True


def test_send_push_does_not_mark_expired_on_other_errors():
    resp = MagicMock(status_code=500)
    with patch.object(settings_service, "get", return_value=_cfg(vapid_public_key="pub", vapid_private_key="priv")), \
         patch("push_service.webpush", side_effect=WebPushException("server error", response=resp)):
        result = push_service.send_push({"endpoint": "https://example.com/x", "keys": {}}, "T", "B")
    assert result["sent_ok"] is False
    assert result["expired"] is False
