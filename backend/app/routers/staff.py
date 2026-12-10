"""Staff accounts, managed by the manager / owner only: approve courier sign-ups, add chefs and couriers, edit phones, block accounts."""
from typing import Literal

from fastapi import APIRouter, Depends, Query, Response
from pydantic import BaseModel, EmailStr, Field

from .. import auth, db
from ..errors import ApiError

router = APIRouter(prefix="/admin/staff", dependencies=[Depends(auth.require_manager)])
PHONE_RE = r"^\+?[0-9][0-9 ()-]{6,19}$"
Role = Literal["kitchen", "courier", "waiter", "manager"]          # 'kitchen' = chef
Status = Literal["active", "pending", "blocked"]


class StaffIn(BaseModel):
    name: str = Field(min_length=2, max_length=80)
    username: str = Field(min_length=3, max_length=30)
    email: EmailStr | None = None
    phone: str | None = Field(default=None, pattern=PHONE_RE, max_length=30)
    role: Role
    password: str = Field(min_length=6, max_length=72)


class StaffPatch(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=80)
    phone: str | None = Field(default=None, pattern=PHONE_RE, max_length=30)
    role: Role | None = None
    status: Status | None = None
    password: str | None = Field(default=None, min_length=6, max_length=72)


def _view(r: dict) -> dict:
    return {"id": r["user_id"], "name": r["name"], "username": r["username"], "email": r["email"], "phone": r["phone"], "role": r["role"], "status": r["status"],
            "delivered": r.get("delivered", 0), "active": r.get("active", 0)}


_SELECT = ("SELECT u.user_id, u.name, u.username, u.email, u.phone, u.role, u.status, "
           "(SELECT count(*) FROM orders o WHERE o.courier_id = u.user_id AND o.status = 'served') AS delivered, "
           "(SELECT count(*) FROM orders o WHERE o.courier_id = u.user_id AND o.status IN ('ready', 'out_for_delivery')) AS active FROM users u")


@router.get("")
def staff_list(role: str | None = None, status: str | None = None, q: str | None = None, limit: int = Query(default=200, ge=1, le=500)):
    where, params = ["u.role <> 'customer'"], []
    if role:
        where.append("u.role = %s"); params.append(role)
    if status:
        where.append("u.status = %s"); params.append(status)
    if q and q.strip():
        digits = "".join(ch for ch in q if ch.isdigit())
        cond = "(u.name ILIKE %s OR u.email ILIKE %s OR u.username ILIKE %s"
        params += [f"%{q.strip()}%", f"%{q.strip()}%", f"%{q.strip()}%"]
        if len(digits) >= 3:
            cond += " OR regexp_replace(coalesce(u.phone, ''), '\\D', '', 'g') LIKE %s"
            params.append(f"%{digits}%")
        where.append(cond + ")")
    with db.tx() as conn:
        rows = conn.execute(f"{_SELECT} WHERE {' AND '.join(where)} ORDER BY (u.status = 'pending') DESC, u.role, u.name LIMIT %s", params + [limit]).fetchall()
        pending = conn.execute("SELECT count(*) AS n FROM users WHERE role <> 'customer' AND status = 'pending'").fetchone()["n"]
    return {"pending": pending, "items": [_view(r) for r in rows]}


@router.get("/pending")
def pending():
    with db.tx() as conn:
        return {"pending": conn.execute("SELECT count(*) AS n FROM users WHERE role <> 'customer' AND status = 'pending'").fetchone()["n"]}


@router.post("", status_code=201)
def create(body: StaffIn):
    if body.role == "courier" and not body.phone:
        raise ApiError(422, "courier_needs_phone", "A courier needs a phone number")
    from .auth import _check_username
    username = _check_username(body.username)
    auth.check_password(body.password, username)
    with db.tx() as conn:
        if body.email and conn.execute("SELECT 1 FROM users WHERE lower(email) = lower(%s)", (body.email,)).fetchone():
            raise ApiError(409, "email_taken", "An account with this email already exists")
        r = conn.execute("INSERT INTO users (name, username, email, password_hash, role, phone, status) VALUES (%s,%s,%s,%s,%s,%s,'active') RETURNING user_id",
                         (body.name.strip(), username, body.email.lower() if body.email else None, auth.hash_password(body.password), body.role, body.phone)).fetchone()
        row = conn.execute(f"{_SELECT} WHERE u.user_id = %s", (r["user_id"],)).fetchone()
    return _view(row)


@router.patch("/{user_id}")
def update(user_id: int, body: StaffPatch, resp: Response, me: dict = Depends(auth.require_manager)):
    with db.tx() as conn:
        u = conn.execute("SELECT * FROM users WHERE user_id = %s AND role <> 'customer' FOR UPDATE", (user_id,)).fetchone()
        if u is None:
            raise ApiError(404, "staff_not_found", "Staff member not found")
        role, status = body.role or u["role"], body.status or u["status"]
        phone = body.phone if body.phone is not None else u["phone"]
        if user_id == me["user_id"] and (role != u["role"] or status != "active"):
            raise ApiError(409, "cannot_change_self", "You cannot change your own role or block yourself")
        if role == "courier" and not phone:
            raise ApiError(422, "courier_needs_phone", "A courier needs a phone number")
        if u["role"] == "manager" and (role != "manager" or status != "active"):
            others = conn.execute("SELECT count(*) AS n FROM users WHERE role = 'manager' AND status = 'active' AND user_id <> %s", (user_id,)).fetchone()["n"]
            if others == 0:
                raise ApiError(409, "last_manager", "There must be at least one active manager")
        if body.password:
            auth.check_password(body.password, u["username"] or u["email"])
        if status == "blocked" and u["role"] == "courier":                       # a blocked courier drops what they were carrying
            conn.execute("UPDATE orders SET courier_id = NULL WHERE courier_id = %s AND status = 'ready'", (user_id,))
        if u["role"] == "waiter" and (role != "waiter" or status != "active"):   # their tables go back to every waiter
            conn.execute("UPDATE dining_tables SET waiter_id = NULL WHERE waiter_id = %s", (user_id,))
        # a new password, role or status ends every session the account has open (stolen cookies stop working)
        bump = bool(body.password) or role != u["role"] or status != u["status"]
        conn.execute("UPDATE users SET name = %s, phone = %s, role = %s, status = %s, password_hash = %s, "
                     "token_version = token_version + %s WHERE user_id = %s",
                     ((body.name or u["name"]).strip(), phone, role, status,
                      auth.hash_password(body.password) if body.password else u["password_hash"], int(bump), user_id))
        row = conn.execute(f"{_SELECT} WHERE u.user_id = %s", (user_id,)).fetchone()
        fresh = conn.execute("SELECT user_id, token_version FROM users WHERE user_id = %s", (user_id,)).fetchone()
    if bump and user_id == me["user_id"]:            # the manager changed their own password: keep this browser signed in
        auth.set_cookie(resp, fresh)
    return _view(row)
