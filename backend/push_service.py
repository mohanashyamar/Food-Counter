"""Web Push (VAPID) notification service.

Mirrors email_service.py's shape: a blocking send function that returns a
record dict, meant to be called via run_in_threadpool/BackgroundTasks so it
never blocks the request/event loop.

To generate a keypair for a new environment:
    python -c "from py_vapid import Vapid02; v=Vapid02(); v.generate_keys(); print(v.private_pem().decode())"
See .env.example for where VAPID_PUBLIC_KEY (base64url, uncompressed point)
and VAPID_PRIVATE_KEY (PEM) are configured.
"""
import json
import logging
import os

from pywebpush import WebPushException, webpush

log = logging.getLogger("push_service")

VAPID_PUBLIC_KEY = os.environ.get("VAPID_PUBLIC_KEY", "")
VAPID_PRIVATE_KEY = os.environ.get("VAPID_PRIVATE_KEY", "")
VAPID_SUBJECT = os.environ.get("VAPID_SUBJECT", "mailto:noreply@example.com")


def push_configured() -> bool:
    return bool(VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY)


def send_push(subscription: dict, title: str, body: str, url: str = "/") -> dict:
    """Send one Web Push message. Returns a record dict; never raises.

    ``expired`` is True when the push service reports the subscription is
    gone (404/410) — the caller should delete that subscription.
    """
    record = {
        "endpoint": subscription.get("endpoint", ""),
        "sent_ok": False,
        "expired": False,
        "config_error": False,
    }
    if not push_configured():
        log.warning("VAPID keys not configured; push not sent")
        record["config_error"] = True
        return record
    payload = json.dumps({"title": title, "body": body, "url": url})
    try:
        webpush(
            subscription_info=subscription,
            data=payload,
            vapid_private_key=VAPID_PRIVATE_KEY,
            vapid_claims={"sub": VAPID_SUBJECT},
        )
        record["sent_ok"] = True
    except WebPushException as err:
        status = getattr(err.response, "status_code", None)
        if status in (404, 410):
            record["expired"] = True
        elif status in (401, 403):
            record["config_error"] = True
            log.error("push config/auth failure (status=%s): %s", status, err)
        else:
            log.warning("push send failed (status=%s): %s", status, err)
    except Exception:
        log.exception("push send crashed for endpoint %s", subscription.get("endpoint", ""))
    return record
