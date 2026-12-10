"""Manager reports and the admin order list / payment. Sales count served AND paid orders only."""
from datetime import date, date as date_t, timedelta
from typing import Literal

from datetime import datetime
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel

from ..errors import ApiError
from .. import auth, db, state
from ..i18n import localize
from ..services import costing
from ..services import orders as osvc
from ..services import sessions as ssvc
from .orders import public_view

def today() -> date:
    return datetime.now(ZoneInfo("Asia/Tashkent")).date()


router = APIRouter(dependencies=[Depends(auth.require_manager)])


@router.get("/admin/orders")
def admin_orders(channel: Literal["dine_in", "pickup", "delivery"] | None = None, status: str | None = None,
                 date_from: date_t | None = None, date_to: date_t | None = None, limit: int = 100):
    where, params = [], []
    if channel:
        where.append("o.channel = %s"); params.append(channel)
    if status:
        where.append("o.status = %s"); params.append(status)
    if date_from:
        where.append("(o.created_at AT TIME ZONE 'Asia/Tashkent')::date >= %s"); params.append(date_from)
    if date_to:
        where.append("(o.created_at AT TIME ZONE 'Asia/Tashkent')::date <= %s"); params.append(date_to)
    with db.tx() as conn:
        rows = osvc.fetch_orders(conn, " AND ".join(where), tuple(params), order_by="o.created_at DESC, o.order_id DESC",
                                 limit=max(1, min(limit, 500)))
        ssvc.attach_flags(rows, ssvc.flags_by_table(conn))
    return [{**public_view(o), "paid_at": o["paid_at"], "session_id": o["session_id"], "bill_requested": o["bill_requested"],
             "waiter_called": o["waiter_called"]} for o in rows]


class PayIn(BaseModel):
    method: Literal["cash", "card", "online_mock"]


@router.post("/admin/orders/{order_id}/pay")
def pay(order_id: int, body: PayIn):
    with db.tx() as conn:
        osvc.pay(conn, order_id, body.method)
        o = osvc.get_order(conn, order_id)
    state.bump()
    return o


@router.get("/reports/summary")
def summary(date: date_t | None = Query(default=None), until_now: bool = Query(default=False)):
    """until_now: only count orders served up to the current local time of day (fair comparison for partial days)."""
    day = date or today()
    with db.tx() as conn:
        if until_now:
            tot = conn.execute(
                "SELECT COUNT(*)::int AS orders, COALESCE(SUM(t.s - o.discount + o.delivery_fee), 0) AS revenue, "
                "COALESCE(ROUND(AVG(t.s - o.discount + o.delivery_fee), 2), 0) AS avg_ticket "
                "FROM orders o JOIN (SELECT order_id, SUM(qty*unit_price) AS s FROM order_items GROUP BY order_id) t USING (order_id) "
                "WHERE o.status='served' AND o.paid AND (o.served_at AT TIME ZONE 'Asia/Tashkent')::date = %s "
                "AND (o.served_at AT TIME ZONE 'Asia/Tashkent')::time <= (now() AT TIME ZONE 'Asia/Tashkent')::time", (day,)).fetchone()
        else:
            tot = conn.execute(
                "SELECT COALESCE(orders, 0) AS orders, COALESCE(revenue, 0) AS revenue, COALESCE(avg_ticket, 0) AS avg_ticket "
                "FROM (SELECT %s::date AS d) x LEFT JOIN daily_sales ds ON ds.day = x.d", (day,)).fetchone()
        top = conn.execute(
            "SELECT m.menu_id AS id, m.name, SUM(oi.qty)::int AS qty, SUM(oi.qty * oi.unit_price) AS revenue "
            "FROM orders o JOIN order_items oi USING (order_id) JOIN menu_items m USING (menu_id) "
            "WHERE o.status='served' AND o.paid AND (o.served_at AT TIME ZONE 'Asia/Tashkent')::date = %s "
            "GROUP BY m.menu_id, m.name ORDER BY qty DESC, revenue DESC, m.name LIMIT 10", (day,)).fetchall()
        chan = conn.execute(
            "SELECT o.channel, COUNT(*) AS orders, SUM(t.s - o.discount + o.delivery_fee) AS revenue FROM orders o "
            "JOIN (SELECT order_id, SUM(qty*unit_price) AS s FROM order_items GROUP BY order_id) t USING (order_id) "
            "WHERE o.status='served' AND o.paid AND (o.served_at AT TIME ZONE 'Asia/Tashkent')::date = %s "
            "GROUP BY o.channel ORDER BY o.channel", (day,)).fetchall()
        prof = costing.day_profit(conn, day, until_now)
        localize(conn, top, "menu_item")
    return {"date": day, **tot, **prof, "top_dishes": top, "by_channel": chan}


@router.get("/reports/top_dishes")
def top_dishes(days: int = Query(default=7, ge=1, le=90), limit: int = Query(default=5, ge=1, le=20)):
    """Best sellers over the last `days` days including today (served and paid orders, Tashkent dates)."""
    start = today() - timedelta(days=days - 1)
    with db.tx() as conn:
        rows = conn.execute(
            "SELECT m.menu_id AS id, m.name, m.price, m.image_url, SUM(oi.qty)::int AS qty, SUM(oi.qty * oi.unit_price) AS revenue "
            "FROM orders o JOIN order_items oi USING (order_id) JOIN menu_items m USING (menu_id) "
            "WHERE o.status='served' AND o.paid AND (o.served_at AT TIME ZONE 'Asia/Tashkent')::date >= %s "
            "GROUP BY m.menu_id ORDER BY qty DESC, revenue DESC, m.name LIMIT %s", (start, limit)).fetchall()
        localize(conn, rows, "menu_item")
    return {"days": days, "items": rows}


@router.get("/reports/daily_sales")
def daily_sales(from_: date | None = Query(default=None, alias="from"), to: date | None = None):
    """One row per day in [from, to] (default: last 30 days), zero-filled."""
    end = to or today()
    start = from_ or end - timedelta(days=29)
    if start > end or (end - start).days > 800:
        raise ApiError(422, "invalid_date_range", "Invalid date range")
    with db.tx() as conn:
        rows = conn.execute("SELECT day, orders, revenue, avg_ticket FROM daily_sales WHERE day BETWEEN %s AND %s",
                            (start, end)).fetchall()
    have = {r["day"]: r for r in rows}
    out, d = [], start
    while d <= end:
        r = have.get(d)
        out.append({"day": d, "orders": r["orders"] if r else 0, "revenue": r["revenue"] if r else 0,
                    "avg_ticket": r["avg_ticket"] if r else 0})
        d += timedelta(days=1)
    return out


@router.get("/reports/hourly_sales")
def hourly_sales(date: date_t | None = Query(default=None), avg_days: int = Query(default=28, ge=1, le=365)):
    """Sales per local hour (0-23) on `date`, plus the average per hour over the `avg_days` days before it.
    The average divides by the days that had any sales, so closed days and days before opening don't drag it down."""
    day = date or today()
    start = day - timedelta(days=avg_days)
    with db.tx() as conn:
        rows = conn.execute(
            "SELECT (o.served_at AT TIME ZONE 'Asia/Tashkent')::date AS day, "
            "EXTRACT(HOUR FROM o.served_at AT TIME ZONE 'Asia/Tashkent')::int AS hour, "
            "COUNT(*)::int AS orders, SUM(t.s - o.discount + o.delivery_fee) AS revenue FROM orders o "
            "JOIN (SELECT order_id, SUM(qty*unit_price) AS s FROM order_items GROUP BY order_id) t USING (order_id) "
            "WHERE o.status='served' AND o.paid "
            "AND (o.served_at AT TIME ZONE 'Asia/Tashkent')::date BETWEEN %s AND %s GROUP BY 1, 2", (start, day)).fetchall()
    cur = {h: [0, 0.0] for h in range(24)}
    past = {h: [0, 0.0] for h in range(24)}
    past_days = set()
    for r in rows:
        bucket = cur if r["day"] == day else past
        if r["day"] != day:
            past_days.add(r["day"])
        bucket[r["hour"]][0] += r["orders"]
        bucket[r["hour"]][1] += float(r["revenue"])
    n = len(past_days)
    return {"date": day, "avg_days": n, "hours": [
        {"hour": h, "orders": cur[h][0], "revenue": round(cur[h][1], 2),
         "avg_orders": round(past[h][0] / n, 2) if n else 0, "avg_revenue": round(past[h][1] / n, 2) if n else 0}
        for h in range(24)]}


@router.get("/reports/low_stock")
def low_stock():
    with db.tx() as conn:
        return localize(conn, conn.execute("SELECT ingredient_id AS id, name, unit, low_level, on_hand, reserved, available, is_low "
                                           "FROM stock_balance WHERE is_low ORDER BY available / NULLIF(low_level, 0) NULLS FIRST, name").fetchall(),
                        "ingredient")


@router.get("/reports/expiring")
def expiring(days: int = 3):
    with db.tx() as conn:
        return localize(conn, conn.execute(
            "SELECT bb.batch_id AS id, bb.batch_id, bb.ingredient_id, i.name AS ingredient_name, i.unit, bb.received_qty, "
            "bb.on_hand, bb.on_hand AS remaining_qty, bb.reserved, bb.available, bb.expires_on, bb.received_at, "
            "(bb.expires_on - current_date) AS days_left FROM batch_balance bb JOIN ingredients i USING (ingredient_id) "
            "WHERE bb.expires_on BETWEEN current_date AND current_date + %s AND bb.on_hand > 0 "
            "ORDER BY bb.expires_on, bb.batch_id", (days,)).fetchall(), "ingredient", id_key="ingredient_id",
            out_key={"name": "ingredient_name"})


@router.get("/reports/margins")
def margins(days: int = Query(default=30, ge=1, le=3650)):
    with db.tx() as conn:
        out = costing.margins_report(conn, days)
        localize(conn, out["items"], "menu_item")
        return out


@router.get("/reports/waste")
def waste(days: int = Query(default=30, ge=1, le=3650)):
    with db.tx() as conn:
        out = costing.waste_report(conn, days)
        localize(conn, out["items"], "ingredient", id_key="ingredient_id")
        return out

