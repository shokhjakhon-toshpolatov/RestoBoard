from typing import Literal

from fastapi import APIRouter, Cookie, Depends, Request, Response
from pydantic import BaseModel, EmailStr, Field

from ..errors import ApiError
from .. import auth, db, ratelimit
from ..services import orders as osvc
from .orders import public_view

router = APIRouter()


USERNAME_RE = r"^[a-z0-9][a-z0-9._-]{2,29}$"


class LoginIn(BaseModel):
    login: str | None = Field(default=None, max_length=200)     # username (waiter1) or e-mail
    email: str | None = Field(default=None, max_length=200)     # older clients send the e-mail here
    password: str = Field(max_length=200)
    remember: bool = False          # "keep me signed in on this device"


class RegisterIn(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    email: EmailStr
    password: str = Field(min_length=1, max_length=72)
    locale: Literal["en", "uz", "ru"] | None = None


PHONE_RE = r"^\+?[0-9][0-9 ()-]{6,19}$"


def _username(v: str) -> str:
    return v.strip().lower()


class CourierRegisterIn(BaseModel):
    """A courier applies with their phone number (customers and the restaurant call it); the manager approves the account."""
    name: str = Field(min_length=2, max_length=80)
    phone: str = Field(pattern=PHONE_RE, max_length=30)
    username: str = Field(min_length=3, max_length=30)
    email: EmailStr | None = None
    password: str = Field(min_length=1, max_length=72)
    locale: Literal["en", "uz", "ru"] | None = None


class WaiterRegisterIn(BaseModel):
    """A waiter applies; the manager approves the account in Team."""
    name: str = Field(min_length=2, max_length=80)
    phone: str | None = Field(default=None, pattern=PHONE_RE, max_length=30)
    username: str = Field(min_length=3, max_length=30)
    email: EmailStr | None = None
    password: str = Field(min_length=1, max_length=72)
    locale: Literal["en", "uz", "ru"] | None = None


class LocaleIn(BaseModel):
    locale: Literal["en", "uz", "ru"]


def _pub(u: dict) -> dict:
    return {"id": u["user_id"], "name": u["name"], "role": u["role"], "locale": u.get("locale"), "phone": u.get("phone"), "username": u.get("username")}


def _check_username(v: str) -> str:
    """A valid, free username. A taken one is said plainly: usernames are not private like e-mail addresses."""
    import re
    u = _username(v)
    if not re.match(USERNAME_RE, u):
        raise ApiError(422, "bad_username", "Use 3-30 lowercase letters, digits, dots, dashes or underscores")
    with db.tx() as conn:
        if conn.execute("SELECT 1 FROM users WHERE username = %s", (u,)).fetchone():
            raise ApiError(409, "username_taken", "This username is taken")
    return u


def _set_cookie(resp: Response, user: dict, remember: bool | None = None) -> None:
    auth.set_cookie(resp, user, remember)


LOGIN_FAILS_PER_ACCOUNT = 8          # wrong passwords per e-mail in 15 minutes before that account is locked for the rest of the window
LOGIN_TRIES_PER_IP = 30              # login attempts per IP in 5 minutes


@router.post("/auth/login")
def login(body: LoginIn, resp: Response, request: Request):
    ident = (body.login or body.email or "").strip().lower()
    ratelimit.hit(f"login:{ratelimit.client_ip(request)}", LOGIN_TRIES_PER_IP, 300)
    fails = f"login-fail:{ident}"
    try:
        ratelimit.hit(fails, LOGIN_FAILS_PER_ACCOUNT, 900, record=False)   # locked: refuse before even checking the password
    except ApiError as e:
        retry = int((e.params or {}).get("retry_after", 900))
        err = ApiError(429, "login_locked", "Too many wrong passwords. This account is locked for a few minutes.",
                       retry_after=retry, minutes=max(1, -(-retry // 60)))
        err.headers = {"Retry-After": str(retry)}
        raise err from None
    with db.tx() as conn:
        u = conn.execute("SELECT * FROM users WHERE lower(email) = %s OR username = %s LIMIT 1", (ident, ident)).fetchone() if ident else None
    if not auth.verify_password(body.password, u["password_hash"] if u else None):
        ratelimit.hit(fails, LOGIN_FAILS_PER_ACCOUNT + 1, 900)                 # record the failure
        raise ApiError(401, "invalid_credentials", "Wrong email or password")
    ratelimit.clear(fails)
    if u["status"] == "pending":
        raise ApiError(403, "account_pending", "Your account is waiting for the manager's approval")
    if u["status"] == "blocked":
        raise ApiError(403, "account_blocked", "This account has been blocked")
    _set_cookie(resp, u, body.remember)
    return {"user": _pub(u)}


@router.post("/auth/register", status_code=201, dependencies=[Depends(ratelimit.limit("register", 10, 3600))])
def register(body: RegisterIn, resp: Response):
    auth.check_password(body.password, body.email)
    with db.tx() as conn:
        if conn.execute("SELECT 1 FROM users WHERE lower(email) = lower(%s)", (body.email,)).fetchone():
            raise ApiError(409, "email_taken", "An account with this email already exists")
        u = conn.execute("INSERT INTO users (name, email, password_hash, role, locale) VALUES (%s,%s,%s,'customer',%s) "
                         "RETURNING *", (body.name.strip(), body.email.lower(), auth.hash_password(body.password),
                                         body.locale)).fetchone()
    _set_cookie(resp, u)
    return {"user": _pub(u)}


@router.post("/auth/register-courier", status_code=201, dependencies=[Depends(ratelimit.limit("register-courier", 5, 3600))])
def register_courier(body: CourierRegisterIn):
    """Courier sign-up. No session is started: the account stays 'pending' until a manager approves it in the admin panel.
    An e-mail that already has an account gets the same answer, so the form cannot be used to find out who is registered.
    A taken username is reported (409 username_taken)."""
    username = _check_username(body.username)
    auth.check_password(body.password, username)
    with db.tx() as conn:
        conn.execute("INSERT INTO users (name, username, email, password_hash, role, locale, phone, status) VALUES (%s,%s,%s,%s,'courier',%s,%s,'pending') "
                     "ON CONFLICT DO NOTHING",
                     (body.name.strip(), username, body.email.lower() if body.email else None, auth.hash_password(body.password), body.locale, body.phone.strip()))
    return {"status": "pending"}


@router.post("/auth/register-waiter", status_code=201, dependencies=[Depends(ratelimit.limit("register-waiter", 5, 3600))])
def register_waiter(body: WaiterRegisterIn):
    """Waiter sign-up: the account stays 'pending' until a manager approves it. Same answer for an e-mail that already exists."""
    username = _check_username(body.username)
    auth.check_password(body.password, username)
    with db.tx() as conn:
        conn.execute("INSERT INTO users (name, username, email, password_hash, role, locale, phone, status) VALUES (%s,%s,%s,%s,'waiter',%s,%s,'pending') "
                     "ON CONFLICT DO NOTHING",
                     (body.name.strip(), username, body.email.lower() if body.email else None, auth.hash_password(body.password), body.locale,
                      body.phone.strip() if body.phone else None))
    return {"status": "pending"}


@router.post("/auth/logout")
def logout(resp: Response, cafe_token: str | None = Cookie(default=None)):
    auth.revoke(cafe_token)                     # the token stops working even if someone copied it
    auth.clear_cookie(resp)
    return {"ok": True}


@router.put("/auth/locale")
def set_locale(body: LocaleIn, user: dict = Depends(auth.current_user)):
    """Remember the signed-in user's preferred UI language."""
    with db.tx() as conn:
        conn.execute("UPDATE users SET locale = %s WHERE user_id = %s", (body.locale, user["user_id"]))
    return {"user": _pub({**user, "locale": body.locale})}


@router.get("/auth/me")
def me(user: dict = Depends(auth.current_user)):
    return {"user": _pub(user)}


@router.get("/me/orders")
def my_orders(user: dict = Depends(auth.current_user)):
    with db.tx() as conn:
        rows = osvc.fetch_orders(conn, "o.user_id = %s", (user["user_id"],), order_by="o.created_at DESC", limit=100)
    with db.tx() as conn:
        tokens = {r["order_id"]: r["guest_token"] for r in conn.execute(
            "SELECT order_id, guest_token FROM orders WHERE user_id = %s", (user["user_id"],)).fetchall()}
    return [{**public_view(o, guest=True), "guest_token": tokens[o["id"]]} for o in rows]
