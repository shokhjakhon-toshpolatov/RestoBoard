from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel, EmailStr, Field

from .. import auth, db
from ..services import orders as osvc
from .orders import public_view

router = APIRouter()


class LoginIn(BaseModel):
    email: str
    password: str


class RegisterIn(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    email: EmailStr
    password: str = Field(min_length=6, max_length=72)


def _pub(u: dict) -> dict:
    return {"id": u["user_id"], "name": u["name"], "role": u["role"]}


def _set_cookie(resp: Response, user: dict) -> None:
    resp.set_cookie(auth.COOKIE, auth.make_token(user), httponly=True, samesite="lax",
                    max_age=auth.TTL, path="/")


@router.post("/auth/login")
def login(body: LoginIn, resp: Response):
    with db.tx() as conn:
        u = conn.execute("SELECT * FROM users WHERE lower(email) = lower(%s)", (body.email.strip(),)).fetchone()
    if u is None or not auth.verify_password(body.password, u["password_hash"]):
        raise HTTPException(401, "Wrong email or password")
    _set_cookie(resp, u)
    return {"user": _pub(u)}


@router.post("/auth/register", status_code=201)
def register(body: RegisterIn, resp: Response):
    with db.tx() as conn:
        if conn.execute("SELECT 1 FROM users WHERE lower(email) = lower(%s)", (body.email,)).fetchone():
            raise HTTPException(409, "An account with this email already exists")
        u = conn.execute("INSERT INTO users (name, email, password_hash, role) VALUES (%s,%s,%s,'customer') "
                         "RETURNING *", (body.name.strip(), body.email.lower(), auth.hash_password(body.password))).fetchone()
    _set_cookie(resp, u)
    return {"user": _pub(u)}


@router.post("/auth/logout")
def logout(resp: Response):
    resp.delete_cookie(auth.COOKIE, path="/")
    return {"ok": True}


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
    return [{**public_view(o), "guest_token": tokens[o["id"]]} for o in rows]
