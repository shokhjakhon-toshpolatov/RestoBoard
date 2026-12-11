"""Order creation, lifecycle transitions and read models. Functions take a connection inside a
transaction (db.tx()). Lifecycle:

 place (RESERVE) -> pending -accept-> accepted -start-> preparing (CONSUME) -ready-> ready
         -dispatch-> out_for_delivery (delivery only) -served-> served;  cancel: pending | accepted (RELEASE)
Like a bank card hold: the stock is set aside the moment the order is placed, used up when cooking starts and
given back if the order is cancelled. So when two guests order the last portion at once, the second one is told
"sold out" straight away instead of finding out later.
"""
from __future__ import annotations

import math
import secrets
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from zoneinfo import ZoneInfo

from fastapi import HTTPException

from ..errors import ApiError

from .. import config, state
from ..i18n import localize
from . import promos, stock

TZ = ZoneInfo("Asia/Tashkent")

ORDER_SQL = """
SELECT o.order_id AS id, o.table_no, o.session_id, o.channel, o.status, o.created_at, o.accepted_at, o.ready_at, o.dispatched_at, o.served_at,
       o.note, o.customer_name, o.customer_phone, o.delivery_address, o.pickup_at, o.delivery_fee,
       o.discount, (SELECT code FROM promo_codes p WHERE p.promo_id = o.promo_id) AS promo_code,
       o.paid, o.paid_at, o.payment_method, o.user_id, o.courier_id, o.delivery_code,
       (SELECT u.name FROM users u WHERE u.user_id = o.courier_id) AS courier_name,
       (SELECT u.phone FROM users u WHERE u.user_id = o.courier_id) AS courier_phone,
       COALESCE((SELECT SUM(qty * unit_price) FROM order_items WHERE order_id = o.order_id), 0) - o.discount + o.delivery_fee AS total
FROM orders o
"""


def fetch_orders(conn, where: str = "", params: tuple = (), order_by: str = "o.created_at, o.order_id",
                 limit: int | None = None) -> list[dict]:
    sql = ORDER_SQL + (f" WHERE {where}" if where else "") + f" ORDER BY {order_by}"
    if limit:
        sql += f" LIMIT {int(limit)}"
    rows = conn.execute(sql, params).fetchall()
    if rows:
        items = conn.execute(
            "SELECT oi.order_id, oi.menu_id, m.name, oi.qty, oi.unit_price, m.prep_minutes, c.station "
            "FROM order_items oi JOIN menu_items m USING (menu_id) JOIN categories c USING (category_id) "
            "WHERE oi.order_id = ANY(%s) ORDER BY oi.order_id, oi.line_no",
            ([r["id"] for r in rows],)).fetchall()
        localize(conn, items, "menu_item", id_key="menu_id")
        grouped: dict[int, list] = {}
        for it in items:
            grouped.setdefault(it["order_id"], []).append(
                {"menu_id": it["menu_id"], "name": it["name"], "qty": it["qty"], "unit_price": it["unit_price"],
                 "station": it["station"], "prep_minutes": it["prep_minutes"]})
        for r in rows:
            r["items"] = grouped.get(r["id"], [])
        _add_estimates(conn, rows)
    return rows


MIN_PER_ORDER_AHEAD = 3


def _add_estimates(conn, rows: list[dict]) -> None:
    """estimated_ready_at = (accepted_at or now) + max prep_minutes of its items + orders ahead x 3 min.
    Orders ahead: position in the kitchen queue for accepted orders; for pending ones the whole queue plus
    older pending orders; 0 while preparing. Null once ready/served/cancelled."""
    now = datetime.now(timezone.utc)
    pending_ids = None
    with state.lock:
        queue = list(state.kitchen_queue)
    for r in rows:
        st = r["status"]
        if st not in ("pending", "accepted", "preparing"):
            r["estimated_ready_at"] = None
            continue
        if st == "accepted":
            ahead = queue.index(r["id"]) if r["id"] in queue else len(queue)
        elif st == "pending":
            if pending_ids is None:
                pending_ids = [x["order_id"] for x in conn.execute(
                    "SELECT order_id FROM orders WHERE status = 'pending' ORDER BY created_at, order_id").fetchall()]
            older = pending_ids.index(r["id"]) if r["id"] in pending_ids else 0
            ahead = len(queue) + older
        else:
            ahead = 0
        prep = max((i["prep_minutes"] for i in r["items"]), default=0)
        r["estimated_ready_at"] = (r["accepted_at"] or now) + timedelta(minutes=prep + ahead * MIN_PER_ORDER_AHEAD)


def get_order(conn, order_id: int) -> dict:
    rows = fetch_orders(conn, "o.order_id = %s", (order_id,))
    if not rows:
        raise ApiError(404, "order_not_found", "Order not found")
    return rows[0]


def distance_m(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    """Great-circle distance in metres (haversine)."""
    r = 6_371_000.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp, dl = p2 - p1, math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(math.sqrt(a))


def check_location(st: dict, loc: dict | None) -> None:
    """Guests must be at the restaurant to order from a table QR code (off until the location is set)."""
    if st is None or st.get("latitude") is None or st.get("longitude") is None:
        return
    if not loc:
        raise ApiError(403, "location_required", "Share your location to order from the table")
    acc = float(loc.get("accuracy") or 0)
    if acc > 1000:
        raise ApiError(422, "location_inaccurate", "Your location is not precise enough", accuracy=round(acc))
    d = distance_m(st["latitude"], st["longitude"], float(loc["lat"]), float(loc["lon"]))
    radius = st["dine_in_radius_m"]
    if d - min(acc, 150) > radius:   # give the phone's stated accuracy (up to 150 m) the benefit of the doubt
        raise ApiError(403, "too_far_from_restaurant", "You need to be at the restaurant to order from a table",
                       distance=round(d), radius=radius)


MAX_OPEN_PER_PHONE = 3


def phone_digits(phone: str | None) -> str:
    return "".join(ch for ch in (phone or "") if ch.isdigit())


def create_order(conn, data: dict, user_id: int | None) -> dict:
    channel = data["channel"]
    st = conn.execute("SELECT * FROM cafe_settings WHERE id = 1").fetchone()
    if channel != "dine_in" and not (st and st["online_ordering_enabled"]):
        raise ApiError(403, "online_disabled", "Online ordering is currently disabled")
    table_no = None
    paid_with = data.get("payment")
    if channel == "dine_in":
        table_no = data.get("table_no")
        code = (data.get("table_token") or "").strip()
        if code:
            t = conn.execute("SELECT table_no FROM dining_tables WHERE qr_token = %s", (code,)).fetchone()
            if t is None:
                raise ApiError(403, "unknown_table_code", "Unknown table code")
            if table_no is not None and table_no != t["table_no"]:
                raise ApiError(403, "table_code_mismatch", "This QR code belongs to another table")
            table_no = t["table_no"]
        if table_no is None:
            raise ApiError(422, "table_required", "table_no is required for dine-in orders")
        if conn.execute("SELECT 1 FROM dining_tables WHERE table_no = %s", (table_no,)).fetchone() is None:
            raise ApiError(404, "table_not_found", f"Table {table_no} does not exist", table=table_no)
        if not data.get("_staff"):
            # guests: the table's QR code, being at the restaurant, and paying up front
            if not code:
                raise ApiError(403, "table_code_required", "Scan the QR code on your table to order")
            check_location(st, data.get("location"))
    else:
        if not (data.get("customer_name") or "").strip() or not (data.get("customer_phone") or "").strip():
            raise ApiError(422, "customer_details_required", "customer_name and customer_phone are required for online orders")
        if channel == "delivery" and not (data.get("delivery_address") or "").strip():
            raise ApiError(422, "delivery_address_required", "delivery_address is required for delivery")
        if not data.get("_staff"):
            # nobody verifies phone numbers (no SMS provider), so cap how many unfinished orders one number can have open
            open_n = conn.execute("SELECT count(*) AS n FROM orders WHERE channel <> 'dine_in' AND status NOT IN ('served', 'cancelled') "
                                  "AND regexp_replace(coalesce(customer_phone, ''), '\\D', '', 'g') = %s",
                                  (phone_digits(data.get("customer_phone")),)).fetchone()["n"]
            if open_n >= MAX_OPEN_PER_PHONE:
                raise ApiError(429, "too_many_open_orders", "This phone number already has several orders in progress",
                               max=MAX_OPEN_PER_PHONE)
    pickup_at = data.get("pickup_at")
    if pickup_at is not None and channel != "dine_in":
        if pickup_at.tzinfo is None:
            pickup_at = pickup_at.replace(tzinfo=TZ)
        now = datetime.now(timezone.utc)
        if pickup_at < now - timedelta(minutes=5) or pickup_at > now + timedelta(days=7):
            raise ApiError(422, "pickup_time_invalid", "pickup_at must be within the next 7 days")
    else:
        pickup_at = None

    qty_by_menu: dict[int, int] = {}
    for it in data["items"]:
        qty_by_menu[it["menu_id"]] = qty_by_menu.get(it["menu_id"], 0) + it["qty"]
    menu_ids = list(qty_by_menu)
    dishes = conn.execute(
        "SELECT m.menu_id, m.name, m.price, m.active, ap.portions FROM menu_items m "
        "JOIN available_portions ap USING (menu_id) WHERE m.menu_id = ANY(%s)", (menu_ids,)).fetchall()
    found = {d["menu_id"]: d for d in dishes}
    for mid, q in qty_by_menu.items():
        d = found.get(mid)
        if d is None or not d["active"]:
            raise ApiError(422, "dish_not_on_menu", f"Dish #{mid} is not on the menu", menu_id=mid)
        if d["portions"] < q:
            if d["portions"] <= 0:
                raise ApiError(409, "sold_out", f"{d['name']} is sold out", dish=d["name"], menu_id=mid)
            raise ApiError(409, "insufficient_portions", f"Only {d['portions']} x {d['name']} left", dish=d["name"],
                           menu_id=mid, left=d["portions"])
    items_total = sum((found[m]["price"] * q for m, q in qty_by_menu.items()), Decimal(0))
    # prepaid tables need the online payment step; while it is switched off (no provider) tables pay the waiter as usual
    if channel == "dine_in" and not data.get("_staff") and st["dine_in_prepay"] and config.DEMO_PAYMENTS and not paid_with:
        raise ApiError(402, "payment_required", "Table orders are paid when you place them")
    fee = Decimal(0)
    if channel == "delivery":
        fee = st["delivery_fee"]
        if items_total < st["min_delivery_order"]:
            raise ApiError(422, "min_order_not_met", f"Minimum delivery order is {st['min_delivery_order']:.0f} so'm",
                           min=int(st["min_delivery_order"]))
    session_id = None
    if channel == "dine_in":
        from . import sessions
        sess = sessions.open_session(conn, table_no)
        sessions.reopen_for_new_order(conn, sess)
        session_id = sess["id"]

    promo_id, discount = None, Decimal(0)
    if (data.get("promo_code") or "").strip():
        who = {"user_id": user_id, "phone": phone_digits(data.get("customer_phone")) if channel != "dine_in" else None,
               "session_id": session_id}
        promo, discount = promos.evaluate(conn, data["promo_code"], channel, items_total, lock=True, customer=who)
        promo_id = promo["promo_id"]

    token = secrets.token_urlsafe(24)
    code = f"{secrets.randbelow(10_000):04d}" if channel == "delivery" else None
    row = conn.execute(
        "INSERT INTO orders (user_id, session_id, guest_token, delivery_code, channel, table_no, note, customer_name, customer_phone, "
        "delivery_address, pickup_at, delivery_fee, promo_id, discount) VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s) "
        "RETURNING order_id",
        (user_id, session_id, token, code, channel, table_no, (data.get("note") or "").strip(),
         (data.get("customer_name") or "").strip() or None, (data.get("customer_phone") or "").strip() or None,
         (data.get("delivery_address") or "").strip() or None if channel == "delivery" else None,
         pickup_at, fee, promo_id, discount)).fetchone()
    oid = row["order_id"]
    if paid_with:
        conn.execute("UPDATE orders SET paid = TRUE, paid_at = now(), payment_method = %s WHERE order_id = %s", (paid_with, oid))
    with conn.cursor() as cur:
        cur.executemany("INSERT INTO order_items (order_id, line_no, menu_id, qty, unit_price) VALUES (%s,%s,%s,%s,%s)",
                        [(oid, n, m, q, found[m]["price"]) for n, (m, q) in enumerate(qty_by_menu.items(), 1)])
    try:
        stock.reserve_order(conn, oid)      # the hard check, under row locks: the soft check above can race
    except stock.StockError as e:
        raise _sold_out(conn, qty_by_menu, found, e) from None
    est = fetch_orders(conn, "o.order_id = %s", (oid,))[0]["estimated_ready_at"]
    return {"order_id": oid, "guest_token": token, "delivery_code": code, "status": "pending", "channel": channel,
            "delivery_fee": fee, "discount": discount, "total": items_total - discount + fee, "estimated_ready_at": est}


def _sold_out(conn, qty_by_menu: dict[int, int], found: dict, e: "stock.StockError") -> ApiError:
    """Turn "not enough chicken" into the guest's words: which dish is sold out / how many are left. The ingredient
    rows are locked by now, so this read sees what the order that beat us committed."""
    left = {r["menu_id"]: r["portions"] for r in conn.execute(
        "SELECT menu_id, portions FROM available_portions WHERE menu_id = ANY(%s)", (list(qty_by_menu),)).fetchall()}
    for mid, q in qty_by_menu.items():
        if left.get(mid, 0) < q:
            name = found[mid]["name"]
            if left.get(mid, 0) <= 0:
                return ApiError(409, "sold_out", f"{name} is sold out", dish=name, menu_id=mid)
            return ApiError(409, "insufficient_portions", f"Only {left[mid]} x {name} left", dish=name, menu_id=mid,
                            left=left[mid])
    return ApiError(409, e.code, str(e), **e.params)    # several dishes share the ingredient: name the ingredient


def _lock(conn, order_id: int) -> dict:
    row = conn.execute("SELECT order_id, status, channel FROM orders WHERE order_id = %s FOR UPDATE",
                       (order_id,)).fetchone()
    if row is None:
        raise ApiError(404, "order_not_found", "Order not found")
    return row


def _need(row: dict, allowed: tuple[str, ...], verb: str) -> None:
    if row["status"] not in allowed:
        raise ApiError(409, "invalid_transition", f"Cannot {verb} an order that is {row['status']}", verb=verb,
                       status=row["status"])


def accept(conn, order_id: int) -> None:
    row = _lock(conn, order_id)
    _need(row, ("pending",), "accept")
    try:
        if not stock.has_reservation(conn, order_id):     # orders placed before stock was reserved at placement
            stock.reserve_order(conn, order_id)
    except stock.StockError as e:
        raise ApiError(409, e.code, str(e), **e.params) from None
    conn.execute("UPDATE orders SET status = 'accepted', accepted_at = now() WHERE order_id = %s", (order_id,))


def start(conn, order_id: int) -> None:
    row = _lock(conn, order_id)
    _need(row, ("accepted",), "start")
    # snapshot the plate cost before consuming (consumption shifts the weighted-average ingredient cost)
    conn.execute("UPDATE order_items oi SET unit_cost = dc.cost FROM dish_cost dc "
                 "WHERE dc.menu_id = oi.menu_id AND oi.order_id = %s", (order_id,))
    stock.consume_order(conn, order_id)
    conn.execute("UPDATE orders SET status = 'preparing' WHERE order_id = %s", (order_id,))


def ready(conn, order_id: int) -> None:
    row = _lock(conn, order_id)
    _need(row, ("preparing",), "mark ready")
    conn.execute("UPDATE orders SET status = 'ready', ready_at = now() WHERE order_id = %s", (order_id,))


def dispatch(conn, order_id: int) -> None:
    row = _lock(conn, order_id)
    _need(row, ("ready",), "dispatch")
    if row["channel"] != "delivery":
        raise ApiError(409, "dispatch_delivery_only", "Only delivery orders can be dispatched")
    conn.execute("UPDATE orders SET status = 'out_for_delivery', dispatched_at = now() WHERE order_id = %s", (order_id,))


def served(conn, order_id: int) -> None:
    row = _lock(conn, order_id)
    _need(row, ("ready", "out_for_delivery"), "complete")
    conn.execute("UPDATE orders SET status = 'served', served_at = now() WHERE order_id = %s", (order_id,))


def cancel(conn, order_id: int, customer: bool = False) -> bool:
    """Cancel and give the order's reserved stock back. Returns True if any stock was released."""
    row = _lock(conn, order_id)
    _need(row, ("pending",) if customer else ("pending", "accepted"), "cancel")
    released = stock.release_order(conn, order_id)
    conn.execute("UPDATE orders SET status = 'cancelled' WHERE order_id = %s", (order_id,))
    return released


def pay(conn, order_id: int, method: str) -> None:
    row = conn.execute("SELECT status, paid FROM orders WHERE order_id = %s FOR UPDATE", (order_id,)).fetchone()
    if row is None:
        raise ApiError(404, "order_not_found", "Order not found")
    if row["status"] == "cancelled":
        raise ApiError(409, "order_cancelled", "Order is cancelled")
    if row["paid"]:
        raise ApiError(409, "order_already_paid", "Order is already paid")
    conn.execute("UPDATE orders SET paid = TRUE, paid_at = now(), payment_method = %s WHERE order_id = %s",
                 (method, order_id))
