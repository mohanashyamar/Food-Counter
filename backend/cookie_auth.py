"""Align cookie max_age with SESSION_TTL_MINUTES."""
from __future__ import annotations

import os
import secrets
from typing import Optional

from fastapi import Request, Response

SESSION_COOKIE = os.environ.get("SESSION_COOKIE_NAME", "mr_session")
CSRF_COOKIE = os.environ.get("CSRF_COOKIE_NAME", "csrf_token")
COOKIE_SECURE = os.environ.get("COOKIE_SECURE", "false").lower() == "true"
COOKIE_SAMESITE = os.environ.get("COOKIE_SAMESITE", "lax")
COOKIE_PATH = "/"
SESSION_TTL_MINUTES = int(os.environ.get("SESSION_TTL_MINUTES", "720"))
COOKIE_MAX_AGE = max(60, SESSION_TTL_MINUTES * 60)


def new_csrf_token() -> str:
    return secrets.token_urlsafe(32)


def set_session_cookies(response: Response, session_id: str, csrf_token: str) -> None:
    response.set_cookie(
        key=SESSION_COOKIE,
        value=session_id,
        httponly=True,
        secure=COOKIE_SECURE,
        samesite=COOKIE_SAMESITE,
        path=COOKIE_PATH,
        max_age=COOKIE_MAX_AGE,
    )
    response.set_cookie(
        key=CSRF_COOKIE,
        value=csrf_token,
        httponly=False,
        secure=COOKIE_SECURE,
        samesite=COOKIE_SAMESITE,
        path=COOKIE_PATH,
        max_age=COOKIE_MAX_AGE,
    )


def clear_session_cookies(response: Response) -> None:
    response.delete_cookie(
        SESSION_COOKIE,
        path=COOKIE_PATH,
        secure=COOKIE_SECURE,
        httponly=True,
        samesite=COOKIE_SAMESITE,
    )
    response.delete_cookie(
        CSRF_COOKIE,
        path=COOKIE_PATH,
        secure=COOKIE_SECURE,
        httponly=False,
        samesite=COOKIE_SAMESITE,
    )


def read_session_id(request: Request) -> Optional[str]:
    return request.cookies.get(SESSION_COOKIE)


def read_csrf_cookie(request: Request) -> Optional[str]:
    return request.cookies.get(CSRF_COOKIE)


def csrf_header_matches(request: Request) -> bool:
    cookie = read_csrf_cookie(request)
    header = request.headers.get("x-csrf-token") or request.headers.get("X-CSRF-Token")
    if not cookie or not header:
        return False
    return secrets.compare_digest(cookie, header)


UNSAFE_METHODS = frozenset({"POST", "PUT", "PATCH", "DELETE"})
