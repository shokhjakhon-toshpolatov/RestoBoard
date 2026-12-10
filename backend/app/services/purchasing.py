"""Purchase orders, goods receipt and stock counts. All functions take a connection inside db.tx()."""
from __future__ import annotations

import math
from datetime import date, timedelta
from decimal import ROUND_CEILING, Decimal

from fastapi import HTTPException

from ..errors import ApiError
from ..i18n import localize

from ..dsa.fefo import InsufficientStock, allocate_fefo
from . import stock

D = Decimal


def dec(x) -> Decimal:
    return x if isinstance(x, Decimal) else D(str(x))


# ----------------------------------------------------------------------------------------------- PO read
PO_HEAD = ("SELECT po.po_id AS id, po.supplier_id, s.name AS supplier_name, po.status, po.created_at, po.expected_on, po.note, "
           "COALESCE((SELECT SUM(qty_purchase_units * unit_cost_per_purchase_unit) FROM purchase_order_lines WHERE po_id = po.po_id), 0) AS total_cost, "
           "(SELECT COUNT(*) FROM purchase_order_lines WHERE po_id = po.po_id)::int AS line_count "
           "FROM purchase_orders po JOIN suppliers s USING (supplier_id)")


def po_detail(conn, po_id: int) -> dict:
    po = conn.execute(PO_HEAD + " WHERE po.po_id = %s", (po_id,)).fetchone()
    if po is None:
        raise ApiError(404, "po_not_found", "Purchase order not found")
    po["lines"] = conn.execute(
        "SELECT l.line_no, l.ingredient_id, i.name AS ingredient_name, i.unit, i.purchase_unit, i.purchase_unit_factor, "
        "l.qty_purchase_units, l.unit_cost_per_purchase_unit, l.qty_received, "
        "l.qty_purchase_units * l.unit_cost_per_purchase_unit AS line_total "
        "FROM purchase_order_lines l JOIN ingredients i USING (ingredient_id) WHERE l.po_id = %s ORDER BY l.line_no",
        (po_id,)).fetchall()
    localize(conn, po["lines"], "ingredient", id_key="ingredient_id", out_key={"name": "ingredient_name"})
    return po


def _lock_po(conn, po_id: int) -> dict:
    po = conn.execute("SELECT po_id, status, supplier_id FROM purchase_orders WHERE po_id = %s FOR UPDATE", (po_id,)).fetchone()
    if po is None:
        raise ApiError(404, "po_not_found", "Purchase order not found")
    return po


def set_lines(conn, po_id: int, lines: list[dict]) -> None:
    ids = [l["ingredient_id"] for l in lines]
    if len(set(ids)) != len(ids):
        raise ApiError(422, "po_duplicate_ingredient", "Duplicate ingredient in purchase order")
    conn.execute("DELETE FROM purchase_order_lines WHERE po_id = %s", (po_id,))
    try:
        with conn.cursor() as cur:
            cur.executemany(
                "INSERT INTO purchase_order_lines (po_id, line_no, ingredient_id, qty_purchase_units, unit_cost_per_purchase_unit) "
                "VALUES (%s,%s,%s,%s,%s)",
                [(po_id, n, l["ingredient_id"], dec(l["qty_purchase_units"]), dec(l.get("unit_cost_per_purchase_unit", 0)))
                 for n, l in enumerate(lines, 1)])
    except Exception as e:  # FK
        import psycopg.errors as pge
        if isinstance(e, pge.ForeignKeyViolation):
            raise ApiError(422, "unknown_ingredient", "Unknown ingredient") from None
        raise


def send(conn, po_id: int) -> None:
    po = _lock_po(conn, po_id)
    if po["status"] != "draft":
        raise ApiError(409, "po_send_not_draft", f"Only a draft can be sent (this one is {po['status']})", status=po["status"])
    if not conn.execute("SELECT 1 FROM purchase_order_lines WHERE po_id = %s", (po_id,)).fetchone():
        raise ApiError(409, "po_no_lines", "Add at least one line before sending")
    conn.execute("UPDATE purchase_orders SET status = 'sent' WHERE po_id = %s", (po_id,))


def cancel(conn, po_id: int) -> None:
    po = _lock_po(conn, po_id)
    if po["status"] not in ("draft", "sent"):
        raise ApiError(409, "po_cannot_cancel", f"Cannot cancel a purchase order that is {po['status']}", status=po["status"])
    conn.execute("UPDATE purchase_orders SET status = 'cancelled' WHERE po_id = %s", (po_id,))


def receive(conn, po_id: int, lines: list[dict]) -> None:
    """Goods receipt. qty_received is in PURCHASE units; each line becomes one StockBatch in BASE units
    (qty x purchase_unit_factor) with unit_cost = cost per purchase unit / factor. Partial receipts allowed:
    status -> partially_received until every line is fully received, then received."""
    po = _lock_po(conn, po_id)
    if po["status"] not in ("sent", "partially_received"):
        raise ApiError(409, "po_cannot_receive", f"Cannot receive goods on a purchase order that is {po['status']}", status=po["status"])
    if not lines:
        raise ApiError(422, "po_no_receive_lines", "No lines to receive")
    if len({l["line_no"] for l in lines}) != len(lines):
        raise ApiError(422, "po_duplicate_line", "Duplicate line_no")
    for l in lines:
        row = conn.execute(
            "SELECT l.*, i.purchase_unit_factor AS factor FROM purchase_order_lines l JOIN ingredients i USING (ingredient_id) "
            "WHERE l.po_id = %s AND l.line_no = %s FOR UPDATE OF l", (po_id, l["line_no"])).fetchone()
        if row is None:
            raise ApiError(404, "po_line_not_found", f"Line {l['line_no']} not found", line=l["line_no"])
        qty = dec(l["qty_received"])
        if qty <= 0:
            raise ApiError(422, "quantity_positive", "qty_received must be positive")
        if row["qty_received"] + qty > row["qty_purchase_units"]:
            left = row["qty_purchase_units"] - row["qty_received"]
            raise ApiError(409, "po_line_over_receipt", f"Line {l['line_no']}: only {left} purchase units still outstanding",
                           line=l["line_no"], left=str(left))
        cost_pu = dec(l["unit_cost_per_purchase_unit"]) if l.get("unit_cost_per_purchase_unit") is not None \
            else row["unit_cost_per_purchase_unit"]
        base_qty = qty * row["factor"]
        unit_cost = (cost_pu / row["factor"]).quantize(D("0.0001"))
        try:
            conn.execute(
                "INSERT INTO stock_batches (ingredient_id, received_qty, expires_on, unit_cost, po_id) VALUES (%s,%s,%s,%s,%s)",
                (row["ingredient_id"], base_qty, l["expires_on"], unit_cost, po_id))
        except Exception as e:
            import psycopg.errors as pge
            if isinstance(e, pge.CheckViolation):
                raise ApiError(422, "expiry_before_receipt", "Expiry date is before the receipt date") from None
            raise
        conn.execute("UPDATE purchase_order_lines SET qty_received = qty_received + %s WHERE po_id = %s AND line_no = %s",
                     (qty, po_id, l["line_no"]))
    done = conn.execute("SELECT bool_and(qty_received = qty_purchase_units) AS done FROM purchase_order_lines WHERE po_id = %s",
                        (po_id,)).fetchone()["done"]
    conn.execute("UPDATE purchase_orders SET status = %s WHERE po_id = %s", ("received" if done else "partially_received", po_id))


# ------------------------------------------------------------------------------------ reorder suggestions
def reorder_suggestions(conn, history_days: int = 14, lead_days: int = 3) -> list[dict]:
    """Low-stock ingredients with: suggested (base units) = avg daily consumption over `history_days` x `lead_days`
    - available; if that is <= 0 the item is refilled to 2 x low_level. Converted to whole purchase units."""
    rows = conn.execute(
        "SELECT sb.ingredient_id, sb.name, sb.unit, sb.available, sb.low_level, i.purchase_unit, i.purchase_unit_factor AS factor, "
        "i.default_supplier_id, ic.unit_cost, COALESCE(u.used, 0) AS used "
        "FROM stock_balance sb JOIN ingredients i USING (ingredient_id) JOIN ingredient_cost ic USING (ingredient_id) "
        "LEFT JOIN (SELECT b.ingredient_id, -SUM(m.on_hand_delta) AS used FROM stock_movements m JOIN stock_batches b USING (batch_id) "
        "           WHERE m.reason = 'consume' AND m.created_at > now() - make_interval(days => %s) GROUP BY b.ingredient_id) u "
        "USING (ingredient_id) WHERE sb.is_low ORDER BY sb.name", (history_days,)).fetchall()
    out = []
    for r in rows:
        avg = r["used"] / history_days
        need = avg * lead_days - r["available"]
        if need <= 0:
            need = r["low_level"] * 2 - r["available"]
        if need <= 0:
            continue
        pu = (need / r["factor"]).to_integral_value(rounding=ROUND_CEILING) or D(1)
        out.append({**r, "avg_daily_use": avg.quantize(D("0.001")), "suggested_base_qty": need.quantize(D("0.001")),
                    "qty_purchase_units": pu,
                    "unit_cost_per_purchase_unit": ((r["unit_cost"] or 0) * r["factor"]).quantize(D("0.01"))})
    return out


def create_from_suggestions(conn, history_days: int = 14, lead_days: int = 3) -> dict:
    sugg = reorder_suggestions(conn, history_days, lead_days)
    on_order = {r["ingredient_id"] for r in conn.execute(
        "SELECT DISTINCT l.ingredient_id FROM purchase_order_lines l JOIN purchase_orders p USING (po_id) "
        "WHERE p.status IN ('draft','sent','partially_received')").fetchall()}
    by_sup: dict[int, list] = {}
    no_sup, already = [], []
    for s in sugg:
        if s["ingredient_id"] in on_order:
            already.append(s["name"])
        elif s["default_supplier_id"] is None:
            no_sup.append(s["name"])
        else:
            by_sup.setdefault(s["default_supplier_id"], []).append(s)
    created = []
    for sup, items in sorted(by_sup.items()):
        po_id = conn.execute("INSERT INTO purchase_orders (supplier_id, expected_on, note) VALUES (%s,%s,%s) RETURNING po_id",
                             (sup, date.today() + timedelta(days=lead_days), "Auto-generated from reorder suggestions")
                             ).fetchone()["po_id"]
        set_lines(conn, po_id, [{"ingredient_id": i["ingredient_id"], "qty_purchase_units": i["qty_purchase_units"],
                                 "unit_cost_per_purchase_unit": i["unit_cost_per_purchase_unit"]} for i in items])
        created.append(po_detail(conn, po_id))
    return {"created": created, "skipped_no_supplier": no_sup, "skipped_already_ordered": already}


# ---------------------------------------------------------------------------------------------- stock counts
def count_detail(conn, count_id: int) -> dict:
    c = conn.execute("SELECT c.count_id AS id, c.status, c.created_at, c.applied_at, c.created_by, u.name AS created_by_name "
                     "FROM stock_counts c LEFT JOIN users u ON u.user_id = c.created_by WHERE c.count_id = %s", (count_id,)).fetchone()
    if c is None:
        raise ApiError(404, "count_not_found", "Stock count not found")
    lines = conn.execute(
        "SELECT l.ingredient_id, i.name AS ingredient_name, i.unit, l.expected_qty, l.counted_qty, l.applied_delta, "
        "l.unit_cost AS applied_unit_cost, ic.unit_cost AS current_unit_cost "
        "FROM stock_count_lines l JOIN ingredients i USING (ingredient_id) JOIN ingredient_cost ic USING (ingredient_id) "
        "WHERE l.count_id = %s ORDER BY i.name", (count_id,)).fetchall()
    localize(conn, lines, "ingredient", id_key="ingredient_id", out_key={"name": "ingredient_name"})
    shrink = surplus = D(0)
    for l in lines:
        if c["status"] == "applied":
            var = l["applied_delta"]
            cost = l["applied_unit_cost"]
        else:
            var = None if l["counted_qty"] is None else l["counted_qty"] - l["expected_qty"]
            cost = l["current_unit_cost"]
        l["variance"] = var
        l["value"] = None if var is None else (var * (cost or 0)).quantize(D("0.01"))
        if l["value"] is not None:
            if l["value"] < 0:
                shrink += l["value"]
            else:
                surplus += l["value"]
        del l["applied_delta"], l["applied_unit_cost"], l["current_unit_cost"]
    c.update(lines=lines, shrink_value=shrink, surplus_value=surplus, total_variance_value=shrink + surplus)
    return c


def create_count(conn, user_id: int | None, ingredient_ids: list[int] | None) -> int:
    where, params = "", ()
    if ingredient_ids:
        where, params = "WHERE ingredient_id = ANY(%s)", (ingredient_ids,)
    rows = conn.execute(f"SELECT ingredient_id, on_hand FROM stock_balance {where} ORDER BY ingredient_id", params).fetchall()
    if not rows:
        raise ApiError(422, "count_no_ingredients", "No matching ingredients")
    if ingredient_ids and len(rows) != len(set(ingredient_ids)):
        raise ApiError(422, "unknown_ingredient", "Unknown ingredient in selection")
    cid = conn.execute("INSERT INTO stock_counts (created_by) VALUES (%s) RETURNING count_id", (user_id,)).fetchone()["count_id"]
    with conn.cursor() as cur:
        cur.executemany("INSERT INTO stock_count_lines (count_id, ingredient_id, expected_qty) VALUES (%s,%s,%s)",
                        [(cid, r["ingredient_id"], r["on_hand"]) for r in rows])
    return cid


def set_count_lines(conn, count_id: int, lines: list[dict]) -> None:
    c = conn.execute("SELECT status FROM stock_counts WHERE count_id = %s FOR UPDATE", (count_id,)).fetchone()
    if c is None:
        raise ApiError(404, "count_not_found", "Stock count not found")
    if c["status"] != "open":
        raise ApiError(409, "count_already_applied", "This stock count is already applied")
    for l in lines:
        n = conn.execute("UPDATE stock_count_lines SET counted_qty = %s WHERE count_id = %s AND ingredient_id = %s",
                         (None if l["counted_qty"] is None else dec(l["counted_qty"]), count_id, l["ingredient_id"])).rowcount
        if not n:
            raise ApiError(422, "count_ingredient_not_in_count", f"Ingredient #{l['ingredient_id']} is not part of this count",
                           ingredient_id=l["ingredient_id"])


def apply_count(conn, count_id: int) -> None:
    """For every counted line: delta = counted - usable on-hand NOW. Decreases are taken FEFO (earliest expiry first) from batches'
    unreserved stock; increases go to the newest usable batch (a fresh 7-day batch if the ingredient has none).
    One 'adjust' movement per touched batch. All-or-nothing."""
    c = conn.execute("SELECT status FROM stock_counts WHERE count_id = %s FOR UPDATE", (count_id,)).fetchone()
    if c is None:
        raise ApiError(404, "count_not_found", "Stock count not found")
    if c["status"] != "open":
        raise ApiError(409, "count_already_applied", "This stock count is already applied")
    lines = conn.execute("SELECT l.ingredient_id, l.counted_qty, i.name, i.unit, ic.unit_cost FROM stock_count_lines l "
                         "JOIN ingredients i USING (ingredient_id) JOIN ingredient_cost ic USING (ingredient_id) "
                         "WHERE l.count_id = %s AND l.counted_qty IS NOT NULL ORDER BY l.ingredient_id", (count_id,)).fetchall()
    if not lines:
        raise ApiError(409, "count_nothing_counted", "Nothing has been counted yet")
    note = f"stock count #{count_id}"
    for l in lines:
        ing = l["ingredient_id"]
        stock._lock_batches(conn, [ing])
        bal = conn.execute("SELECT batch_id, expires_on, received_at, on_hand, available FROM batch_balance "
                           "WHERE ingredient_id = %s AND NOT expired", (ing,)).fetchall()
        current = sum((b["on_hand"] for b in bal), D(0))
        delta = l["counted_qty"] - current
        if delta < 0:
            try:
                alloc = allocate_fefo([(b["expires_on"], b["batch_id"], b["available"]) for b in bal], -delta)
            except InsufficientStock as e:
                raise ApiError(409, "count_reserved_stock", f"{l['name']}: cannot remove {-delta} {l['unit']}; only {e.have} is unreserved "
                                         f"(the rest is reserved for accepted orders)", ingredient=l["name"], remove=str(-delta),
                               unit=l["unit"], have=str(e.have)) from None
            for bid, q in alloc:
                conn.execute("INSERT INTO stock_movements (batch_id, on_hand_delta, reserved_delta, reason, note) "
                             "VALUES (%s,%s,0,'adjust',%s)", (bid, -q, note))
        elif delta > 0:
            if bal:
                target = max(bal, key=lambda b: (b["received_at"], b["batch_id"]))["batch_id"]
            else:
                target = conn.execute(
                    "INSERT INTO stock_batches (ingredient_id, received_qty, expires_on, unit_cost) VALUES (%s,%s,current_date + 7,%s) "
                    "RETURNING batch_id", (ing, delta, l["unit_cost"])).fetchone()["batch_id"]
                delta = None
            if delta is not None:
                conn.execute("INSERT INTO stock_movements (batch_id, on_hand_delta, reserved_delta, reason, note) "
                             "VALUES (%s,%s,0,'adjust',%s)", (target, delta, note))
            delta = l["counted_qty"] - current
        conn.execute("UPDATE stock_count_lines SET applied_delta = %s, unit_cost = %s WHERE count_id = %s AND ingredient_id = %s",
                     (delta, l["unit_cost"], count_id, ing))
    conn.execute("UPDATE stock_counts SET status = 'applied', applied_at = now() WHERE count_id = %s", (count_id,))
