"""Read-only tools for the Cafe Assistant. Every tool runs parameterized SQL against existing tables/views
and returns JSON-serialisable data. TOOLS holds the Anthropic tool definitions + human labels."""
from __future__ import annotations

import json
from datetime import date, datetime, timedelta
from decimal import Decimal
from zoneinfo import ZoneInfo

from . import db
from .services import costing, finance

TZ = ZoneInfo("Asia/Tashkent")
LOCAL_DAY = "(o.served_at AT TIME ZONE 'Asia/Tashkent')::date"
ORDER_TOTAL = "(SELECT SUM(qty*unit_price) FROM order_items WHERE order_id = o.order_id) - o.discount + o.delivery_fee"


def today() -> date:
    return datetime.now(TZ).date()


def _days(v, default: int, lo: int = 1, hi: int = 365) -> int:
    try:
        n = int(v) if v is not None else default
    except (TypeError, ValueError):
        n = default
    return max(lo, min(n, hi))


def _date(v, default: date) -> date:
    try:
        return date.fromisoformat(str(v)) if v else default
    except ValueError:
        return default


def _num(x):
    return float(x) if isinstance(x, Decimal) else x


def get_sales_summary(date_from: str | None = None, date_to: str | None = None) -> dict:
    end = _date(date_to, today())
    start = _date(date_from, end - timedelta(days=6))
    if start > end:
        start, end = end, start
    with db.tx() as conn:
        days = conn.execute("SELECT day, orders, revenue, avg_ticket FROM daily_sales WHERE day BETWEEN %s AND %s ORDER BY day",
                            (start, end)).fetchall()
    orders = sum(d["orders"] for d in days)
    revenue = sum(d["revenue"] for d in days)
    return {"date_from": str(start), "date_to": str(end), "orders": orders, "revenue_uzs": revenue,
            "avg_ticket_uzs": round(revenue / orders) if orders else 0,
            "days_with_sales": len(days), "by_day": days[-62:], "note": "served and paid orders only"}


def get_top_dishes(days: int = 30, limit: int = 10) -> list[dict]:
    days, limit = _days(days, 30), _days(limit, 10, 1, 50)
    with db.tx() as conn:
        return conn.execute(
            f"SELECT m.name, SUM(oi.qty)::int AS qty_sold, SUM(oi.qty*oi.unit_price) AS revenue_uzs "
            f"FROM orders o JOIN order_items oi USING (order_id) JOIN menu_items m USING (menu_id) "
            f"WHERE o.status='served' AND o.paid AND {LOCAL_DAY} > %s - %s "
            f"GROUP BY m.menu_id, m.name ORDER BY qty_sold DESC, revenue_uzs DESC, m.name LIMIT %s",
            (today(), days, limit)).fetchall()


def get_low_stock() -> list[dict]:
    with db.tx() as conn:
        return conn.execute(
            "SELECT name, unit, low_level, on_hand, reserved, available FROM stock_balance WHERE is_low "
            "ORDER BY available / NULLIF(low_level, 0) NULLS FIRST, name LIMIT 100").fetchall()


def get_expiring_batches(days: int = 3) -> list[dict]:
    days = _days(days, 3, 0, 60)
    with db.tx() as conn:
        return conn.execute(
            "SELECT bb.batch_id, i.name AS ingredient, i.unit, bb.on_hand, bb.reserved, bb.expires_on, "
            "(bb.expires_on - current_date) AS days_left FROM batch_balance bb JOIN ingredients i USING (ingredient_id) "
            "WHERE bb.expires_on BETWEEN current_date AND current_date + %s AND bb.on_hand > 0 "
            "ORDER BY bb.expires_on, bb.batch_id LIMIT 100", (days,)).fetchall()


def get_available_portions(query: str = "") -> list[dict]:
    like = "%" + (query or "").strip().replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%"
    with db.tx() as conn:
        return conn.execute(
            "SELECT m.name, m.price AS price_uzs, m.active, ap.portions FROM menu_items m "
            "JOIN available_portions ap USING (menu_id) WHERE m.name ILIKE %s "
            "ORDER BY ap.portions, m.name LIMIT 50", (like,)).fetchall()


def get_active_orders() -> list[dict]:
    with db.tx() as conn:
        return conn.execute(
            f"SELECT o.order_id, o.channel, o.table_no, o.status, o.created_at, "
            f"(SELECT SUM(qty) FROM order_items WHERE order_id = o.order_id)::int AS items, "
            f"{ORDER_TOTAL} AS total_uzs, o.paid "
            f"FROM orders o WHERE o.status NOT IN ('served','cancelled') ORDER BY o.created_at LIMIT 100").fetchall()


def get_orders_by_channel(days: int = 30) -> list[dict]:
    days = _days(days, 30)
    with db.tx() as conn:
        return conn.execute(
            f"SELECT o.channel, COUNT(*) AS orders, SUM({ORDER_TOTAL}) AS revenue_uzs "
            f"FROM orders o WHERE o.status='served' AND o.paid AND {LOCAL_DAY} > %s - %s "
            f"GROUP BY o.channel ORDER BY revenue_uzs DESC", (today(), days)).fetchall()


def get_ingredient_usage(ingredient: str, days: int = 14) -> list[dict]:
    days = _days(days, 14)
    like = "%" + (ingredient or "").strip().replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%"
    with db.tx() as conn:
        rows = conn.execute(
            "SELECT i.name, i.unit, COALESCE(-SUM(m.on_hand_delta), 0) AS used "
            "FROM ingredients i LEFT JOIN stock_batches b USING (ingredient_id) "
            "LEFT JOIN stock_movements m ON m.batch_id = b.batch_id AND m.reason = 'consume' "
            "AND m.created_at > now() - make_interval(days => %s) "
            "WHERE i.name ILIKE %s GROUP BY i.ingredient_id ORDER BY used DESC, i.name LIMIT 20", (days, like)).fetchall()
    return [{"name": r["name"], "unit": r["unit"], "days": days, "used": r["used"],
             "avg_per_day": round(float(r["used"]) / days, 3)} for r in rows]


def suggest_reorder(days: int = 14, cover_days: int = 7) -> list[dict]:
    """Suggest quantity = consumption rate * cover_days - available, for ingredients that are low or would run out
    within cover_days. Rate = consumed in the last `days` days / days."""
    days, cover = _days(days, 14), _days(cover_days, 7, 1, 60)
    with db.tx() as conn:
        rows = conn.execute(
            "SELECT sb.name, sb.unit, sb.available, sb.low_level, sb.is_low, COALESCE(u.used, 0) AS used "
            "FROM stock_balance sb LEFT JOIN (SELECT b.ingredient_id, -SUM(m.on_hand_delta) AS used "
            "  FROM stock_movements m JOIN stock_batches b USING (batch_id) "
            "  WHERE m.reason = 'consume' AND m.created_at > now() - make_interval(days => %s) "
            "  GROUP BY b.ingredient_id) u USING (ingredient_id)", (days,)).fetchall()
    out = []
    for r in rows:
        rate = float(r["used"]) / days
        avail, low = float(r["available"]), float(r["low_level"])
        need = max(rate * cover, low * 2 if r["is_low"] else 0)
        if avail <= low or (rate > 0 and avail < rate * cover):
            qty = max(0.0, need - avail)
            if qty > 0:
                out.append({"name": r["name"], "unit": r["unit"], "available": avail, "low_level": low,
                            "avg_daily_use": round(rate, 3),
                            "days_of_cover": round(avail / rate, 1) if rate else None,
                            "suggested_qty": round(qty, 1)})
    out.sort(key=lambda x: (x["days_of_cover"] is None, x["days_of_cover"] or 0, x["name"]))
    return out[:50]


def get_margins(days: int = 30, limit: int = 10) -> dict:
    """Per-dish profitability for the last N days (cost = current plate cost x portions sold)."""
    days, limit = _days(days, 30), _days(limit, 10, 1, 50)
    with db.tx() as conn:
        r = costing.margins_report(conn, days)
    items = [{"name": i["name"], "sold": i["sold"], "revenue_uzs": i["revenue"], "cost_uzs": i["cost"],
              "profit_uzs": i["profit"], "food_cost_pct": i["food_cost_pct"]} for i in r["items"]]
    return {"days": days, "revenue_uzs": r["revenue"], "cost_uzs": r["cost"], "profit_uzs": r["profit"],
            "food_cost_pct": r["food_cost_pct"], "most_profitable": items[:limit],
            "least_profitable": list(reversed(items[-limit:])) if len(items) > limit else []}


def get_waste(days: int = 30) -> dict:
    """Wasted stock over the last N days with value in UZS."""
    days = _days(days, 30)
    with db.tx() as conn:
        r = costing.waste_report(conn, days)
    return {"days": days, "total_value_uzs": r["total_value"],
            "by_ingredient": [{"name": i["name"], "unit": i["unit"], "qty": i["qty"], "value_uzs": i["value"]} for i in r["items"][:30]]}


def get_profit_and_loss(date_from: str | None = None, date_to: str | None = None) -> dict:
    """Profit & loss for a date range (default: this month so far), with the same-length period before it."""
    b = date.fromisoformat(date_to) if date_to else costing.today()
    a = date.fromisoformat(date_from) if date_from else b.replace(day=1)
    if a > b:
        return {"error": "date_from is after date_to"}
    with db.tx() as conn:
        p = finance.profit_and_loss(conn, a, b)
    keys = ("revenue", "discounts", "delivery_fees", "cogs", "gross_profit", "waste", "count_variance", "expenses_total", "net_profit")
    return {"from": a, "to": b, **{f"{k}_uzs": p[k] for k in keys}, "food_cost_pct": p["food_cost_pct"], "net_margin_pct": p["net_margin_pct"],
            "expenses_by_category_uzs": {k: v for k, v in p["expenses"].items() if v}, "budgets_uzs": p["budgets"],
            "cash_spent_on_stock_uzs": p["stock_purchases"],
            "previous_period": {"from": p["prev_from"], "to": p["prev_to"], **{f"{k}_uzs": p["prev"][k] for k in keys}}}


def get_cashup(date_: str | None = None) -> dict:
    """End-of-day money: takings by payment method, cash paid out of the till, expected vs counted cash."""
    day = date.fromisoformat(date_) if date_ else costing.today()
    with db.tx() as conn:
        c = finance.cashup(conn, day)
    return {"day": day, "takings_by_method_uzs": {m["method"]: m["amount"] for m in c["methods"]}, "orders": c["orders"],
            "till_expenses_uzs": c["till_total"], "opening_float_uzs": c["opening_float"], "expected_cash_uzs": c["expected_cash"],
            "counted_cash_uzs": c["counted_cash"], "variance_uzs": c["variance"], "unpaid_served_orders": c["unpaid_orders"]}


def _tool(name, label, description, props, fn, required=()):
    return {"name": name, "label": label, "fn": fn, "description": description,
            "input_schema": {"type": "object", "properties": props, "required": list(required)}}


_D = {"type": "integer"}
TOOLS = [
    _tool("get_sales_summary", "Checking sales",
          "Sales totals (orders, revenue in UZS, average ticket) and per-day rows for a date range. Served and paid orders only. Defaults to the last 7 days.",
          {"date_from": {"type": "string", "description": "YYYY-MM-DD"}, "date_to": {"type": "string", "description": "YYYY-MM-DD"}},
          get_sales_summary),
    _tool("get_top_dishes", "Finding top-selling dishes", "Best-selling dishes by quantity over the last N days.",
          {"days": {**_D, "description": "default 30"}, "limit": {**_D, "description": "default 10"}}, get_top_dishes),
    _tool("get_low_stock", "Checking stock levels", "Ingredients at or below their low-stock level.", {}, get_low_stock),
    _tool("get_expiring_batches", "Checking expiring batches", "Stock batches that expire within N days (default 3) and still have stock.",
          {"days": _D}, get_expiring_batches),
    _tool("get_available_portions", "Checking available portions",
          "How many portions of each matching dish can still be made from current stock. Empty query lists all dishes (limited to 50, fewest portions first).",
          {"query": {"type": "string", "description": "dish name fragment"}}, get_available_portions),
    _tool("get_active_orders", "Looking at open orders", "Orders not yet served or cancelled.", {}, get_active_orders),
    _tool("get_orders_by_channel", "Comparing order channels", "Orders and revenue by channel (dine_in, pickup, delivery) over the last N days.",
          {"days": {**_D, "description": "default 30"}}, get_orders_by_channel),
    _tool("get_ingredient_usage", "Checking ingredient usage", "How much of an ingredient (name fragment) was consumed in the last N days.",
          {"ingredient": {"type": "string"}, "days": {**_D, "description": "default 14"}}, get_ingredient_usage, ("ingredient",)),
    _tool("suggest_reorder", "Calculating reorder suggestions",
          "Suggested reorder quantities for low or soon-to-run-out ingredients, from recent consumption rate. quantity = daily use * cover_days - available.",
          {"days": {**_D, "description": "history window, default 14"}, "cover_days": {**_D, "description": "days of stock to cover, default 7"}},
          suggest_reorder),
    _tool("get_margins", "Checking margins",
          "Profitability per dish over the last N days: portions sold, revenue, food cost, profit and food cost % (UZS). Also overall gross profit and food cost %.",
          {"days": {**_D, "description": "default 30"}, "limit": {**_D, "description": "rows in each list, default 10"}}, get_margins),
    _tool("get_waste", "Checking waste", "Stock written off as waste over the last N days, with its value in UZS per ingredient.",
          {"days": {**_D, "description": "default 30"}}, get_waste),
    _tool("get_profit_and_loss", "Working out profit and loss",
          "Profit & loss in UZS for a date range (default: this month so far): revenue, discounts, cost of goods sold, gross profit, waste, "
          "stock-count losses, operating expenses by category (rent, salaries, ...), net profit and margins, monthly budgets scaled to the "
          "period, and the same figures for the previous period of equal length.",
          {"date_from": {"type": "string", "description": "YYYY-MM-DD"}, "date_to": {"type": "string", "description": "YYYY-MM-DD"}},
          get_profit_and_loss),
    _tool("get_cashup", "Checking the cash-up",
          "End-of-day takings for one day (default today) by payment method (cash, card, online), cash paid out of the till, "
          "expected cash in the drawer, counted cash and the difference if the day has been closed.",
          {"date_": {"type": "string", "description": "YYYY-MM-DD"}}, get_cashup),
]
BY_NAME = {t["name"]: t for t in TOOLS}


def api_tools() -> list[dict]:
    return [{k: t[k] for k in ("name", "description", "input_schema")} for t in TOOLS]


def run_tool(name: str, args: dict | None) -> str:
    """Execute a tool; returns JSON text (errors are returned as {"error": ...}, never raised)."""
    t = BY_NAME.get(name)
    if t is None:
        return json.dumps({"error": f"unknown tool {name}"})
    try:
        return json.dumps(t["fn"](**(args or {})), default=lambda o: _num(o) if isinstance(o, Decimal) else str(o))
    except TypeError as e:
        return json.dumps({"error": f"bad arguments: {e}"})
    except Exception as e:  # noqa: BLE001 - surfaced to the model so it can recover
        return json.dumps({"error": f"tool failed: {type(e).__name__}"})
