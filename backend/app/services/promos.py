"""Promo codes: validation and discount maths. The discount is taken off the items subtotal only (never the
delivery fee), rounded to whole so'm, and never larger than the subtotal. A code's uses are the orders that carry
it and are not cancelled, so cancelling an order frees its use again."""
from __future__ import annotations

from datetime import datetime
from decimal import ROUND_HALF_UP, Decimal
from zoneinfo import ZoneInfo

from ..errors import ApiError

TZ = ZoneInfo("Asia/Tashkent")

PROMO_SQL = """
SELECT p.promo_id AS id, p.code, p.kind, p.value, p.min_order, p.max_uses, p.starts_on, p.ends_on,
       ARRAY(SELECT c.channel FROM promo_channels c WHERE c.promo_id = p.promo_id ORDER BY c.channel) AS channels, p.active, p.once_per_customer,
       p.created_at,
       (SELECT COUNT(*) FROM orders o WHERE o.promo_id = p.promo_id AND o.status <> 'cancelled')::int AS uses,
       COALESCE((SELECT SUM(o.discount) FROM orders o WHERE o.promo_id = p.promo_id AND o.status <> 'cancelled'), 0)
           AS discount_given
FROM promo_codes p
"""


def normalize(code: str | None) -> str:
    return (code or "").strip().upper().replace(" ", "")


def discount_for(promo: dict, items_total: Decimal) -> Decimal:
    if promo["kind"] == "percent":
        d = items_total * promo["value"] / Decimal(100)
    else:
        d = promo["value"]
    return min(d, items_total).quantize(Decimal("1"), rounding=ROUND_HALF_UP)


def _used_by(conn, promo_id: int, customer: dict) -> bool:
    """Has this customer (account, phone number or table tab) already used the code on an order that is not cancelled?"""
    conds, params = [], []
    if customer.get("user_id"):
        conds.append("user_id = %s"); params.append(customer["user_id"])
    if customer.get("phone"):
        conds.append("regexp_replace(coalesce(customer_phone, ''), '\\D', '', 'g') = %s"); params.append(customer["phone"])
    if customer.get("session_id"):
        conds.append("session_id = %s"); params.append(customer["session_id"])
    if not conds:
        return False
    return conn.execute(f"SELECT 1 FROM orders WHERE promo_id = %s AND status <> 'cancelled' AND ({' OR '.join(conds)}) LIMIT 1",
                        [promo_id, *params]).fetchone() is not None


def evaluate(conn, code: str | None, channel: str, items_total: Decimal, lock: bool = False,
             customer: dict | None = None) -> tuple[dict, Decimal]:
    """Return (promo row, discount) or raise ApiError with a stable code. lock=True serialises max_uses checks
    between concurrent orders (call inside the order's transaction). `customer` = {user_id, phone, session_id} for the
    one-use-per-customer rule. A switched-off code answers exactly like an unknown one, so codes cannot be probed."""
    c = normalize(code)
    row = conn.execute("SELECT * FROM promo_codes WHERE code = %s" + (" FOR UPDATE" if lock else ""), (c,)).fetchone() if c else None
    if row is None or not row["active"]:
        raise ApiError(404, "promo_not_found", "This promo code does not exist", promo=c)
    today = datetime.now(TZ).date()
    if row["starts_on"] and today < row["starts_on"]:
        raise ApiError(422, "promo_not_started", "This promo code is not active yet", promo=c, date=row["starts_on"].isoformat())
    if row["ends_on"] and today > row["ends_on"]:
        raise ApiError(422, "promo_expired", "This promo code has expired", promo=c)
    if not conn.execute("SELECT 1 FROM promo_channels WHERE promo_id = %s AND channel = %s", (row["promo_id"], channel)).fetchone():
        raise ApiError(422, "promo_wrong_channel", "This promo code is not valid for this kind of order", promo=c)
    if row["max_uses"] is not None:
        used = conn.execute("SELECT COUNT(*) AS n FROM orders WHERE promo_id = %s AND status <> 'cancelled'",
                            (row["promo_id"],)).fetchone()["n"]
        if used >= row["max_uses"]:
            raise ApiError(422, "promo_used_up", "This promo code has been fully used", promo=c)
    if customer and row["once_per_customer"] and _used_by(conn, row["promo_id"], customer):
        raise ApiError(422, "promo_already_used", "You have already used this promo code", promo=c)
    if items_total < row["min_order"]:
        raise ApiError(422, "promo_min_order", f"This promo code needs an order of at least {row['min_order']:.0f} so'm",
                       promo=c, min=int(row["min_order"]))
    return row, discount_for(row, items_total)


def public(row: dict, discount: Decimal) -> dict:
    return {"code": row["code"], "kind": row["kind"], "value": row["value"], "min_order": row["min_order"],
            "discount": discount}
