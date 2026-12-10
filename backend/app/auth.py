"""bcrypt password hashing + JWT in an httpOnly cookie + role dependencies.

A token carries `jti` (its own id) and `ver` (the user's token_version). Logout revokes that one token (revoked_tokens);
changing a password, role or status bumps token_version, which ends every session of that user at once."""
from __future__ import annotations

import secrets
import time

import bcrypt
import jwt
from fastapi import Cookie, Depends, Response

from . import config, db
from .errors import ApiError

COOKIE = "cafe_token"
SECRET = config.JWT_SECRET
TTL = 60 * 60 * 12                  # a normal sign-in: 12 hours, and the cookie dies with the browser
REMEMBER_TTL = 60 * 60 * 24 * 7     # "keep me signed in": 7 days on this device

MIN_PASSWORD = 8
_COMMON = {"password", "password1", "password123", "12345678", "123456789", "1234567890", "qwerty123", "qwertyuiop", "11111111",
           "00000000", "iloveyou", "admin123", "welcome1", "abc12345", "abcd1234", "1q2w3e4r", "qwerty12", "parol123", "manager123",
           "kitchen123", "customer123", "staff123", "courier123", "restoboard", "cafe1234"}


def password_problem(pw: str, email: str | None = None) -> str | None:
    """None if the password is acceptable, else a stable error code."""
    if len(pw) < MIN_PASSWORD:
        return "password_too_short"
    low = pw.lower()
    if low in _COMMON or len(set(low)) < 4:
        return "password_too_common"
    if email and email.split("@")[0].lower() in low and len(email.split("@")[0]) >= 4:
        return "password_contains_email"
    return None


def check_password(pw: str, email: str | None = None) -> None:
    code = password_problem(pw, email)
    if code:
        raise ApiError(422, code, {"password_too_short": f"Use at least {MIN_PASSWORD} characters",
                                   "password_too_common": "This password is too easy to guess",
                                   "password_contains_email": "The password must not contain your e-mail name"}[code], min=MIN_PASSWORD)


def hash_password(pw: str) -> str:
    return bcrypt.hashpw(pw.encode()[:72], bcrypt.gensalt(rounds=12)).decode()


_DUMMY_HASH = hash_password(secrets.token_urlsafe(16))


def verify_password(pw: str, hashed: str | None) -> bool:
    """Constant work whether or not the account exists (no user enumeration by timing)."""
    try:
        ok = bcrypt.checkpw(pw.encode()[:72], (hashed or _DUMMY_HASH).encode())
    except ValueError:
        return False
    return ok and hashed is not None


def make_token(user: dict, ttl: int = TTL) -> str:
    return jwt.encode({"sub": str(user["user_id"]), "ver": int(user.get("token_version") or 0), "jti": secrets.token_urlsafe(16),
                       "exp": int(time.time()) + ttl}, SECRET, algorithm="HS256")


def decode(token: str | None) -> dict | None:
    if not token:
        return None
    try:
        return jwt.decode(token, SECRET, algorithms=["HS256"], options={"require": ["exp", "sub", "jti"]})
    except jwt.PyJWTError:
        return None


def set_cookie(resp: Response, user: dict, remember: bool | None = None) -> None:
    """remember=None: a 12-hour cookie (customers, sign-up). False: a browser-session cookie, gone when the browser closes,
    with a 12-hour token behind it. True: "keep me signed in", 7 days."""
    ttl = REMEMBER_TTL if remember else TTL
    resp.set_cookie(COOKIE, make_token(user, ttl), httponly=True, samesite="lax", secure=config.COOKIE_SECURE,
                    max_age=None if remember is False else ttl, path="/")


def clear_cookie(resp: Response) -> None:
    resp.delete_cookie(COOKIE, path="/", httponly=True, samesite="lax", secure=config.COOKIE_SECURE)


def user_for_token(token: str | None) -> dict | None:
    data = decode(token)
    if data is None:
        return None
    try:
        uid = int(data["sub"])
    except (TypeError, ValueError):
        return None
    with db.tx() as conn:
        row = conn.execute("SELECT user_id, name, email, username, role, locale, phone, status, token_version, "
                           "EXISTS (SELECT 1 FROM revoked_tokens WHERE jti = %s) AS revoked FROM users WHERE user_id = %s",
                           (data["jti"], uid)).fetchone()
    if row is None or row["status"] != "active" or row["revoked"] or row["token_version"] != data.get("ver", -1):
        return None
    row.pop("revoked")
    return row


def revoke(token: str | None) -> None:
    data = decode(token)
    if data is None:
        return
    with db.tx() as conn:
        conn.execute("DELETE FROM revoked_tokens WHERE expires_at < now()")
        conn.execute("INSERT INTO revoked_tokens (jti, expires_at) VALUES (%s, to_timestamp(%s)) ON CONFLICT DO NOTHING",
                     (data["jti"], data["exp"]))


def current_user_optional(cafe_token: str | None = Cookie(default=None)) -> dict | None:
    return user_for_token(cafe_token)


def current_user(user: dict | None = Depends(current_user_optional)) -> dict:
    if user is None:
        raise ApiError(401, "not_authenticated", "Not authenticated")
    return user


def require_roles(*roles: str):
    def dep(user: dict = Depends(current_user)) -> dict:
        if user["role"] not in roles:
            raise ApiError(403, "forbidden", "Forbidden for your role")
        return user
    return dep


require_manager = require_roles("manager")
require_staff = require_roles("kitchen", "manager")
require_courier = require_roles("courier")
require_waiter = require_roles("waiter")
require_floor = require_roles("kitchen", "waiter", "manager")       # table tabs and calls: kitchen, floor staff, manager
