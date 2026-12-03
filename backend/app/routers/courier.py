"""Courier app API. A courier sees ready delivery orders nobody has taken yet (only the neighbourhood and total), claims one, and from
then on sees the guest's name, phone and full address until it is delivered. Couriers can touch nothing else in the system."""
from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field

from .. import auth, db, state
from ..errors import ApiError
from ..services import orders as osvc

router = APIRouter(prefix="/courier", dependencies=[Depends(auth.require_courier)])
MAX_ACTIVE = 5                                           # deliveries one courier can hold at once


class PhoneIn(BaseModel):
    phone: str = Field(pattern=r"^\+?[0-9][0-9 ()-]{6,19}$", max_length=30)


def _split_address(addr: str | None) -> tuple[str, str | None]:
    """The stored address is the guest's text plus (when the pin was placed) a trailing maps link."""
    lines = [x for x in (addr or "").split("\n") if x.strip()]
    link = lines.pop() if lines and lines[-1].startswith("http") else None
    return "\n".join(lines), link


def _items(o: dict) -> list[dict]:
    return [{"name": i["name"], "qty": i["qty"]} for i in o["items"]]


def _card(o: dict, mine: bool, unread: int = 0) -> dict:
    text, link = _split_address(o["delivery_address"])
    c = {"id": o["id"], "status": o["status"], "created_at": o["created_at"], "ready_at": o["ready_at"], "served_at": o["served_at"],
         "total": o["total"], "paid": o["paid"], "delivery_fee": o["delivery_fee"], "items": _items(o)}
    if mine:
        c.update({"customer_name": o["customer_name"], "customer_phone": o["customer_phone"], "address": text, "map_link": link,
                  "note": o["note"], "unread": unread})
    else:
        c["area"] = ", ".join(x.strip() for x in text.split("\n")[0].split(",")[:2] if x.strip())      # enough to decide, not enough to find the guest
    return c


@router.get("/orders")
def my_board(user: dict = Depends(auth.require_courier)):
    uid = user["user_id"]
    with db.tx() as conn:
        free = osvc.fetch_orders(conn, "o.channel = 'delivery' AND o.status = 'ready' AND o.courier_id IS NULL", order_by="o.ready_at, o.order_id")
        mine = osvc.fetch_orders(conn, "o.courier_id = %s AND o.status IN ('ready', 'out_for_delivery')", (uid,), order_by="o.ready_at, o.order_id")
        done = osvc.fetch_orders(conn, "o.courier_id = %s AND o.status = 'served'", (uid,), order_by="o.served_at DESC", limit=30)
        unread = {r["order_id"]: r["n"] for r in conn.execute(
            "SELECT m.order_id, count(*) AS n FROM order_messages m JOIN orders o USING (order_id) WHERE o.courier_id = %s "
            "AND m.sender = 'customer' AND m.read_at IS NULL AND o.status IN ('ready', 'out_for_delivery') GROUP BY m.order_id", (uid,)).fetchall()}
        stats = conn.execute("SELECT count(*) FILTER (WHERE served_at >= date_trunc('day', now())) AS today, count(*) AS total "
                             "FROM orders WHERE courier_id = %s AND status = 'served'", (uid,)).fetchone()
    return {"me": {"name": user["name"], "phone": user["phone"]}, "stats": {"today": stats["today"], "total": stats["total"]},
            "available": [_card(o, False) for o in free],
            "mine": [_card(o, True, unread.get(o["id"], 0)) for o in mine],
            "history": [_card(o, True) for o in done]}


def _mine(conn, order_id: int, user: dict) -> dict:
    o = osvc.get_order(conn, order_id)
    if o["channel"] != "delivery" or o.get("courier_id") != user["user_id"]:
        raise ApiError(403, "not_your_order", "This delivery is not assigned to you")
    return o


@router.post("/orders/{order_id}/claim")
def claim(order_id: int, user: dict = Depends(auth.require_courier)):
    with db.tx() as conn:
        osvc.get_order(conn, order_id)                                   # 404 if unknown
        n = conn.execute("SELECT count(*) AS n FROM orders WHERE courier_id = %s AND status IN ('ready', 'out_for_delivery')",
                         (user["user_id"],)).fetchone()["n"]
        if n >= MAX_ACTIVE:
            raise ApiError(409, "courier_busy", "You already have the maximum number of active deliveries", max=MAX_ACTIVE)
        got = conn.execute("UPDATE orders SET courier_id = %s WHERE order_id = %s AND channel = 'delivery' AND status = 'ready' "
                           "AND courier_id IS NULL RETURNING order_id", (user["user_id"], order_id)).fetchone()
        if got is None:                                                  # taken by someone else a moment ago, or not ready any more
            raise ApiError(409, "order_not_available", "This delivery is no longer available")
    state.bump()
    return {"ok": True}


@router.post("/orders/{order_id}/release")
def release(order_id: int, user: dict = Depends(auth.require_courier)):
    """Give a delivery back (only before it is picked up)."""
    with db.tx() as conn:
        o = _mine(conn, order_id, user)
        if o["status"] != "ready":
            raise ApiError(409, "already_picked_up", "You can only give back an order you have not picked up yet")
        conn.execute("UPDATE orders SET courier_id = NULL WHERE order_id = %s", (order_id,))
    state.bump()
    return {"ok": True}


@router.post("/orders/{order_id}/pickup")
def pickup(order_id: int, user: dict = Depends(auth.require_courier)):
    with db.tx() as conn:
        _mine(conn, order_id, user)
        osvc.dispatch(conn, order_id)                                    # ready -> out_for_delivery
    state.bump()
    return {"ok": True}


@router.post("/orders/{order_id}/deliver")
def deliver(order_id: int, user: dict = Depends(auth.require_courier)):
    """Handed over. An unpaid order was paid in cash to the courier, so it is recorded as paid."""
    with db.tx() as conn:
        o = _mine(conn, order_id, user)
        if o["status"] != "out_for_delivery":
            raise ApiError(409, "not_picked_up", "Pick the order up first")
        osvc.served(conn, order_id)
        if not o["paid"]:
            osvc.pay(conn, order_id, "cash")
    state.bump()
    return {"ok": True}


@router.put("/me")
def update_me(body: PhoneIn, user: dict = Depends(auth.require_courier)):
    with db.tx() as conn:
        conn.execute("UPDATE users SET phone = %s WHERE user_id = %s", (body.phone.strip(), user["user_id"]))
    return {"phone": body.phone.strip()}
