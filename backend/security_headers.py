"""HTTP security headers middleware."""
from __future__ import annotations

import logging
import os

from starlette.middleware.base import BaseHTTPMiddleware
from starlette.requests import Request
from starlette.responses import Response

log = logging.getLogger("security_headers")
COOKIE_SECURE = os.environ.get("COOKIE_SECURE", "false").lower() == "true"
_IS_PRODUCTION = os.environ.get("ENVIRONMENT", "development").lower() == "production"


class SecurityHeadersMiddleware(BaseHTTPMiddleware):
    async def dispatch(self, request: Request, call_next) -> Response:
        response = await call_next(request)
        response.headers.setdefault("X-Content-Type-Options", "nosniff")
        response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
        response.headers.setdefault("X-Frame-Options", "DENY")
        response.headers.setdefault("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'")
        response.headers.setdefault(
            "Permissions-Policy",
            "camera=(), microphone=(), geolocation=(), "
            "publickey-credentials-get=(self), publickey-credentials-create=(self)",
        )
        emit_hsts = COOKIE_SECURE or _IS_PRODUCTION
        if _IS_PRODUCTION and not COOKIE_SECURE:
            log.error(
                "ENVIRONMENT=production but COOKIE_SECURE is not true; "
                "emitting HSTS anyway as defense-in-depth"
            )
        if emit_hsts:
            response.headers.setdefault(
                "Strict-Transport-Security",
                "max-age=31536000; includeSubDomains",
            )
        path = request.url.path
        if path.startswith("/api/") and path not in ("/api/", "/api/health", "/api/meta/today"):
            # Authenticated and sensitive API responses must not be cached.
            if "Authorization" in request.headers or request.cookies:
                response.headers["Cache-Control"] = "no-store"
        elif path.startswith("/api/"):
            response.headers.setdefault("Cache-Control", "no-store")
        return response
