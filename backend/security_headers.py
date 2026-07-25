"""HTTP security headers middleware."""
from __future__ import annotations

import os

from starlette.middleware.base import BaseHTTPMiddleware
from starlette.requests import Request
from starlette.responses import Response

COOKIE_SECURE = os.environ.get("COOKIE_SECURE", "false").lower() == "true"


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
        if COOKIE_SECURE:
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
