"""bcrypt password hashing + JWT in an httpOnly cookie + role dependencies."""
from __future__ import annotations

import os
import time

import bcrypt
import jwt
from fastapi import Cookie, Depends, HTTPException

from . import db
from .errors import ApiError

COOKIE = "cafe_token"
SECRET = os.environ.get("JWT_SECRET", "dev-secret-change-me-in-production-0123456789")
TTL = 60 * 60 * 12


def hash_password(pw: str) -> str:
    return bcrypt.hashpw(pw.encode()[:72], bcrypt.gensalt(rounds=12)).decode()


def verify_password(pw: str, hashed: str) -> bool:
    try:
        return bcrypt.checkpw(pw.encode()[:72], hashed.encode())
    except ValueError:
        return False


def make_token(user: dict) -> str:
    return jwt.encode({"sub": str(user["user_id"]), "role": user["role"], "exp": int(time.time()) + TTL},
                      SECRET, algorithm="HS256")


def current_user_optional(cafe_token: str | None = Cookie(default=None)) -> dict | None:
    if not cafe_token:
        return None
    try:
        data = jwt.decode(cafe_token, SECRET, algorithms=["HS256"])
    except jwt.PyJWTError:
        return None
    with db.tx() as conn:
        row = conn.execute("SELECT user_id, name, email, role, locale, phone, status FROM users WHERE user_id = %s",
                           (int(data["sub"]),)).fetchone()
    if row is not None and row["status"] != "active":      # blocked / not yet approved accounts lose access at once
        return None
    return row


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
