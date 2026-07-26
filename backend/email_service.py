"""SendGrid transactional email service.

Sending is synchronous/blocking (SendGrid HTTP client), so callers should invoke
these helpers from a background task / threadpool. Each helper returns a record
dict describing the attempt; persistence of that record is the caller's concern
(see the email log collection in server.py).

Configuration is resolved at call time via settings_service (DB over env).
"""
import html
import logging
from typing import Optional

from sendgrid import SendGridAPIClient
from sendgrid.helpers.mail import Mail, MailSettings, SandBoxMode

import settings_service

log = logging.getLogger("email_service")

SENSITIVE_KINDS = frozenset({"temp_password", "password_reset", "mfa_reset"})


def _escape(value: str) -> str:
    return html.escape(value or "", quote=True)


def _record(
    to: str,
    subject: str,
    html_body: Optional[str],
    sent_ok: bool,
    sandbox: bool,
    *,
    kind: str = "generic",
) -> dict:
    is_sensitive = kind in SENSITIVE_KINDS
    return {
        "to": to,
        "subject": subject,
        "kind": kind,
        "html": None if is_sensitive else html_body,
        "html_redacted": is_sensitive,
        "sent_ok": sent_ok,
        "sandbox": sandbox,
    }


def send_email(to: str, subject: str, html_body: str, *, kind: str = "generic") -> dict:
    cfg = settings_service.get()
    if not cfg.sendgrid_api_key:
        log.warning("SENDGRID_API_KEY missing; email to %s not sent", to)
        return _record(to, subject, html_body, False, cfg.sendgrid_sandbox, kind=kind)
    try:
        m = Mail(
            from_email=(cfg.from_email, cfg.from_name),
            to_emails=to,
            subject=subject,
            html_content=html_body,
        )
        if cfg.sendgrid_sandbox:
            m.mail_settings = MailSettings(sandbox_mode=SandBoxMode(True))
        sg = SendGridAPIClient(cfg.sendgrid_api_key)
        resp = sg.send(m)
        ok = resp.status_code in (200, 201, 202)
        return _record(to, subject, html_body, ok, cfg.sendgrid_sandbox, kind=kind)
    except Exception as err:
        log.exception("sendgrid send failed for %s: %s", to, err)
        return _record(to, subject, html_body, False, cfg.sendgrid_sandbox, kind=kind)


def send_temp_password_email(to: str, name: str, temp_password: str) -> dict:
    cfg = settings_service.get()
    safe_name = _escape(name)
    safe_to = _escape(to)
    safe_password = _escape(temp_password)
    safe_login = _escape(f"{cfg.app_base_url}/login")
    subject = "Welcome to Meal Register \u2014 your temporary password"
    html_body = f"""
    <div style="font-family:'IBM Plex Sans',system-ui,sans-serif;max-width:520px;margin:0 auto;padding:24px;">
      <h2 style="margin:0 0 8px;color:#003763;">Welcome, {safe_name}!</h2>
      <p style="color:#4A4A4A;line-height:1.5;">Your Meal Register account is ready.</p>
      <p style="color:#4A4A4A;line-height:1.5;">Use the temporary password below to sign in. You'll be asked to set your own password on first login.</p>
      <div style="background:#EAEAEA;border:1px solid #003763;border-radius:8px;padding:16px;margin:16px 0;text-align:center;">
        <div style="font-size:12px;color:#4A4A4A;margin-bottom:4px;">TEMPORARY PASSWORD</div>
        <div style="font-family:'IBM Plex Mono',monospace;font-size:22px;font-weight:700;color:#003763;">{safe_password}</div>
      </div>
      <p style="color:#4A4A4A;">Login email: <b>{safe_to}</b></p>
      <p><a href="{safe_login}" style="background:#003763;color:#EAEAEA;padding:10px 18px;border-radius:8px;text-decoration:none;font-weight:600;">Sign in</a></p>
      <p style="color:#4A4A4A;font-size:12px;margin-top:24px;">If you didn't expect this, please contact your facility coordinator.</p>
    </div>
    """
    return send_email(to, subject, html_body, kind="temp_password")


def send_reset_email(to: str, name: str, reset_link: str) -> dict:
    safe_name = _escape(name)
    safe_link = _escape(reset_link)
    subject = "Reset your Meal Register password"
    html_body = f"""
    <div style="font-family:'IBM Plex Sans',system-ui,sans-serif;max-width:520px;margin:0 auto;padding:24px;">
      <h2 style="margin:0 0 8px;color:#003763;">Password reset</h2>
      <p style="color:#4A4A4A;line-height:1.5;">Hi {safe_name}, use the link below to reset your password. This link expires in 2 hours.</p>
      <p><a href="{safe_link}" style="background:#003763;color:#EAEAEA;padding:10px 18px;border-radius:8px;text-decoration:none;font-weight:600;">Reset password</a></p>
      <p style="color:#4A4A4A;font-size:12px;">Or copy this link:<br/><code>{safe_link}</code></p>
    </div>
    """
    return send_email(to, subject, html_body, kind="password_reset")


def send_mfa_reset_email(to: str, name: str, reset_link: str) -> dict:
    safe_name = _escape(name)
    safe_link = _escape(reset_link)
    subject = "Reset your Meal Register authenticator"
    html_body = f"""
    <div style="font-family:'IBM Plex Sans',system-ui,sans-serif;max-width:520px;margin:0 auto;padding:24px;">
      <h2 style="margin:0 0 8px;color:#003763;">Authenticator reset</h2>
      <p style="color:#4A4A4A;line-height:1.5;">Hi {safe_name}, use the link below to disable MFA and enroll a new authenticator. This link expires in 2 hours.</p>
      <p><a href="{safe_link}" style="background:#003763;color:#EAEAEA;padding:10px 18px;border-radius:8px;text-decoration:none;font-weight:600;">Reset authenticator</a></p>
      <p style="color:#4A4A4A;font-size:12px;">Or copy this link:<br/><code>{safe_link}</code></p>
    </div>
    """
    return send_email(to, subject, html_body, kind="mfa_reset")


def send_cutoff_reminder(to: str, name: str, meal_name: str, cutoff: str) -> dict:
    cfg = settings_service.get()
    safe_name = _escape(name)
    safe_meal = _escape(meal_name)
    safe_cutoff = _escape(cutoff)
    safe_app = _escape(f"{cfg.app_base_url}/me/today")
    subject = f"Reminder: {meal_name} registration closes at {cutoff}"
    html_body = f"""
    <div style="font-family:'IBM Plex Sans',system-ui,sans-serif;max-width:520px;margin:0 auto;padding:24px;">
      <h2 style="margin:0 0 8px;color:#003763;">Register for {safe_meal}</h2>
      <p style="color:#4A4A4A;">Hi {safe_name}, you haven't registered for {safe_meal} today. If you're planning to eat, please register before <b>{safe_cutoff}</b>.</p>
      <p><a href="{safe_app}" style="background:#82BC00;color:#000000;padding:10px 18px;border-radius:8px;text-decoration:none;font-weight:600;">Open Meal Register</a></p>
    </div>
    """
    return send_email(to, subject, html_body, kind="cutoff_reminder")


def send_late_arrival_request(
    to: str,
    employee_name: str,
    employee_code: str,
    request_date: str,
    reason: str = "",
) -> dict:
    """Notify an admin that an employee requested late Coming-in provision."""
    cfg = settings_service.get()
    safe_name = _escape(employee_name)
    safe_code = _escape(employee_code or "—")
    safe_date = _escape(request_date)
    safe_reason = _escape(reason.strip()) if reason and reason.strip() else ""
    safe_link = _escape(f"{cfg.app_base_url.rstrip('/')}/admin")
    subject = f"Late arrival request — {employee_name}"
    reason_block = (
        f'<p style="color:#4A4A4A;">Reason: <b>{safe_reason}</b></p>'
        if safe_reason
        else ""
    )
    html_body = f"""
    <div style="font-family:'IBM Plex Sans',system-ui,sans-serif;max-width:520px;margin:0 auto;padding:24px;">
      <h2 style="margin:0 0 8px;color:#003763;">Late arrival request</h2>
      <p style="color:#4A4A4A;line-height:1.5;">
        <b>{safe_name}</b> ({safe_code}) asked to be marked Coming in for <b>{safe_date}</b>
        so they count toward kitchen headcount.
      </p>
      {reason_block}
      <p><a href="{safe_link}" style="background:#82BC00;color:#000000;padding:10px 18px;border-radius:8px;text-decoration:none;font-weight:600;">Open Admin Dashboard</a></p>
    </div>
    """
    return send_email(to, subject, html_body, kind="late_arrival_request")


def send_test_email(to: str) -> dict:
    """Send a one-off connectivity check from Admin Settings."""
    subject = "Meal Register — test email"
    html_body = """
    <div style="font-family:'IBM Plex Sans',system-ui,sans-serif;max-width:520px;margin:0 auto;padding:24px;">
      <h2 style="margin:0 0 8px;color:#003763;">Test email</h2>
      <p style="color:#4A4A4A;line-height:1.5;">Your SendGrid settings are working.</p>
    </div>
    """
    return send_email(to, subject, html_body, kind="test")
