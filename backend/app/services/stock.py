"""Stock ledger operations. Every function takes a connection that is ALREADY inside a
transaction (db.tx()) and relies on row locks:

 * batches of the affected ingredients are locked with SELECT ... FOR UPDATE (always in
   batch_id order, so concurrent transactions cannot deadlock) BEFORE balances are read;
   under READ COMMITTED the balance read that follows is a new statement and therefore sees
   everything committed by the transaction that held the lock before us.
 * hence two concurrent reservations of the last portion serialise: exactly one succeeds,
   the other raises StockError (-> HTTP 409).

Movements work like a bank card payment: reserve when the order is placed (a hold: reserved +q),
consume when cooking starts (the charge: on_hand -q, reserved -q), release on cancel (hold dropped: reserved -q).
"""
from __future__ import annotations

from decimal import Decimal

from ..dsa.fefo import InsufficientStock, allocate_fefo


class StockError(Exception):
    """Business-rule failure (maps to HTTP 409). `code` + `params` are the stable machine-readable form."""

    def __init__(self, message: str, code: str = "stock_error", **params):
        super().__init__(message)
        self.code = code
        self.params = params


def _lock_batches(conn, ingredient_ids: list[int], usable_only: bool = True) -> list[int]:
    rows = conn.execute(
        "SELECT batch_id FROM stock_batches WHERE ingredient_id = ANY(%s) "
        + ("AND expires_on >= current_date " if usable_only else "")
        + "ORDER BY batch_id FOR UPDATE", (ingredient_ids,)).fetchall()
    return [r["batch_id"] for r in rows]


def order_requirements(conn, order_id: int) -> list[dict]:
    return conn.execute(
        "SELECT ri.ingredient_id, i.name, i.unit, SUM(oi.qty * ri.qty) AS need "
        "FROM order_items oi JOIN recipe_ingredients ri USING (menu_id) "
        "JOIN ingredients i USING (ingredient_id) WHERE oi.order_id = %s "
        "GROUP BY ri.ingredient_id, i.name, i.unit ORDER BY ri.ingredient_id", (order_id,)).fetchall()


def _fmt(q) -> str:
    return format(Decimal(q).normalize(), "f")


def reserve_order(conn, order_id: int) -> None:
    """Reserve stock for all lines FEFO (earliest expiry first, sorted). All-or-nothing: raises StockError and the caller
    rolls the transaction back."""
    reqs = order_requirements(conn, order_id)
    if not reqs:
        return
    ing_ids = [r["ingredient_id"] for r in reqs]
    locked = _lock_batches(conn, ing_ids)
    bal = conn.execute(
        "SELECT batch_id, ingredient_id, expires_on, available FROM batch_balance "
        "WHERE batch_id = ANY(%s)", (locked,)).fetchall()
    by_ing: dict[int, list[tuple]] = {}
    for b in bal:
        by_ing.setdefault(b["ingredient_id"], []).append((b["expires_on"], b["batch_id"], b["available"]))
    moves: list[tuple] = []
    for r in reqs:
        batches = by_ing.get(r["ingredient_id"], [])
        try:
            alloc = allocate_fefo(batches, r["need"])
        except InsufficientStock as e:
            raise StockError(f"Not enough {r['name']}: need {_fmt(e.need)} {r['unit']}, "
                             f"available {_fmt(e.have)} {r['unit']}", "insufficient_stock", ingredient=r["name"],
                             ingredient_id=r["ingredient_id"], need=_fmt(e.need), have=_fmt(e.have), unit=r["unit"]) from None
        moves.extend((bid, order_id, q) for bid, q in alloc)
    with conn.cursor() as cur:
        cur.executemany(
            "INSERT INTO stock_movements (batch_id, order_id, on_hand_delta, reserved_delta, reason) "
            "VALUES (%s, %s, 0, %s, 'reserve')", moves)


def _order_reservations(conn, order_id: int) -> list[dict]:
    rows = conn.execute("SELECT batch_id FROM stock_movements WHERE order_id = %s GROUP BY batch_id "
                        "HAVING SUM(reserved_delta) > 0 ORDER BY batch_id", (order_id,)).fetchall()
    ids = [r["batch_id"] for r in rows]
    if not ids:
        return []
    conn.execute("SELECT 1 FROM stock_batches WHERE batch_id = ANY(%s) ORDER BY batch_id FOR UPDATE", (ids,)).fetchall()
    return conn.execute("SELECT batch_id, SUM(reserved_delta) AS qty FROM stock_movements "
                        "WHERE order_id = %s GROUP BY batch_id HAVING SUM(reserved_delta) > 0 "
                        "ORDER BY batch_id", (order_id,)).fetchall()


def consume_order(conn, order_id: int) -> None:
    """Turn the order's reservations into real consumption (start preparing)."""
    res = _order_reservations(conn, order_id)
    with conn.cursor() as cur:
        cur.executemany(
            "INSERT INTO stock_movements (batch_id, order_id, on_hand_delta, reserved_delta, reason) "
            "VALUES (%s, %s, %s, %s, 'consume')",
            [(r["batch_id"], order_id, -r["qty"], -r["qty"]) for r in res])


def has_reservation(conn, order_id: int) -> bool:
    return conn.execute("SELECT 1 FROM stock_movements WHERE order_id = %s AND reason = 'reserve' LIMIT 1",
                        (order_id,)).fetchone() is not None


def release_order(conn, order_id: int) -> bool:
    """Give a cancelled order's reservation back. Returns True if there was anything to give back."""
    res = _order_reservations(conn, order_id)
    if not res:
        return False
    with conn.cursor() as cur:
        cur.executemany(
            "INSERT INTO stock_movements (batch_id, order_id, on_hand_delta, reserved_delta, reason) "
            "VALUES (%s, %s, 0, %s, 'release')",
            [(r["batch_id"], order_id, -r["qty"]) for r in res])
    return True


def _lock_one_batch(conn, batch_id: int) -> dict:
    row = conn.execute("SELECT batch_id, ingredient_id FROM stock_batches WHERE batch_id = %s FOR UPDATE",
                       (batch_id,)).fetchone()
    if row is None:
        raise LookupError("Batch not found")
    return conn.execute("SELECT * FROM batch_balance WHERE batch_id = %s", (batch_id,)).fetchone()


def waste_batch(conn, batch_id: int, qty, note: str = "") -> None:
    """Write off qty from a batch (works on expired batches too). Cannot waste reserved stock."""
    bal = _lock_one_batch(conn, batch_id)
    if qty <= 0:
        raise StockError("Quantity must be positive", "quantity_positive")
    if qty > bal["available"]:
        raise StockError(f"Only {_fmt(bal['available'])} unreserved in this batch", "batch_unreserved_only", available=_fmt(bal["available"]))
    conn.execute("INSERT INTO stock_movements (batch_id, on_hand_delta, reserved_delta, reason, note) "
                 "VALUES (%s, %s, 0, 'waste', %s)", (batch_id, -qty, note))


def adjust_batch(conn, batch_id: int, delta, note: str = "") -> None:
    """Stock-take correction: signed change of on-hand. Keeps 0 <= reserved <= on_hand."""
    bal = _lock_one_batch(conn, batch_id)
    if delta == 0:
        raise StockError("Adjustment must be non-zero", "adjustment_no_change")
    if bal["on_hand"] + delta < bal["reserved"] or bal["on_hand"] + delta < 0:
        raise StockError("Adjustment would drop on-hand below reserved stock", "adjustment_below_reserved")
    conn.execute("INSERT INTO stock_movements (batch_id, on_hand_delta, reserved_delta, reason, note) "
                 "VALUES (%s, %s, 0, 'adjust', %s)", (batch_id, delta, note))
