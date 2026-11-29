"""Finance: profit & loss, money calendar, end-of-day cash-up, operating expenses, recurring costs, budgets.

Two views of "spending" are used on purpose:
- P&L (accrual): cost of the portions SOLD (plate-cost snapshot), waste and stock-count losses, plus operating expenses.
- Cash (calendar, budgets): money actually paid out = costed stock receipts + operating expenses.
"""
from __future__ import annotations

from datetime import date, timedelta
from decimal import Decimal

from .costing import pct, today

EXPENSE_CATEGORIES = ("rent", "salaries", "utilities", "supplies", "marketing", "maintenance", "taxes", "other")
BUDGET_LINES = EXPENSE_CATEGORIES + ("stock", "revenue")
D0 = Decimal(0)
SERVED_DAY = "(o.served_at AT TIME ZONE 'Asia/Tashkent')::date"
PAID_DAY = "(o.paid_at AT TIME ZONE 'Asia/Tashkent')::date"
ORDER_TOTAL = "(SELECT SUM(qty * unit_price) FROM order_items WHERE order_id = o.order_id) - o.discount + o.delivery_fee"

# Costed stock receipts (PO and manual). Batches made by applying a stock count are corrections, not purchases:
# they have no PO and share the count's applied_at timestamp (same transaction).
RECEIPTS = (
    "FROM stock_batches b LEFT JOIN purchase_orders po ON po.po_id = b.po_id JOIN ingredients i ON i.ingredient_id = b.ingredient_id "
    "LEFT JOIN suppliers s ON s.supplier_id = COALESCE(po.supplier_id, i.default_supplier_id) "
    "WHERE b.unit_cost IS NOT NULL AND (b.received_at AT TIME ZONE 'Asia/Tashkent')::date BETWEEN %s AND %s "
    "AND NOT (b.po_id IS NULL AND EXISTS (SELECT 1 FROM stock_counts c WHERE c.applied_at = b.received_at))")


def q2(v) -> Decimal:
    return Decimal(v or 0).quantize(Decimal("0.01"))


# ------------------------------------------------------------------------------------------ recurring
def materialize_recurring(conn, upto: date | None = None) -> int:
    """Turn active monthly templates into expense rows for every due date up to `upto` (default today).
    Each template remembers how far it has been generated, so a deleted occurrence stays deleted."""
    upto = upto or today()
    made = 0
    for t in conn.execute("SELECT * FROM expense_templates WHERE active FOR UPDATE").fetchall():
        start = max(t["starts_on"], (t["generated_through"] or date.min) + timedelta(days=1))
        y, m = start.year, start.month
        while (y, m) <= (upto.year, upto.month):
            due = date(y, m, t["day_of_month"])
            if start <= due <= upto:
                made += conn.execute(
                    "INSERT INTO expenses (spent_on, category, amount, description, paid_from, template_id) VALUES (%s,%s,%s,%s,%s,%s) "
                    "ON CONFLICT DO NOTHING", (due, t["category"], t["amount"], t["name"], t["paid_from"], t["template_id"])).rowcount
            y, m = (y + 1, 1) if m == 12 else (y, m + 1)
        if upto >= start:
            conn.execute("UPDATE expense_templates SET generated_through = %s WHERE template_id = %s", (upto, t["template_id"]))
    return made


# ------------------------------------------------------------------------------------------ P&L
def _sales(conn, a: date, b: date) -> dict:
    r = conn.execute(
        f"SELECT COUNT(*)::int AS orders, COALESCE(SUM(o.discount), 0) AS discounts, COALESCE(SUM(o.delivery_fee), 0) AS delivery_fees "
        f"FROM orders o WHERE o.status = 'served' AND o.paid AND {SERVED_DAY} BETWEEN %s AND %s", (a, b)).fetchone()
    it = conn.execute(
        f"SELECT COALESCE(SUM(oi.qty * oi.unit_price), 0) AS items, COALESCE(SUM(oi.qty * COALESCE(oi.unit_cost, dc.cost)), 0) AS cogs "
        f"FROM orders o JOIN order_items oi USING (order_id) JOIN dish_cost dc USING (menu_id) "
        f"WHERE o.status = 'served' AND o.paid AND {SERVED_DAY} BETWEEN %s AND %s", (a, b)).fetchone()
    return {**r, **it}


def _stock_losses(conn, a: date, b: date) -> dict:
    """Waste and stock-count adjustments valued at batch cost (positive = money lost)."""
    rows = conn.execute(
        "SELECT m.reason, SUM(-m.on_hand_delta * COALESCE(b.unit_cost, ic.unit_cost, 0)) AS value "
        "FROM stock_movements m JOIN stock_batches b USING (batch_id) JOIN ingredient_cost ic ON ic.ingredient_id = b.ingredient_id "
        "WHERE m.reason IN ('waste', 'adjust') AND (m.created_at AT TIME ZONE 'Asia/Tashkent')::date BETWEEN %s AND %s "
        "GROUP BY m.reason", (a, b)).fetchall()
    by = {r["reason"]: q2(r["value"]) for r in rows}
    return {"waste": by.get("waste", D0), "count_variance": by.get("adjust", D0)}


def _expenses_by_category(conn, a: date, b: date) -> dict[str, Decimal]:
    rows = conn.execute("SELECT category, SUM(amount) AS amount FROM expenses WHERE spent_on BETWEEN %s AND %s GROUP BY category",
                        (a, b)).fetchall()
    have = {r["category"]: q2(r["amount"]) for r in rows}
    return {c: have.get(c, D0) for c in EXPENSE_CATEGORIES}


def _pnl_numbers(conn, a: date, b: date) -> dict:
    s = _sales(conn, a, b)
    revenue = s["items"] - s["discounts"] + s["delivery_fees"]
    cogs = q2(s["cogs"])
    losses = _stock_losses(conn, a, b)
    opex = _expenses_by_category(conn, a, b)
    opex_total = sum(opex.values(), D0)
    gross = revenue - cogs
    net = gross - losses["waste"] - losses["count_variance"] - opex_total
    return {"orders": s["orders"], "sales": q2(s["items"]), "discounts": q2(s["discounts"]), "delivery_fees": q2(s["delivery_fees"]),
            "revenue": q2(revenue), "cogs": cogs, "gross_profit": q2(gross), "food_cost_pct": pct(cogs, revenue),
            **losses, "expenses": opex, "expenses_total": q2(opex_total), "net_profit": q2(net), "net_margin_pct": pct(net, revenue)}


def months_in(a: date, b: date) -> Decimal:
    """Length of [a, b] in months (whole months count 1, partial months by their share of days) - scales monthly budgets."""
    total, d = Decimal(0), a
    while d <= b:
        nxt = date(d.year + (d.month == 12), d.month % 12 + 1, 1)
        end = min(b, nxt - timedelta(days=1))
        total += Decimal((end - d).days + 1) / Decimal((nxt - date(d.year, d.month, 1)).days)
        d = nxt
    return total.quantize(Decimal("0.001"))


def profit_and_loss(conn, a: date, b: date, pa: date | None = None, pb: date | None = None) -> dict:
    """P&L for [a, b] compared with [pa, pb] (default: the same-length period just before it),
    budgets scaled to the period, and where cash went."""
    materialize_recurring(conn)
    cur = _pnl_numbers(conn, a, b)
    if pa is None or pb is None:
        n = (b - a).days + 1
        pa, pb = a - timedelta(days=n), a - timedelta(days=1)
    prev = _pnl_numbers(conn, pa, pb)
    scale = months_in(a, b)
    budgets = {r["category"]: q2(r["monthly_amount"] * scale) for r in conn.execute("SELECT * FROM budgets").fetchall()}
    by_supplier = conn.execute(
        "SELECT COALESCE(s.supplier_id, 0) AS supplier_id, COALESCE(s.name, '') AS name, SUM(b.received_qty * b.unit_cost) AS amount "
        f"{RECEIPTS} "
        "GROUP BY 1, 2 ORDER BY amount DESC", (a, b)).fetchall()
    for r in by_supplier:
        r["amount"] = q2(r["amount"])
    stock_purchases = sum((r["amount"] for r in by_supplier), D0)
    return {"from": a, "to": b, "prev_from": pa, "prev_to": pb, "months": scale, **cur, "prev": prev, "budgets": budgets,
            "stock_purchases": stock_purchases, "stock_by_supplier": by_supplier,
            "cash_out": q2(stock_purchases + cur["expenses_total"])}


# ------------------------------------------------------------------------------------------ calendar
def money_calendar(conn, year: int) -> dict:
    """Cash in (served + paid sales) and cash out (costed stock receipts + operating expenses) per local day of `year`,
    with year totals and the same stretch of the previous year (to today's date for the current year)."""
    materialize_recurring(conn)
    start, end = date(year, 1, 1), date(year, 12, 31)
    upto = min(end, today())

    def per_day(a: date, b: date) -> dict[date, dict]:
        out: dict[date, dict] = {}
        row = lambda d: out.setdefault(d, {"earned": D0, "spent_stock": D0, "spent_expenses": D0})  # noqa: E731
        for r in conn.execute("SELECT day, revenue FROM daily_sales WHERE day BETWEEN %s AND %s", (a, b)).fetchall():
            row(r["day"])["earned"] = q2(r["revenue"])
        for r in conn.execute(f"SELECT (b.received_at AT TIME ZONE 'Asia/Tashkent')::date AS day, SUM(b.received_qty * b.unit_cost) AS v "
                              f"{RECEIPTS} GROUP BY 1", (a, b)).fetchall():
            row(r["day"])["spent_stock"] = q2(r["v"])
        for r in conn.execute("SELECT spent_on AS day, SUM(amount) AS v FROM expenses WHERE spent_on BETWEEN %s AND %s GROUP BY 1",
                              (a, b)).fetchall():
            row(r["day"])["spent_expenses"] = q2(r["v"])
        for v in out.values():
            v["spent"] = v["spent_stock"] + v["spent_expenses"]
        return out

    cur = per_day(start, end)
    has_past = upto >= start
    p_upto = upto.replace(year=year - 1, day=min(upto.day, 28)) if (upto.month, upto.day) == (2, 29) else upto.replace(year=year - 1)
    prev = per_day(date(year - 1, 1, 1), p_upto) if has_past else {}
    uncosted = conn.execute(
        "SELECT COUNT(*)::int AS n FROM stock_batches WHERE unit_cost IS NULL "
        "AND (received_at AT TIME ZONE 'Asia/Tashkent')::date BETWEEN %s AND %s", (start, end)).fetchone()["n"]
    tot = lambda d, k: sum((v[k] for v in d.values()), D0)  # noqa: E731
    earned, spent = tot(cur, "earned"), tot(cur, "spent")
    budgets = {r["category"]: q2(r["monthly_amount"]) for r in conn.execute("SELECT * FROM budgets").fetchall()}
    spend_budget = sum((v for k, v in budgets.items() if k != "revenue"), D0)
    return {"year": year, "days": [{"day": d, **v} for d, v in sorted(cur.items())],
            "earned": earned, "spent": spent, "spent_stock": tot(cur, "spent_stock"), "spent_expenses": tot(cur, "spent_expenses"),
            "net": earned - spent, "spent_pct": pct(spent, earned),
            "prev_earned": tot(prev, "earned"), "prev_spent": tot(prev, "spent"), "compare_to": p_upto if has_past else None,
            "revenue_target": q2(budgets["revenue"] * 12) if "revenue" in budgets else None,
            "spend_budget": q2(spend_budget * 12) if spend_budget else None,
            "uncosted_receipts": uncosted}


# ------------------------------------------------------------------------------------------ cash-up
def cashup(conn, day: date) -> dict:
    """Money taken on `day` by payment method (orders PAID that day, cancelled ones excluded), cash paid out of the till,
    the expected drawer and, once counted, the variance."""
    materialize_recurring(conn)
    rows = conn.execute(
        f"SELECT o.payment_method AS method, COUNT(*)::int AS orders, COALESCE(SUM({ORDER_TOTAL}), 0) AS amount "
        f"FROM orders o WHERE o.paid AND o.status <> 'cancelled' AND {PAID_DAY} = %s GROUP BY 1", (day,)).fetchall()
    by = {r["method"]: r for r in rows}
    methods = [{"method": m, "orders": by[m]["orders"] if m in by else 0, "amount": q2(by[m]["amount"]) if m in by else D0}
               for m in ("cash", "card", "online_mock")]
    till = conn.execute("SELECT expense_id AS id, category, amount, description FROM expenses "
                        "WHERE spent_on = %s AND paid_from = 'till' ORDER BY expense_id", (day,)).fetchall()
    till_total = sum((q2(e["amount"]) for e in till), D0)
    extra = conn.execute(
        f"SELECT COALESCE(SUM(o.discount), 0) AS discounts, COALESCE(SUM(o.delivery_fee), 0) AS delivery_fees "
        f"FROM orders o WHERE o.paid AND o.status <> 'cancelled' AND {PAID_DAY} = %s", (day,)).fetchone()
    unpaid = conn.execute(
        f"SELECT COUNT(*)::int AS orders, COALESCE(SUM({ORDER_TOTAL}), 0) AS amount FROM orders o "
        f"WHERE NOT o.paid AND o.status = 'served' AND {SERVED_DAY} = %s", (day,)).fetchone()
    count = conn.execute("SELECT c.*, u.name AS counted_by_name FROM cash_counts c LEFT JOIN users u ON u.user_id = c.counted_by "
                         "WHERE c.day = %s", (day,)).fetchone()
    cash_sales = methods[0]["amount"]
    opening = q2(count["opening_float"]) if count else D0
    expected = opening + cash_sales - till_total
    return {"day": day, "methods": methods, "total": sum((m["amount"] for m in methods), D0),
            "orders": sum(m["orders"] for m in methods), "discounts": q2(extra["discounts"]), "delivery_fees": q2(extra["delivery_fees"]),
            "till_expenses": till, "till_total": till_total, "opening_float": opening, "expected_cash": expected,
            "counted_cash": q2(count["counted_cash"]) if count else None,
            "variance": q2(count["counted_cash"] - expected) if count else None,
            "note": count["note"] if count else "", "counted_by": count["counted_by_name"] if count else None,
            "counted_at": count["counted_at"] if count else None,
            "unpaid_orders": unpaid["orders"], "unpaid_amount": q2(unpaid["amount"])}


def cashup_history(conn, days: int = 30) -> list[dict]:
    """One row per day of the last `days` days that had payments or a count."""
    end = today()
    start = end - timedelta(days=max(1, min(days, 366)) - 1)
    pays = conn.execute(
        f"SELECT {PAID_DAY} AS day, o.payment_method AS method, SUM({ORDER_TOTAL}) AS amount FROM orders o "
        f"WHERE o.paid AND o.status <> 'cancelled' AND {PAID_DAY} BETWEEN %s AND %s GROUP BY 1, 2", (start, end)).fetchall()
    till = {r["spent_on"]: q2(r["v"]) for r in conn.execute(
        "SELECT spent_on, SUM(amount) AS v FROM expenses WHERE paid_from = 'till' AND spent_on BETWEEN %s AND %s GROUP BY 1",
        (start, end)).fetchall()}
    counts = {r["day"]: r for r in conn.execute("SELECT * FROM cash_counts WHERE day BETWEEN %s AND %s", (start, end)).fetchall()}
    by: dict[date, dict] = {}
    for p in pays:
        by.setdefault(p["day"], {"cash": D0, "card": D0, "online_mock": D0})[p["method"]] = q2(p["amount"])
    out = []
    for d in sorted(set(by) | set(counts), reverse=True):
        m = by.get(d, {"cash": D0, "card": D0, "online_mock": D0})
        c = counts.get(d)
        expected = (q2(c["opening_float"]) if c else D0) + m["cash"] - till.get(d, D0)
        out.append({"day": d, "cash": m["cash"], "card": m["card"], "online": m["online_mock"], "total": m["cash"] + m["card"] + m["online_mock"],
                    "till_total": till.get(d, D0), "expected_cash": expected, "counted_cash": q2(c["counted_cash"]) if c else None,
                    "variance": q2(c["counted_cash"] - expected) if c else None})
    return out


# ------------------------------------------------------------------------------------------ discounts
def discounts_report(conn, days: int = 30) -> dict:
    """Promo codes on served + paid orders of the last `days` days: uses, money given away, sales they came with."""
    since = today() - timedelta(days=max(1, min(days, 3650)) - 1)
    rows = conn.execute(
        f"SELECT p.promo_id AS id, p.code, p.kind, p.value, COUNT(*)::int AS uses, SUM(o.discount) AS discount, "
        f"SUM({ORDER_TOTAL}) AS revenue FROM orders o JOIN promo_codes p USING (promo_id) "
        f"WHERE o.status = 'served' AND o.paid AND {SERVED_DAY} >= %s GROUP BY p.promo_id ORDER BY discount DESC, p.code",
        (since,)).fetchall()
    for r in rows:
        r["discount"], r["revenue"] = q2(r["discount"]), q2(r["revenue"])
        r["avg_order"] = q2(r["revenue"] / r["uses"]) if r["uses"] else D0
    sales = conn.execute(f"SELECT COALESCE(SUM({ORDER_TOTAL}), 0) AS v, COUNT(*)::int AS n FROM orders o "
                         f"WHERE o.status = 'served' AND o.paid AND {SERVED_DAY} >= %s", (since,)).fetchone()
    total = sum((r["discount"] for r in rows), D0)
    return {"days": days, "since": since, "total_discount": total, "orders_with_code": sum(r["uses"] for r in rows),
            "orders": sales["n"], "revenue": q2(sales["v"]), "discount_pct": pct(total, q2(sales["v"]) + total), "items": rows}

