"""Web Push (VAPID) notification service.

Mirrors email_service.py's shape: a blocking send function that returns a
record dict, meant to be called via run_in_threadpool/BackgroundTasks so it
never blocks the request/event loop.

Configuration is resolved at call time via settings_service (DB over env).
Generate keys from Admin Settings or:

    python -c "from settings_service import generate_vapid_keypair; print(generate_vapid_keypair())"
"""
import json
import logging

from pywebpush import WebPushException, webpush

import settings_service

log = logging.getLogger("push_service")


def push_configured() -> bool:
    cfg = settings_service.get()
    return bool(cfg.vapid_public_key and cfg.vapid_private_key)


def vapid_public_key() -> str:
    return settings_service.get().vapid_public_key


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
    cfg = settings_service.get()
    if not (cfg.vapid_public_key and cfg.vapid_private_key):
        log.warning("VAPID keys not configured; push not sent")
        record["config_error"] = True
        return record
    payload = json.dumps({"title": title, "body": body, "url": url})
    try:
        webpush(
            subscription_info=subscription,
            data=payload,
            vapid_private_key=cfg.vapid_private_key,
            vapid_claims={"sub": cfg.vapid_subject},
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
