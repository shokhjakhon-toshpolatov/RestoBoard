"""Order chat: guest <-> restaurant staff (shown as "Courier" on delivery orders). Only those two sides can read or write a thread,
it exists for pickup/delivery orders while they are active. When the order ends the chat closes: guests and staff no longer see it,
but the messages stay in the database as an archive for the owner (routers/interactions.py)."""
from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field

from .. import auth, db, ratelimit
from ..errors import ApiError
from ..services import orders as osvc
from .orders import order_token, token_matches

router = APIRouter()
MAX_MESSAGES = 300
STAFF = ("kitchen", "manager", "courier")


class MessageIn(BaseModel):
    body: str = Field(min_length=1, max_length=1000)


def _side(conn, order: dict, token: str | None, user: dict | None) -> str:
    """'staff' or 'customer'; anyone else is rejected. Delivery chat: the guest, the courier who took the order, and the manager.
    Pickup chat: the guest, the kitchen and the manager. (A chef never sees a delivery conversation, a courier never sees someone else's.)"""
    if token_matches(conn, order["id"], token):
        return "customer"          # the guest's order token wins: someone viewing their own order page is the guest, even if the browser also holds a staff login
    role = user["role"] if user else None
    if role == "manager":
        return "staff"
    if role == "kitchen" and order["channel"] == "pickup":
        return "staff"
    if role == "courier" and order["channel"] == "delivery" and order.get("courier_id") == user["user_id"]:
        return "staff"
    if user and order["user_id"] == user["user_id"]:
        return "customer"
    raise ApiError(403, "invalid_order_token", "Invalid order token")


def _load(conn, order_id: int, token: str | None, user: dict | None) -> tuple[dict, str]:
    o = osvc.get_order(conn, order_id)
    side = _side(conn, o, token, user)
    if o["channel"] == "dine_in":
        raise ApiError(404, "chat_unavailable", "Chat is only available for pickup and delivery orders")
    return o, side


def _is_open(o: dict) -> bool:
    return o["status"] not in ("served", "cancelled")


@router.get("/orders/{order_id}/messages")
def list_messages(order_id: int, token: str | None = Depends(order_token), user: dict | None = Depends(auth.current_user_optional)):
    with db.tx() as conn:
        o, side = _load(conn, order_id, token, user)
        other = "customer" if side == "staff" else "staff"
        conn.execute("UPDATE order_messages SET read_at = now() WHERE order_id = %s AND sender = %s AND read_at IS NULL",
                     (order_id, other))
        rows = conn.execute("SELECT msg_id, sender, body, created_at, read_at FROM order_messages WHERE order_id = %s ORDER BY msg_id",
                            (order_id,)).fetchall() if _is_open(o) else []      # finished order: the thread is hidden (kept only for the owner)
    return {"open": _is_open(o), "side": side, "channel": o["channel"],
            "messages": [{"id": r["msg_id"], "sender": r["sender"], "body": r["body"], "created_at": r["created_at"],
                          "read": r["read_at"] is not None} for r in rows]}


@router.get("/orders/{order_id}/messages/unread")
def unread(order_id: int, token: str | None = Depends(order_token), user: dict | None = Depends(auth.current_user_optional)):
    with db.tx() as conn:
        _, side = _load(conn, order_id, token, user)
        other = "customer" if side == "staff" else "staff"
        n = conn.execute("SELECT count(*) AS n FROM order_messages WHERE order_id = %s AND sender = %s AND read_at IS NULL",
                         (order_id, other)).fetchone()["n"]
    return {"unread": n}


@router.post("/orders/{order_id}/messages", status_code=201, dependencies=[Depends(ratelimit.limit("chat", 20, 60))])
def send(order_id: int, body: MessageIn, token: str | None = Depends(order_token), user: dict | None = Depends(auth.current_user_optional)):
    text = body.body.strip()
    if not text:
        raise ApiError(422, "empty_message", "Message is empty")
    with db.tx() as conn:
        o, side = _load(conn, order_id, token, user)
        if not _is_open(o):
            raise ApiError(409, "chat_closed", "This chat is closed because the order is finished")
        n = conn.execute("SELECT count(*) AS n FROM order_messages WHERE order_id = %s", (order_id,)).fetchone()["n"]
        if n >= MAX_MESSAGES:
            raise ApiError(429, "chat_limit", "Too many messages in this chat")
        r = conn.execute("INSERT INTO order_messages (order_id, sender, body) VALUES (%s, %s, %s) RETURNING msg_id, created_at",
                         (order_id, side, text)).fetchone()
    return {"id": r["msg_id"], "sender": side, "body": text, "created_at": r["created_at"], "read": False}


@router.get("/chats/unread")
def staff_unread(user: dict = Depends(auth.require_roles(*STAFF))):
    """Unread guest messages per active order the caller may answer: {order_id: count}. Badges on the kitchen board / courier app."""
    scope = {"manager": "TRUE", "kitchen": "o.channel = 'pickup'", "courier": "o.channel = 'delivery' AND o.courier_id = %s"}[user["role"]]
    with db.tx() as conn:
        rows = conn.execute("SELECT m.order_id, count(*) AS n FROM order_messages m JOIN orders o USING (order_id) "
                            "WHERE m.sender = 'customer' AND m.read_at IS NULL AND o.status NOT IN ('served', 'cancelled') AND " + scope +
                            " GROUP BY m.order_id", (user["user_id"],) if user["role"] == "courier" else ()).fetchall()
    return {str(r["order_id"]): r["n"] for r in rows}
