from typing import Literal

from fastapi import APIRouter, Cookie, Depends, Request, Response
from pydantic import BaseModel, EmailStr, Field

from ..errors import ApiError
from .. import auth, db, ratelimit
from ..services import orders as osvc
from .orders import public_view

router = APIRouter()


class LoginIn(BaseModel):
    email: str = Field(max_length=200)
    password: str = Field(max_length=200)


class RegisterIn(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    email: EmailStr
    password: str = Field(min_length=1, max_length=72)
    locale: Literal["en", "uz", "ru"] | None = None


PHONE_RE = r"^\+?[0-9][0-9 ()-]{6,19}$"


class CourierRegisterIn(BaseModel):
    """A courier applies with their phone number (customers and the restaurant call it); the manager approves the account."""
    name: str = Field(min_length=2, max_length=80)
    phone: str = Field(pattern=PHONE_RE, max_length=30)
    email: EmailStr
    password: str = Field(min_length=1, max_length=72)
    locale: Literal["en", "uz", "ru"] | None = None


class LocaleIn(BaseModel):
    locale: Literal["en", "uz", "ru"]


def _pub(u: dict) -> dict:
    return {"id": u["user_id"], "name": u["name"], "role": u["role"], "locale": u.get("locale"), "phone": u.get("phone")}


def _set_cookie(resp: Response, user: dict) -> None:
    auth.set_cookie(resp, user)


LOGIN_FAILS_PER_ACCOUNT = 8          # wrong passwords per e-mail in 15 minutes before that account is locked for the rest of the window
LOGIN_TRIES_PER_IP = 30              # login attempts per IP in 5 minutes


@router.post("/auth/login")
def login(body: LoginIn, resp: Response, request: Request):
    email = body.email.strip().lower()
    ratelimit.hit(f"login:{ratelimit.client_ip(request)}", LOGIN_TRIES_PER_IP, 300)
    fails = f"login-fail:{email}"
    ratelimit.hit(fails, LOGIN_FAILS_PER_ACCOUNT, 900, record=False)       # locked: refuse before even checking the password
    with db.tx() as conn:
        u = conn.execute("SELECT * FROM users WHERE lower(email) = %s", (email,)).fetchone()
    if not auth.verify_password(body.password, u["password_hash"] if u else None):
        ratelimit.hit(fails, LOGIN_FAILS_PER_ACCOUNT + 1, 900)                 # record the failure
        raise ApiError(401, "invalid_credentials", "Wrong email or password")
    ratelimit.clear(fails)
    if u["status"] == "pending":
        raise ApiError(403, "account_pending", "Your account is waiting for the manager's approval")
    if u["status"] == "blocked":
        raise ApiError(403, "account_blocked", "This account has been blocked")
    _set_cookie(resp, u)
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
    An e-mail that already has an account gets the same answer, so the form cannot be used to find out who is registered."""
    auth.check_password(body.password, body.email)
    with db.tx() as conn:
        conn.execute("INSERT INTO users (name, email, password_hash, role, locale, phone, status) VALUES (%s,%s,%s,'courier',%s,%s,'pending') "
                     "ON CONFLICT (email) DO NOTHING",
                     (body.name.strip(), body.email.lower(), auth.hash_password(body.password), body.locale, body.phone.strip()))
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
