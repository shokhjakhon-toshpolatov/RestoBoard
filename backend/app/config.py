"""Runtime configuration from the environment / backend/.env. Imported before anything that needs a secret.

APP_ENV          development (default) | production
JWT_SECRET       required in production (>= 32 chars). In development a random one is generated once and saved to backend/.env.
DEMO_PAYMENTS    1 = the "pay online" step is a demo that marks orders paid without charging anyone. Default: on in development,
                 OFF in production (no real payment provider is connected yet).
COOKIE_SECURE    1 = the login cookie is only sent over HTTPS. Default: on in production.
"""
from __future__ import annotations

import logging
import os
import secrets
from pathlib import Path

ENV_FILE = Path(__file__).resolve().parents[1] / ".env"

try:
    from dotenv import load_dotenv
    load_dotenv(ENV_FILE)
except ImportError:  # pragma: no cover
    pass

log = logging.getLogger("uvicorn.error")

APP_ENV = (os.environ.get("APP_ENV") or "development").strip().lower()
PRODUCTION = APP_ENV == "production"

# the secret that used to be hard-coded; a token signed with it must never be accepted
_KNOWN_BAD = {"dev-secret-change-me-in-production-0123456789", "change-me", "secret", "changeme"}


def _flag(name: str, default: bool) -> bool:
    v = (os.environ.get(name) or "").strip().lower()
    return default if not v else v in ("1", "true", "yes", "on")


def _jwt_secret() -> str:
    s = (os.environ.get("JWT_SECRET") or "").strip()
    if s and s not in _KNOWN_BAD and len(s) >= 32:
        return s
    if PRODUCTION:
        raise RuntimeError("JWT_SECRET must be set to a random value of at least 32 characters in production "
                           "(python -c \"import secrets; print(secrets.token_urlsafe(48))\")")
    # development: make one up and remember it, so logins survive restarts
    s = secrets.token_urlsafe(48)
    try:
        with ENV_FILE.open("a", encoding="utf-8") as f:
            f.write(f"\n# generated for local development; never commit\nJWT_SECRET={s}\n")
        log.warning("JWT_SECRET was missing or weak: generated a new one in %s", ENV_FILE)
    except OSError:
        log.warning("JWT_SECRET was missing or weak: using a random one for this process only")
    os.environ["JWT_SECRET"] = s
    return s


JWT_SECRET = _jwt_secret()
DEMO_PAYMENTS = _flag("DEMO_PAYMENTS", not PRODUCTION)
COOKIE_SECURE = _flag("COOKIE_SECURE", PRODUCTION)
