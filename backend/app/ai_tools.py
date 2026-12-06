"""Tools for the Cafe Assistant. Data tools run fixed, parameterized, read-only SQL; the only thing the assistant can create is
a report file in its own store (ai_files). It has no network access, cannot run SQL of its own and cannot change business data -
this is the main protection against prompt injection. Every string returned to the model is cleaned by ai_safety."""
from __future__ import annotations

import json
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta
from decimal import Decimal
from zoneinfo import ZoneInfo

from . import ai_reports, ai_safety, db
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


# ------------------------------------------------------------------------------------ business information
def get_business_info() -> dict:
    """Facts about the business itself (no personal data)."""
    with db.tx() as conn:
        st = conn.execute("SELECT name, address, phone, opening_hours, delivery_fee, min_delivery_order, online_ordering_enabled, dine_in_prepay "
                          "FROM cafe_settings WHERE id = 1").fetchone() or {}
        c = conn.execute("SELECT (SELECT COUNT(*) FROM menu_items WHERE active) AS active_dishes, (SELECT COUNT(*) FROM categories) AS categories, "
                         "(SELECT COUNT(*) FROM ingredients) AS ingredients, (SELECT COUNT(*) FROM dining_tables) AS tables, "
                         "(SELECT COUNT(*) FROM users WHERE role = 'customer') AS registered_customers, "
                         "(SELECT COUNT(*) FROM orders WHERE created_at > now() - interval '30 days') AS orders_last_30_days, "
                         "(SELECT MIN(served_at)::date FROM orders WHERE status = 'served') AS first_sale").fetchone()
        staff = conn.execute("SELECT role, status, COUNT(*) AS n FROM users WHERE role <> 'customer' GROUP BY role, status ORDER BY role, status").fetchall()
    return {"business": st, "counts": c, "staff_by_role": staff, "currency": "UZS", "timezone": "Asia/Tashkent"}


def get_menu(query: str = "") -> list[dict]:
    like = "%" + str(query or "").strip().replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%"
    with db.tx() as conn:
        return conn.execute("SELECT m.name, c.name AS category, m.price AS price_uzs, m.active, m.prep_minutes FROM menu_items m "
                            "JOIN categories c USING (category_id) WHERE m.name ILIKE %s OR c.name ILIKE %s ORDER BY c.sort_order, m.name LIMIT 150",
                            (like, like)).fetchall()


def get_team() -> list[dict]:
    """Staff names, roles and delivery counts. Phone numbers and e-mails are deliberately not given to the model."""
    with db.tx() as conn:
        return conn.execute("SELECT u.name, u.role, u.status, (SELECT COUNT(*) FROM orders o WHERE o.courier_id = u.user_id AND o.status = 'served') AS deliveries "
                            "FROM users u WHERE u.role <> 'customer' ORDER BY u.role, u.name LIMIT 100").fetchall()


def get_customer_feedback(days: int = 30) -> dict:
    """Complaints: counts and the latest texts. The texts are customer-written, so they are cleaned and contact details removed."""
    days = _days(days, 30)
    with db.tx() as conn:
        counts = conn.execute("SELECT category, status, COUNT(*) AS n FROM complaints WHERE created_at > now() - make_interval(days => %s) "
                              "GROUP BY category, status ORDER BY n DESC", (days,)).fetchall()
        latest = conn.execute("SELECT complaint_id, order_id, category, status, body, created_at::date AS day FROM complaints "
                              "WHERE created_at > now() - make_interval(days => %s) ORDER BY complaint_id DESC LIMIT 20", (days,)).fetchall()
    for r in latest:
        r["customer_text"] = ai_safety.free_text(r.pop("body"))
    return {"days": days, "counts": counts, "latest": latest}


# ---------------------------------------------------------------------------------------------- report files
MAX_FILES_PER_REPLY = 4
MAX_FILE_BYTES = 6 * 1024 * 1024


@dataclass
class ToolContext:
    user_id: int
    conversation_id: int
    lang: str = "en"
    files: list = field(default_factory=list)
    allow_files: bool = True          # False unless the manager's own message asked for a file (see ai_safety.wants_file)
    flagged: bool = False             # some tool data looked like instructions and was withheld


def _save_report(ctx: ToolContext, report: ai_reports.Report, fmt: str, template: str) -> dict:
    if fmt not in ai_reports.FORMATS:
        raise ValueError(f"format must be one of {', '.join(ai_reports.FORMATS)}")
    if template not in ai_reports.TEMPLATES:
        raise ValueError(f"template must be one of {', '.join(ai_reports.TEMPLATES)}")
    if len(ctx.files) >= MAX_FILES_PER_REPLY:
        raise ValueError(f"at most {MAX_FILES_PER_REPLY} files per reply")
    data = ai_reports.render(report, fmt, template)
    if len(data) > MAX_FILE_BYTES:
        raise ValueError("the report is too large; use a shorter period or fewer rows")
    name = ai_reports.safe_filename(report.title, fmt)
    with db.tx() as conn:
        fid = conn.execute("INSERT INTO ai_files (user_id, conversation_id, filename, mime, size, content) VALUES (%s,%s,%s,%s,%s,%s) RETURNING file_id",
                           (ctx.user_id, ctx.conversation_id, name, ai_reports.FORMATS[fmt], len(data), data)).fetchone()["file_id"]
    meta = {"id": fid, "name": name, "format": fmt, "size": len(data)}
    ctx.files.append(meta)
    return {"created": True, "file": meta, "note": "The manager gets a download button under your reply. Do not write a link or a file path."}


def create_standard_report(ctx: ToolContext, kind: str, format: str = "pdf", template: str = "modern",
                           date_from: str | None = None, date_to: str | None = None) -> dict:
    if kind not in ai_reports.KINDS:
        raise ValueError(f"kind must be one of {', '.join(ai_reports.KINDS)}")
    a, b = ai_reports.default_range(date_from, date_to)
    return _save_report(ctx, ai_reports.standard_report(kind, a, b, ctx.lang), format, template) | {"period": f"{a} to {b}"}


def _text(v, limit: int) -> str:
    return ai_safety.strip_invisible(str(v if v is not None else ""))[:limit]


def _cell(v):
    return v if isinstance(v, (int, float)) and not isinstance(v, bool) else _text(v, 200)


def _section(raw) -> ai_reports.Section:
    if not isinstance(raw, dict):
        raise ValueError("every section must be an object")
    s = ai_reports.Section(heading=_text(raw.get("heading"), 120), text=_text(raw.get("text"), 4000))
    s.kpis = [(_text(k.get("label"), 60), _cell(k.get("value"))) for k in (raw.get("kpis") or [])[:8] if isinstance(k, dict)]
    table = raw.get("table")
    if isinstance(table, dict):
        s.columns = [_text(c, 60) for c in (table.get("columns") or [])[:10]]
        rows = [r for r in (table.get("rows") or [])[:300] if isinstance(r, list)]
        s.rows = [[_cell(v) for v in (r + [""] * len(s.columns))[:len(s.columns)]] for r in rows]
    chart = raw.get("chart")
    if isinstance(chart, dict):
        labels, values = (chart.get("labels") or [])[:60], (chart.get("values") or [])[:60]
        if len(labels) != len(values) or not all(isinstance(v, (int, float)) for v in values):
            raise ValueError("chart labels and numeric values must have the same length")
        s.chart = {"kind": "line" if chart.get("kind") == "line" else "bar", "labels": [_text(x, 60) for x in labels], "values": values,
                   "label": _text(chart.get("label"), 60)}
    return s


def create_custom_report(ctx: ToolContext, title: str, sections: list, format: str = "pdf", template: str = "modern", subtitle: str = "") -> dict:
    if not isinstance(sections, list) or not 1 <= len(sections) <= 12:
        raise ValueError("sections must be a list of 1 to 12 objects")
    report = ai_reports.Report(title=_text(title, 120) or "Report", subtitle=_text(subtitle, 200), sections=[_section(x) for x in sections])
    return _save_report(ctx, report, format, template)


def _tool(name, label, description, props, fn, required=(), needs_ctx=False):
    return {"name": name, "label": label, "fn": fn, "description": description, "needs_ctx": needs_ctx,
            "input_schema": {"type": "object", "properties": props, "required": list(required), "additionalProperties": False}}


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
    _tool("get_business_info", "Reading business details",
          "The business: name, address, phone, opening hours, delivery fee, minimum order, whether online ordering is on, and counts of dishes, tables, staff, customers and recent orders.",
          {}, get_business_info),
    _tool("get_menu", "Reading the menu", "Dishes with category, price (UZS), whether active and prep minutes. Optional name or category fragment.",
          {"query": {"type": "string"}}, get_menu),
    _tool("get_team", "Looking at the team", "Staff names, roles (kitchen = chef), account status and courier delivery counts.", {}, get_team),
    _tool("get_customer_feedback", "Reading complaints", "Customer complaints over the last N days: counts by category and status, and the latest texts (customer-written).",
          {"days": {**_D, "description": "default 30"}}, get_customer_feedback),
    _tool("create_standard_report", "Building the report file",
          "Create a downloadable report file whose figures are read directly from the database. Prefer this whenever one of the kinds fits: "
          "business_overview, sales, menu_performance, stock, finance, operations. Formats: pdf, xlsx (Excel with charts), html, csv. "
          "Design templates: modern (coloured header, brand accent), classic (formal, centred, serif-like), minimal (black and white, print friendly). Default period: last 30 days.",
          {"kind": {"type": "string", "enum": list(ai_reports.KINDS)}, "format": {"type": "string", "enum": list(ai_reports.FORMATS)},
           "template": {"type": "string", "enum": list(ai_reports.TEMPLATES)},
           "date_from": {"type": "string", "description": "YYYY-MM-DD"}, "date_to": {"type": "string", "description": "YYYY-MM-DD"}},
          create_standard_report, ("kind",), needs_ctx=True),
    _tool("create_custom_report", "Building your document",
          "Create a downloadable document with your own structure, when no standard report fits. Use only figures you obtained from the tools. "
          "Each section may have: heading, text, kpis [{label, value}], table {columns, rows}, chart {kind: bar|line, labels, values, label}. "
          "Same formats and design templates as create_standard_report.",
          {"title": {"type": "string"}, "subtitle": {"type": "string"},
           "sections": {"type": "array", "items": {"type": "object", "properties": {
               "heading": {"type": "string"}, "text": {"type": "string"},
               "kpis": {"type": "array", "items": {"type": "object", "properties": {"label": {"type": "string"}, "value": {}}}},
               "table": {"type": "object", "properties": {"columns": {"type": "array", "items": {"type": "string"}}, "rows": {"type": "array", "items": {"type": "array", "items": {}}}}},
               "chart": {"type": "object", "properties": {"kind": {"type": "string"}, "labels": {"type": "array", "items": {"type": "string"}}, "values": {"type": "array", "items": {"type": "number"}}, "label": {"type": "string"}}}}}},
           "format": {"type": "string", "enum": list(ai_reports.FORMATS)}, "template": {"type": "string", "enum": list(ai_reports.TEMPLATES)}},
          create_custom_report, ("title", "sections"), needs_ctx=True),
]
BY_NAME = {t["name"]: t for t in TOOLS}


FILE_TOOLS = {"create_standard_report", "create_custom_report"}


def api_tools(include_files: bool = True) -> list[dict]:
    """Tool definitions in the OpenAI / OpenRouter format. Without include_files the model is not even told the file tools exist."""
    return [{"type": "function", "function": {"name": t["name"], "description": t["description"], "parameters": t["input_schema"]}}
            for t in TOOLS if include_files or t["name"] not in FILE_TOOLS]


def run_tool(name: str, args: dict | None, ctx: ToolContext | None = None) -> str:
    """Execute a tool; returns JSON text with every string cleaned (errors are returned as {"error": ...}, never raised)."""
    t = BY_NAME.get(name)
    if t is None:
        return json.dumps({"error": "unknown tool"})
    if args is not None and not isinstance(args, dict):
        return json.dumps({"error": "bad arguments: expected an object"})
    if name in FILE_TOOLS and ctx is not None and not ctx.allow_files:
        return json.dumps({"error": "not allowed: the manager did not ask for a file in their message"})
    try:
        if t["needs_ctx"]:
            if ctx is None:
                return json.dumps({"error": "this tool is only available inside a chat"})
            result = t["fn"](ctx, **(args or {}))
        else:
            result = t["fn"](**(args or {}))
        out = json.dumps(ai_safety.sanitize(result), default=str, ensure_ascii=False)
        if ctx is not None and ai_safety.WITHHELD in out:
            ctx.flagged = True
        return out
    except TypeError:
        return json.dumps({"error": "bad arguments"})
    except ValueError as e:
        return json.dumps({"error": str(e)[:200]})
    except Exception as e:  # noqa: BLE001 - surfaced to the model so it can recover
        return json.dumps({"error": f"tool failed: {type(e).__name__}"})
