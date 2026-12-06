"""User interactions: guest complaints about an order, and the owner's view of them plus the archive of order chats.
Guests file / follow their own complaints with the order token; everything under /admin/interactions is for the manager (owner) only."""
from typing import Literal

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel, Field

from .. import auth, db, ratelimit
from ..errors import ApiError
from ..services import orders as osvc
from .orders import order_token, token_matches

router = APIRouter()
CATEGORIES = ("not_delivered", "wrong_order", "missing_items", "late", "quality", "courier", "other")
STATUSES = ("open", "in_progress", "resolved", "rejected")
MAX_PER_ORDER = 5


class ComplaintIn(BaseModel):
    category: Literal["not_delivered", "wrong_order", "missing_items", "late", "quality", "courier", "other"]
    body: str = Field(default="", max_length=1000)


class ComplaintPatch(BaseModel):
    status: Literal["open", "in_progress", "resolved", "rejected"] | None = None
    admin_note: str | None = Field(default=None, max_length=1000)


def _guest_check(conn, order: dict, token: str | None, user: dict | None) -> None:
    """Only the guest who placed the order (token) or its account owner may file / read complaints - not staff."""
    if user and user["role"] == "customer" and order["user_id"] == user["user_id"]:
        return
    if token_matches(conn, order["id"], token):
        return
    raise ApiError(403, "invalid_order_token", "Invalid order token")


def _guest_view(r: dict) -> dict:
    return {"id": r["complaint_id"], "category": r["category"], "body": r["body"], "status": r["status"],
            "admin_note": r["admin_note"], "created_at": r["created_at"], "resolved_at": r["resolved_at"]}


@router.get("/orders/{order_id}/complaints")
def my_complaints(order_id: int, token: str | None = Depends(order_token), user: dict | None = Depends(auth.current_user_optional)):
    with db.tx() as conn:
        o = osvc.get_order(conn, order_id)
        _guest_check(conn, o, token, user)
        rows = conn.execute("SELECT * FROM complaints WHERE order_id = %s ORDER BY complaint_id DESC", (order_id,)).fetchall()
    return [_guest_view(r) for r in rows]


@router.post("/orders/{order_id}/complaints", status_code=201, dependencies=[Depends(ratelimit.limit("complaint", 10, 3600))])
def file_complaint(order_id: int, body: ComplaintIn, token: str | None = Depends(order_token), user: dict | None = Depends(auth.current_user_optional)):
    text = body.body.strip()
    if body.category == "other" and len(text) < 3:
        raise ApiError(422, "complaint_needs_text", "Please describe the problem")
    with db.tx() as conn:
        o = osvc.get_order(conn, order_id)
        _guest_check(conn, o, token, user)
        n = conn.execute("SELECT count(*) AS n FROM complaints WHERE order_id = %s", (order_id,)).fetchone()["n"]
        if n >= MAX_PER_ORDER:
            raise ApiError(429, "complaint_limit", "Too many complaints for this order")
        uid = user["user_id"] if user and user["role"] == "customer" else None
        r = conn.execute("INSERT INTO complaints (order_id, user_id, category, body) VALUES (%s, %s, %s, %s) RETURNING *",
                         (order_id, uid, body.category, text)).fetchone()
    return _guest_view(r)


# ---------------------------------------------------------------- owner (manager) side
admin = APIRouter(prefix="/admin/interactions", dependencies=[Depends(auth.require_manager)])


def _order_card(o: dict) -> dict:
    return {"id": o["id"], "channel": o["channel"], "status": o["status"], "table_no": o["table_no"], "created_at": o["created_at"],
            "customer_name": o["customer_name"], "customer_phone": o["customer_phone"], "delivery_address": o["delivery_address"],
            "total": o["total"], "paid": o["paid"], "items": o["items"]}


def _search(q: str | None, params: list) -> str:
    """WHERE fragment matching a guest by name, phone digits or order number."""
    q = (q or "").strip()
    if not q:
        return ""
    parts = ["o.customer_name ILIKE %s"]
    params.append(f"%{q}%")
    digits = "".join(ch for ch in q if ch.isdigit())
    if len(digits) >= 3:
        parts.append("regexp_replace(coalesce(o.customer_phone, ''), '\\D', '', 'g') LIKE %s")
        params.append(f"%{digits}%")
    if digits and len(digits) <= 9 and digits == q.lstrip("#"):
        parts.append("o.order_id = %s")
        params.append(int(digits))
    return " AND (" + " OR ".join(parts) + ")"


def _thread(conn, order_id: int) -> list[dict]:
    rows = conn.execute("SELECT msg_id, sender, body, created_at, read_at FROM order_messages WHERE order_id = %s ORDER BY msg_id",
                        (order_id,)).fetchall()
    return [{"id": r["msg_id"], "sender": r["sender"], "body": r["body"], "created_at": r["created_at"], "read": r["read_at"] is not None} for r in rows]


@admin.get("/summary")
def summary():
    with db.tx() as conn:
        c = conn.execute("SELECT count(*) FILTER (WHERE status = 'open') AS open, count(*) FILTER (WHERE status = 'in_progress') AS in_progress, "
                         "count(*) AS total FROM complaints").fetchone()
        n = conn.execute("SELECT count(DISTINCT order_id) AS n FROM order_messages").fetchone()["n"]
    return {"open": c["open"], "in_progress": c["in_progress"], "complaints": c["total"], "chats": n}


@admin.get("/complaints")
def complaints(status: str | None = None, q: str | None = None, sort: Literal["asc", "desc"] = "desc",
               limit: int = Query(default=50, ge=1, le=200), offset: int = Query(default=0, ge=0)):
    if status and status not in STATUSES:
        raise ApiError(422, "bad_status", "Unknown status")
    params: list = []
    where = "WHERE TRUE" + (" AND c.status = %s" if status else "")
    if status:
        params.append(status)
    where += _search(q, params)
    order = "ASC" if sort == "asc" else "DESC"
    with db.tx() as conn:
        total = conn.execute(f"SELECT count(*) AS n FROM complaints c JOIN orders o USING (order_id) {where}", params).fetchone()["n"]
        rows = conn.execute(
            f"SELECT c.*, o.channel, o.table_no, o.customer_name, o.customer_phone, "
            f"(SELECT count(*) FROM order_messages m WHERE m.order_id = c.order_id) AS chat_messages "
            f"FROM complaints c JOIN orders o USING (order_id) {where} ORDER BY c.created_at {order}, c.complaint_id {order} LIMIT %s OFFSET %s",
            params + [limit, offset]).fetchall()
    return {"total": total, "items": [{**_guest_view(r), "order_id": r["order_id"], "channel": r["channel"], "table_no": r["table_no"],
                                       "customer_name": r["customer_name"], "customer_phone": r["customer_phone"],
                                       "updated_at": r["updated_at"], "chat_messages": r["chat_messages"]} for r in rows]}


@admin.get("/complaints/{complaint_id}")
def complaint_detail(complaint_id: int):
    with db.tx() as conn:
        c = conn.execute("SELECT * FROM complaints WHERE complaint_id = %s", (complaint_id,)).fetchone()
        if c is None:
            raise ApiError(404, "complaint_not_found", "Complaint not found")
        o = osvc.get_order(conn, c["order_id"])
        msgs = _thread(conn, c["order_id"])
    return {**_guest_view(c), "order_id": c["order_id"], "updated_at": c["updated_at"], "order": _order_card(o), "messages": msgs}


@admin.patch("/complaints/{complaint_id}")
def update_complaint(complaint_id: int, body: ComplaintPatch):
    with db.tx() as conn:
        c = conn.execute("SELECT * FROM complaints WHERE complaint_id = %s FOR UPDATE", (complaint_id,)).fetchone()
        if c is None:
            raise ApiError(404, "complaint_not_found", "Complaint not found")
        status = body.status or c["status"]
        note = c["admin_note"] if body.admin_note is None else body.admin_note.strip()
        closed = status in ("resolved", "rejected")
        r = conn.execute("UPDATE complaints SET status = %s, admin_note = %s, updated_at = now(), "
                         "resolved_at = CASE WHEN %s THEN coalesce(resolved_at, now()) ELSE NULL END WHERE complaint_id = %s RETURNING *",
                         (status, note, closed, complaint_id)).fetchone()
    return _guest_view(r) | {"order_id": r["order_id"], "updated_at": r["updated_at"]}


@admin.get("/chats")
def chats(q: str | None = None, sort: Literal["asc", "desc"] = "desc",
          limit: int = Query(default=50, ge=1, le=200), offset: int = Query(default=0, ge=0)):
    """Every order that has a chat, newest (or oldest) activity first; search by guest name, phone or order number."""
    params: list = []
    where = "WHERE TRUE" + _search(q, params)
    order = "ASC" if sort == "asc" else "DESC"
    with db.tx() as conn:
        total = conn.execute(f"SELECT count(DISTINCT m.order_id) AS n FROM order_messages m JOIN orders o USING (order_id) {where}", params).fetchone()["n"]
        rows = conn.execute(
            f"SELECT o.order_id, o.channel, o.status, o.customer_name, o.customer_phone, count(*) AS messages, max(m.created_at) AS last_at, "
            f"(array_agg(m.body ORDER BY m.msg_id DESC))[1] AS last_body, (array_agg(m.sender ORDER BY m.msg_id DESC))[1] AS last_sender "
            f"FROM order_messages m JOIN orders o USING (order_id) {where} GROUP BY o.order_id "
            f"ORDER BY max(m.created_at) {order}, o.order_id {order} LIMIT %s OFFSET %s", params + [limit, offset]).fetchall()
    return {"total": total, "items": [{"order_id": r["order_id"], "channel": r["channel"], "status": r["status"], "customer_name": r["customer_name"],
                                       "customer_phone": r["customer_phone"], "messages": r["messages"], "last_at": r["last_at"],
                                       "last_body": r["last_body"], "last_sender": r["last_sender"]} for r in rows]}


@admin.get("/chats/{order_id}")
def chat_detail(order_id: int):
    with db.tx() as conn:
        o = osvc.get_order(conn, order_id)
        msgs = _thread(conn, order_id)
        cs = conn.execute("SELECT * FROM complaints WHERE order_id = %s ORDER BY complaint_id DESC", (order_id,)).fetchall()
    return {"order": _order_card(o), "messages": msgs, "complaints": [_guest_view(c) for c in cs]}


router.include_router(admin)
