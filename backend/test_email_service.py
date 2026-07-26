"""Tests for email_service log redaction of sensitive content."""
from unittest.mock import MagicMock, patch

import email_service


def test_temp_password_record_omits_html_and_password():
    mock_cfg = MagicMock()
    mock_cfg.sendgrid_api_key = ""
    mock_cfg.sendgrid_sandbox = True
    mock_cfg.app_base_url = "https://example.com"
    mock_cfg.from_email = "noreply@example.com"
    mock_cfg.from_name = "Meal Register"
    with patch.object(email_service.settings_service, "get", return_value=mock_cfg):
        record = email_service.send_temp_password_email(
            "user@example.com", "Ada", "SuperSecretTemp1!"
        )
    assert record["kind"] == "temp_password"
    assert record["html"] is None
    assert record["html_redacted"] is True
    assert "SuperSecretTemp1!" not in str(record)


def test_reset_email_record_omits_html_and_token():
    mock_cfg = MagicMock()
    mock_cfg.sendgrid_api_key = ""
    mock_cfg.sendgrid_sandbox = True
    mock_cfg.app_base_url = "https://example.com"
    mock_cfg.from_email = "noreply@example.com"
    mock_cfg.from_name = "Meal Register"
    reset_link = "https://example.com/reset?token=eyJhbGciOiJIUzI1NiJ9.payload.sig"
    with patch.object(email_service.settings_service, "get", return_value=mock_cfg):
        record = email_service.send_reset_email("user@example.com", "Ada", reset_link)
    assert record["kind"] == "password_reset"
    assert record["html"] is None
    assert record["html_redacted"] is True
    assert "eyJhbGciOiJIUzI1NiJ9" not in str(record)


def test_mfa_reset_email_record_omits_html_and_token():
    mock_cfg = MagicMock()
    mock_cfg.sendgrid_api_key = ""
    mock_cfg.sendgrid_sandbox = True
    mock_cfg.app_base_url = "https://example.com"
    mock_cfg.from_email = "noreply@example.com"
    mock_cfg.from_name = "Meal Register"
    reset_link = "https://example.com/reset-mfa?token=eyJhbGciOiJIUzI1NiJ9.payload.sig"
    with patch.object(email_service.settings_service, "get", return_value=mock_cfg):
        record = email_service.send_mfa_reset_email("user@example.com", "Ada", reset_link)
    assert record["kind"] == "mfa_reset"
    assert record["html"] is None
    assert record["html_redacted"] is True
    assert "eyJhbGciOiJIUzI1NiJ9" not in str(record)


def test_cutoff_reminder_keeps_html():
    mock_cfg = MagicMock()
    mock_cfg.sendgrid_api_key = ""
    mock_cfg.sendgrid_sandbox = True
    mock_cfg.app_base_url = "https://example.com"
    mock_cfg.from_email = "noreply@example.com"
    mock_cfg.from_name = "Meal Register"
    with patch.object(email_service.settings_service, "get", return_value=mock_cfg):
        record = email_service.send_cutoff_reminder(
            "user@example.com", "Ada", "Lunch", "10:00"
        )
    assert record["kind"] == "cutoff_reminder"
    assert record["html_redacted"] is False
    assert record["html"]
    assert "Lunch" in record["html"]
