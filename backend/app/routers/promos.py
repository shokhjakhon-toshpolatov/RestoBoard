"""Promo codes: the public check used by the cart, and the manager's CRUD."""
from __future__ import annotations

import re
from datetime import date
from decimal import Decimal
from typing import Literal

import psycopg.errors as pge
from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field, field_validator, model_validator

from .. import auth, db, ratelimit
from ..errors import ApiError
from ..services import promos

router = APIRouter()
admin = Depends(auth.require_manager)
Channel = Literal["dine_in", "pickup", "delivery"]


class CheckItem(BaseModel):
    menu_id: int
    qty: int = Field(gt=0, le=50)


class CheckIn(BaseModel):
    code: str = Field(min_length=1, max_length=40)
    channel: Channel
    items: list[CheckItem] = Field(min_length=1, max_length=40)


@router.post("/promo/check", dependencies=[Depends(ratelimit.limit("promo-check", 20, 600))])
def check(body: CheckIn):
    """Validate a code against the cart; prices come from the menu, never from the client."""
    qty: dict[int, int] = {}
    for it in body.items:
        qty[it.menu_id] = qty.get(it.menu_id, 0) + it.qty
    with db.tx() as conn:
        rows = conn.execute("SELECT menu_id, price FROM menu_items WHERE active AND menu_id = ANY(%s)", (list(qty),)).fetchall()
        items_total = sum((r["price"] * qty[r["menu_id"]] for r in rows), Decimal(0))
        row, discount = promos.evaluate(conn, body.code, body.channel, items_total)
    return promos.public(row, discount)


class PromoIn(BaseModel):
    code: str = Field(max_length=40)
    kind: Literal["percent", "amount"]
    value: Decimal = Field(gt=0, le=Decimal("100000000"))
    min_order: Decimal = Field(default=Decimal(0), ge=0)
    max_uses: int | None = Field(default=None, gt=0)
    starts_on: date | None = None
    ends_on: date | None = None
    channels: list[Channel] = Field(default_factory=lambda: ["dine_in", "pickup", "delivery"], min_length=1)
    active: bool = True
    once_per_customer: bool = True

    @field_validator("code")
    @classmethod
    def _code(cls, v: str) -> str:
        v = promos.normalize(v)
        if not re.fullmatch(r"[A-Z0-9_-]{3,30}", v):
            raise ApiError(422, "promo_code_format", "Use 3 to 30 letters, digits, - or _")
        return v

    @model_validator(mode="after")
    def _ranges(self):
        if self.kind == "percent" and self.value > 100:
            raise ApiError(422, "promo_percent_range", "A percent discount must be between 1 and 100")
        if self.starts_on and self.ends_on and self.starts_on > self.ends_on:
            raise ApiError(422, "invalid_date_range", "The end date is before the start date")
        self.channels = sorted(set(self.channels))
        return self


def _get(conn, pid: int) -> dict:
    row = conn.execute(promos.PROMO_SQL + " WHERE p.promo_id = %s", (pid,)).fetchone()
    if row is None:
        raise ApiError(404, "promo_not_found", "Promo code not found")
    return row


@router.get("/admin/promos", dependencies=[admin])
def list_promos():
    with db.tx() as conn:
        return conn.execute(promos.PROMO_SQL + " ORDER BY p.active DESC, p.created_at DESC, p.promo_id DESC").fetchall()


def _save(conn, b: PromoIn, pid: int | None) -> int:
    vals = (b.code, b.kind, b.value, b.min_order, b.max_uses, b.starts_on, b.ends_on, b.active, b.once_per_customer)
    try:
        if pid is None:
            pid = conn.execute("INSERT INTO promo_codes (code, kind, value, min_order, max_uses, starts_on, ends_on, "
                               "active, once_per_customer) VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s) RETURNING promo_id", vals).fetchone()["promo_id"]
        else:
            _get(conn, pid)
            conn.execute("UPDATE promo_codes SET code=%s, kind=%s, value=%s, min_order=%s, max_uses=%s, starts_on=%s, ends_on=%s, "
                         "active=%s, once_per_customer=%s WHERE promo_id=%s", (*vals, pid))
        # 1NF: one row per channel the code works for
        conn.execute("DELETE FROM promo_channels WHERE promo_id = %s", (pid,))
        with conn.cursor() as cur:
            cur.executemany("INSERT INTO promo_channels (promo_id, channel) VALUES (%s, %s)", [(pid, c) for c in b.channels])
        return pid
    except pge.UniqueViolation:
        raise ApiError(409, "promo_exists", "A promo code with this name already exists", promo=b.code) from None


@router.post("/admin/promos", status_code=201, dependencies=[admin])
def create_promo(b: PromoIn):
    with db.tx() as conn:
        return _get(conn, _save(conn, b, None))


@router.put("/admin/promos/{pid}", dependencies=[admin])
def update_promo(pid: int, b: PromoIn):
    with db.tx() as conn:
        return _get(conn, _save(conn, b, pid))


@router.delete("/admin/promos/{pid}", status_code=204, dependencies=[admin])
def delete_promo(pid: int):
    with db.tx() as conn:
        _get(conn, pid)
        if conn.execute("SELECT 1 FROM orders WHERE promo_id = %s LIMIT 1", (pid,)).fetchone():
            raise ApiError(409, "promo_in_use", "This code is on past orders, so it can only be switched off")
        conn.execute("DELETE FROM promo_codes WHERE promo_id = %s", (pid,))
