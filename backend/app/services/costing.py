"""Costing & margin reports (shared by the REST reports and the AI tools).

Ingredient cost  = weighted average unit_cost of usable batches holding stock (fallback: last known cost)
                   -> SQL view ingredient_cost (per BASE unit).
Dish cost        = sum(recipe qty x ingredient cost) -> SQL view dish_cost.
Sold portions are costed at the plate cost snapshotted when cooking started (order_items.unit_cost);
rows from before snapshots existed fall back to the CURRENT dish cost.
"""
from __future__ import annotations

from datetime import date, timedelta
from decimal import Decimal
from zoneinfo import ZoneInfo
from datetime import datetime

TZ = ZoneInfo("Asia/Tashkent")
LOCAL_DAY = "(o.served_at AT TIME ZONE 'Asia/Tashkent')::date"


def today() -> date:
    return datetime.now(TZ).date()


def pct(part, whole) -> Decimal | None:
    """part/whole in percent, 1 decimal; None when whole is 0."""
    if not whole:
        return None
    return (Decimal(part) * 100 / Decimal(whole)).quantize(Decimal("0.1"))


def margin_fields(price, cost) -> dict:
    price, cost = Decimal(price), Decimal(cost)
    return {"cost": cost.quantize(Decimal("0.01")), "margin": (price - cost).quantize(Decimal("0.01")),
            "food_cost_pct": pct(cost, price)}


def margins_report(conn, days: int = 30) -> dict:
    """Per dish over the last `days` local days (today included): sold, revenue, cost, profit, food_cost_pct."""
    days = max(1, min(int(days), 3650))
    since = today() - timedelta(days=days - 1)
    rows = conn.execute(
        f"SELECT m.menu_id AS id, m.name, SUM(oi.qty)::int AS sold, SUM(oi.qty * oi.unit_price) AS revenue, "
        f"dc.cost AS cost_per_portion, SUM(oi.qty * COALESCE(oi.unit_cost, dc.cost)) AS cost "
        f"FROM orders o JOIN order_items oi USING (order_id) JOIN menu_items m USING (menu_id) "
        f"JOIN dish_cost dc USING (menu_id) "
        f"WHERE o.status = 'served' AND o.paid AND {LOCAL_DAY} >= %s "
        f"GROUP BY m.menu_id, m.name, dc.cost ORDER BY (SUM(oi.qty * oi.unit_price) - SUM(oi.qty * COALESCE(oi.unit_cost, dc.cost))) DESC, m.name",
        (since,)).fetchall()
    items = []
    for r in rows:
        profit = r["revenue"] - r["cost"]
        items.append({**r, "cost": r["cost"].quantize(Decimal("0.01")), "profit": profit.quantize(Decimal("0.01")),
                      "food_cost_pct": pct(r["cost"], r["revenue"])})
    revenue = sum((i["revenue"] for i in items), Decimal(0))
    cost = sum((i["cost"] for i in items), Decimal(0))
    return {"days": days, "since": since, "revenue": revenue, "cost": cost, "profit": revenue - cost,
            "food_cost_pct": pct(cost, revenue), "items": items}


def waste_report(conn, days: int = 30) -> dict:
    """Waste movements of the last `days` days valued at the batch's unit_cost (fallback: current ingredient cost)."""
    days = max(1, min(int(days), 3650))
    since = today() - timedelta(days=days - 1)
    rows = conn.execute(
        "SELECT b.ingredient_id, i.name, i.unit, -SUM(m.on_hand_delta) AS qty, "
        "SUM(-m.on_hand_delta * COALESCE(b.unit_cost, ic.unit_cost, 0)) AS value "
        "FROM stock_movements m JOIN stock_batches b USING (batch_id) JOIN ingredients i USING (ingredient_id) "
        "JOIN ingredient_cost ic ON ic.ingredient_id = b.ingredient_id "
        "WHERE m.reason = 'waste' AND (m.created_at AT TIME ZONE 'Asia/Tashkent')::date >= %s "
        "GROUP BY b.ingredient_id, i.name, i.unit ORDER BY value DESC, i.name", (since,)).fetchall()
    for r in rows:
        r["value"] = Decimal(r["value"]).quantize(Decimal("0.01"))
    return {"days": days, "since": since, "total_value": sum((r["value"] for r in rows), Decimal(0)),
            "items": rows}


def day_profit(conn, day: date, until_now: bool = False) -> dict:
    """Items revenue (net of promo discounts), cost of the sold portions and gross profit for one local day
    (delivery fees excluded)."""
    extra = ("AND (o.served_at AT TIME ZONE 'Asia/Tashkent')::time <= (now() AT TIME ZONE 'Asia/Tashkent')::time"
             if until_now else "")
    r = conn.execute(
        f"SELECT COALESCE(SUM(oi.qty * oi.unit_price), 0) AS revenue, COALESCE(SUM(oi.qty * COALESCE(oi.unit_cost, dc.cost)), 0) AS cost "
        f"FROM orders o JOIN order_items oi USING (order_id) JOIN dish_cost dc USING (menu_id) "
        f"WHERE o.status = 'served' AND o.paid AND {LOCAL_DAY} = %s {extra}", (day,)).fetchone()
    disc = conn.execute(
        f"SELECT COALESCE(SUM(o.discount), 0) AS d FROM orders o "
        f"WHERE o.status = 'served' AND o.paid AND {LOCAL_DAY} = %s {extra}", (day,)).fetchone()["d"]
    revenue = r["revenue"] - disc
    return {"gross_profit": (revenue - r["cost"]).quantize(Decimal("0.01")), "food_cost_pct": pct(r["cost"], revenue)}

