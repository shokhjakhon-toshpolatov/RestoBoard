"""Cross-site request forgery guard for the cookie-authenticated API.

The login cookie is SameSite=Lax, which already keeps it off most cross-site POSTs. This is the second lock: a browser
always sends `Origin` on POST / PUT / PATCH / DELETE, so a state-changing /api request whose Origin is neither this site
(the Host the browser asked for) nor one of CORS_ORIGINS is refused before it reaches any route. Requests without an
Origin header (curl, server-to-server, tests) are not browsers acting for a signed-in user and pass through."""
from __future__ import annotations

import json
from urllib.parse import urlsplit

SAFE = {"GET", "HEAD", "OPTIONS"}


class OriginCheck:
    def __init__(self, app, allowed: list[str]):
        self.app = app
        self.allowed = {o.rstrip("/").lower() for o in allowed}

    def _ok(self, origin: str, hosts: set[str]) -> bool:
        origin = origin.rstrip("/").lower()
        if origin in self.allowed:
            return True
        if origin == "null":                    # sandboxed frames, file:// pages
            return False
        return urlsplit(origin).netloc in hosts

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http" or scope["method"] in SAFE or not scope.get("path", "").startswith("/api/"):
            return await self.app(scope, receive, send)
        headers = {k.decode("latin-1").lower(): v.decode("latin-1") for k, v in scope.get("headers", [])}
        origin = headers.get("origin")
        if origin is not None:
            hosts = {h.strip().lower() for h in (headers.get("host", ""), *headers.get("x-forwarded-host", "").split(",")) if h.strip()}
            if not self._ok(origin, hosts):
                body = json.dumps({"detail": "Cross-site request refused", "code": "bad_origin"}).encode()
                await send({"type": "http.response.start", "status": 403,
                            "headers": [(b"content-type", b"application/json"), (b"content-length", str(len(body)).encode())]})
                await send({"type": "http.response.body", "body": body})
                return
        await self.app(scope, receive, send)
