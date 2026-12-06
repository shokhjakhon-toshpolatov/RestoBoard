"""Courier app API. A courier sees ready delivery orders nobody has taken yet (only the neighbourhood and total), claims one, and from
then on sees the guest's name, phone and full address until it is delivered. Couriers can touch nothing else in the system."""
import re
import secrets

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel, Field

from .. import auth, db, ratelimit, state
from ..errors import ApiError
from ..services import orders as osvc

router = APIRouter(prefix="/courier", dependencies=[Depends(auth.require_courier)])
MAX_ACTIVE = 5                                           # deliveries one courier can hold at once


class DeliverIn(BaseModel):
    code: str = Field(default="", max_length=4)       # the 4 digits the guest sees on their order page


class PhoneIn(BaseModel):
    phone: str = Field(pattern=r"^\+?[0-9][0-9 ()-]{6,19}$", max_length=30)


def _split_address(addr: str | None) -> tuple[str, str | None]:
    """The stored address is the guest's text plus (when the pin was placed) a trailing maps link."""
    lines = [x for x in (addr or "").split("\n") if x.strip()]
    link = lines.pop() if lines and lines[-1].startswith("http") else None
    return "\n".join(lines), link


def _dest(link: str | None) -> dict | None:
    """The guest's map pin, from the stored Yandex link (`pt=<lon>,<lat>`). Older or typed-in addresses have none."""
    m = re.search(r"[?&]pt=(-?[0-9.]+),(-?[0-9.]+)", link or "")
    return {"lat": float(m.group(2)), "lon": float(m.group(1))} if m else None


def _items(o: dict) -> list[dict]:
    return [{"name": i["name"], "qty": i["qty"]} for i in o["items"]]


def _card(o: dict, mine: bool, unread: int = 0) -> dict:
    text, link = _split_address(o["delivery_address"])
    c = {"id": o["id"], "status": o["status"], "created_at": o["created_at"], "ready_at": o["ready_at"], "served_at": o["served_at"],
         "total": o["total"], "paid": o["paid"], "delivery_fee": o["delivery_fee"], "items": _items(o)}
    if mine:
        c.update({"customer_name": o["customer_name"], "customer_phone": o["customer_phone"], "address": text, "map_link": link,
                  "note": o["note"], "unread": unread, "dest": _dest(link)})
    else:
        c["area"] = ", ".join(x.strip() for x in text.split("\n")[0].split(",")[:2] if x.strip())      # enough to decide, not enough to find the guest
        d = _dest(link)                                  # ~1 km precision: shows how far the trip is without pinpointing the guest
        c["approx"] = {"lat": round(d["lat"], 2), "lon": round(d["lon"], 2)} if d else None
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
        stats = conn.execute("SELECT count(*) FILTER (WHERE served_at >= date_trunc('day', now())) AS today, count(*) AS total, "
                             "COALESCE(sum(delivery_fee) FILTER (WHERE served_at >= date_trunc('day', now())), 0) AS earned_today "
                             "FROM orders WHERE courier_id = %s AND status = 'served'", (uid,)).fetchone()
        cafe = conn.execute("SELECT name, address, phone, latitude, longitude FROM cafe_settings WHERE id = 1").fetchone()
    return {"me": {"name": user["name"], "phone": user["phone"]},
            "stats": {"today": stats["today"], "total": stats["total"], "earned_today": stats["earned_today"]},
            "cafe": {"name": cafe["name"], "address": cafe["address"], "phone": cafe["phone"], "lat": cafe["latitude"], "lon": cafe["longitude"]} if cafe else None,
            "available": [_card(o, False) for o in free],
            "mine": [_card(o, True, unread.get(o["id"], 0)) for o in mine],
            "history": [_card(o, True) for o in done]}


@router.get("/earnings")
def earnings(days: int = Query(14, ge=7, le=60), user: dict = Depends(auth.require_courier)):
    """What the courier earned: the delivery fee of every order they delivered. Totals per period, a day-by-day series,
    and the cash taken from guests that still belongs to the restaurant."""
    uid = user["user_id"]
    with db.tx() as conn:
        periods = conn.execute(
            "WITH d AS (SELECT o.served_at, o.delivery_fee, o.payment_method, o.delivery_fee - o.discount + "
            "  COALESCE((SELECT sum(qty * unit_price) FROM order_items i WHERE i.order_id = o.order_id), 0) AS total "
            "  FROM orders o WHERE o.courier_id = %s AND o.status = 'served') "
            "SELECT p.name, count(d.served_at) AS deliveries, COALESCE(sum(d.delivery_fee), 0) AS earned, "
            "COALESCE(sum(d.total) FILTER (WHERE d.payment_method = 'cash'), 0) AS cash "
            "FROM (VALUES ('today', date_trunc('day', now())), ('week', date_trunc('week', now())), "
            "             ('month', date_trunc('month', now())), ('all', '-infinity'::timestamptz)) AS p(name, since) "
            "LEFT JOIN d ON d.served_at >= p.since GROUP BY p.name", (uid,)).fetchall()
        daily = conn.execute(
            "SELECT g.day::date AS day, count(o.order_id) AS deliveries, COALESCE(sum(o.delivery_fee), 0) AS earned "
            "FROM generate_series(date_trunc('day', now()) - make_interval(days => %s - 1), date_trunc('day', now()), '1 day') AS g(day) "
            "LEFT JOIN orders o ON o.courier_id = %s AND o.status = 'served' AND o.served_at >= g.day AND o.served_at < g.day + interval '1 day' "
            "GROUP BY g.day ORDER BY g.day", (days, uid)).fetchall()
    return {"periods": {r["name"]: {"deliveries": r["deliveries"], "earned": r["earned"], "cash": r["cash"]} for r in periods},
            "daily": [{"day": r["day"].isoformat(), "deliveries": r["deliveries"], "earned": r["earned"]} for r in daily]}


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
def deliver(order_id: int, body: DeliverIn | None = None, user: dict = Depends(auth.require_courier)):
    """Handed over: the guest's delivery code proves the courier was at the door. An unpaid order was paid in cash to the
    courier, so it is recorded as paid."""
    with db.tx() as conn:
        o = _mine(conn, order_id, user)
        if o["status"] != "out_for_delivery":
            raise ApiError(409, "not_picked_up", "Pick the order up first")
        if o.get("delivery_code"):                                        # orders from before the codes existed have none
            key = f"deliver-code:{order_id}"
            ratelimit.hit(key, 5, 600, record=False)                      # 5 wrong guesses, then wait (10 000 codes)
            if not secrets.compare_digest((body.code if body else "").strip().encode(), o["delivery_code"].encode()):
                ratelimit.hit(key, 6, 600)
                raise ApiError(422, "wrong_delivery_code", "Wrong delivery code. Ask the guest for the 4 digits on their order page.")
            ratelimit.clear(key)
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
