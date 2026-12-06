"""Security headers on every response (pure ASGI middleware, so streaming responses are untouched).

The page CSP allows only what the app really loads: its own scripts, Google Fonts, OpenStreetMap tiles / search / embedded
map, the OSRM routing services, and https dish photos. frame-ancestors 'none' stops other sites from framing the app
(clickjacking). A response that sets its own Content-Security-Policy (uploads, AI report files) keeps it."""
from __future__ import annotations

from . import config

PAGE_CSP = "; ".join((
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com",
    "img-src 'self' data: blob: https:",
    "connect-src 'self' https://nominatim.openstreetmap.org https://router.project-osrm.org https://routing.openstreetmap.de",
    "frame-src https://www.openstreetmap.org",
    "worker-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
))
API_CSP = "default-src 'none'; frame-ancestors 'none'"

COMMON = [
    (b"x-content-type-options", b"nosniff"),
    (b"x-frame-options", b"DENY"),
    (b"referrer-policy", b"strict-origin-when-cross-origin"),
    (b"permissions-policy", b"camera=(), microphone=(), payment=(), usb=(), geolocation=(self)"),
    (b"cross-origin-opener-policy", b"same-origin"),
]
HSTS = (b"strict-transport-security", b"max-age=31536000; includeSubDomains")


class SecurityHeaders:
    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return await self.app(scope, receive, send)
        path = scope.get("path", "")
        is_api = path.startswith("/api/")
        dev_docs = not config.PRODUCTION and path in ("/docs", "/redoc")      # Swagger UI loads its scripts from a CDN

        async def wrapped(message):
            if message["type"] == "http.response.start":
                headers = list(message.get("headers", []))
                have = {k.lower() for k, _ in headers}
                extra = [h for h in COMMON if h[0] not in have]
                if b"content-security-policy" not in have and not dev_docs:
                    extra.append((b"content-security-policy", (API_CSP if is_api else PAGE_CSP).encode()))
                if is_api and b"cache-control" not in have:
                    extra.append((b"cache-control", b"no-store"))          # personal data never sits in shared caches
                if config.PRODUCTION:
                    extra.append(HSTS)
                message["headers"] = headers + extra
            await send(message)

        await self.app(scope, receive, wrapped)
