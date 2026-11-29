"""Manager: ingredients, batches, waste, adjustments, movements."""
from datetime import date
from typing import Literal

import psycopg.errors as pge
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from ..errors import ApiError
from .. import auth, db
from ..i18n import FIELDS, attach_admin_translations, localize, save_translations
from ..services import stock

router = APIRouter(prefix="/admin", dependencies=[Depends(auth.require_manager)])

ING_SQL = ("SELECT sb.ingredient_id AS id, sb.name, sb.unit, sb.low_level, sb.on_hand, sb.reserved, sb.available, "
           "sb.expired_qty, sb.is_low, i.purchase_unit, i.purchase_unit_factor, i.default_supplier_id, "
           "s.name AS default_supplier_name, ic.unit_cost "
           "FROM stock_balance sb JOIN ingredients i USING (ingredient_id) "
           "JOIN ingredient_cost ic USING (ingredient_id) LEFT JOIN suppliers s ON s.supplier_id = i.default_supplier_id")
BATCH_SQL = ("SELECT bb.batch_id AS id, bb.batch_id, bb.ingredient_id, i.name AS ingredient_name, i.unit, bb.received_qty, "
             "bb.on_hand, bb.on_hand AS remaining_qty, bb.reserved, bb.available, bb.expires_on, bb.received_at, "
             "bb.expired, (bb.expires_on - current_date) AS days_left, sb2.unit_cost, sb2.po_id "
             "FROM batch_balance bb JOIN ingredients i USING (ingredient_id) JOIN stock_batches sb2 USING (batch_id)")


class IngredientIn(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    unit: Literal["g", "ml", "piece"]
    low_level: float = Field(default=0, ge=0)
    purchase_unit: str | None = Field(default=None, max_length=12)
    purchase_unit_factor: float = Field(default=1, gt=0)
    default_supplier_id: int | None = None
    translations: dict[str, dict[str, str]] | None = None      # {"uz": {"name": ...}, "ru": {...}}


def _ings(conn, where: str = "", params: tuple = ()) -> list[dict]:
    rows = conn.execute(ING_SQL + where + " ORDER BY sb.name", params).fetchall()
    attach_admin_translations(conn, rows, "ingredient")
    return localize(conn, rows, "ingredient")


@router.get("/ingredients")
def list_ingredients():
    with db.tx() as conn:
        return _ings(conn)


@router.post("/ingredients", status_code=201)
def create_ingredient(b: IngredientIn):
    try:
        with db.tx() as conn:
            iid = conn.execute("INSERT INTO ingredients (name, unit, low_level, purchase_unit, purchase_unit_factor, "
                               "default_supplier_id) VALUES (%s,%s,%s,%s,%s,%s) RETURNING ingredient_id",
                               (b.name.strip(), b.unit, b.low_level, b.purchase_unit, b.purchase_unit_factor,
                                b.default_supplier_id)).fetchone()["ingredient_id"]
            save_translations(conn, "ingredient", iid, b.translations)
            return _ings(conn, " WHERE sb.ingredient_id=%s", (iid,))[0]
    except pge.ForeignKeyViolation:
        raise ApiError(422, "unknown_supplier", "Unknown supplier")
    except pge.UniqueViolation:
        raise ApiError(409, "ingredient_exists", "An ingredient with this name already exists")


@router.put("/ingredients/{iid}")
def update_ingredient(iid: int, b: IngredientIn):
    try:
        with db.tx() as conn:
            if not conn.execute("UPDATE ingredients SET name=%s, unit=%s, low_level=%s, purchase_unit=%s, "
                                "purchase_unit_factor=%s, default_supplier_id=%s WHERE ingredient_id=%s",
                                (b.name.strip(), b.unit, b.low_level, b.purchase_unit, b.purchase_unit_factor,
                                 b.default_supplier_id, iid)).rowcount:
                raise ApiError(404, "ingredient_not_found", "Ingredient not found")
            save_translations(conn, "ingredient", iid, b.translations)
            return _ings(conn, " WHERE sb.ingredient_id=%s", (iid,))[0]
    except pge.ForeignKeyViolation:
        raise ApiError(422, "unknown_supplier", "Unknown supplier")
    except pge.UniqueViolation:
        raise ApiError(409, "ingredient_exists", "An ingredient with this name already exists")


@router.delete("/ingredients/{iid}")
def delete_ingredient(iid: int):
    try:
        with db.tx() as conn:
            n = conn.execute("DELETE FROM ingredients WHERE ingredient_id=%s", (iid,)).rowcount
            conn.execute("DELETE FROM translations WHERE entity='ingredient' AND entity_id=%s", (iid,))
    except (pge.ForeignKeyViolation, pge.RestrictViolation):
        raise ApiError(409, "ingredient_in_use", "Ingredient is used by recipes or has stock batches")
    if not n:
        raise ApiError(404, "ingredient_not_found", "Ingredient not found")
    return {"ok": True}


class BatchIn(BaseModel):
    ingredient_id: int
    received_qty: float = Field(gt=0)
    expires_on: date
    unit_cost: float | None = Field(default=None, ge=0)      # per base unit (g / ml / piece)


@router.get("/batches")
def list_batches(expiring_days: int | None = None, ingredient_id: int | None = None, include_empty: bool = False):
    where, params = [], []
    if expiring_days is not None:
        where.append("bb.expires_on <= current_date + %s AND bb.expires_on >= current_date AND bb.on_hand > 0")
        params.append(expiring_days)
    elif not include_empty:
        where.append("(bb.on_hand > 0 OR bb.expires_on >= current_date)")
    if ingredient_id is not None:
        where.append("bb.ingredient_id = %s")
        params.append(ingredient_id)
    sql = BATCH_SQL + (" WHERE " + " AND ".join(where) if where else "") + " ORDER BY bb.expires_on, bb.batch_id"
    with db.tx() as conn:
        return localize(conn, conn.execute(sql, params).fetchall(), "ingredient", id_key="ingredient_id",
                        out_key={"name": "ingredient_name"})


@router.post("/batches", status_code=201)
def receive_batch(b: BatchIn):
    try:
        with db.tx() as conn:
            bid = conn.execute("INSERT INTO stock_batches (ingredient_id, received_qty, expires_on, unit_cost) VALUES (%s,%s,%s,%s) "
                               "RETURNING batch_id", (b.ingredient_id, b.received_qty, b.expires_on, b.unit_cost)).fetchone()["batch_id"]
            return localize(conn, [conn.execute(BATCH_SQL + " WHERE bb.batch_id=%s", (bid,)).fetchone()], "ingredient",
                            id_key="ingredient_id", out_key={"name": "ingredient_name"})[0]
    except pge.ForeignKeyViolation:
        raise ApiError(422, "unknown_ingredient", "Unknown ingredient")
    except pge.CheckViolation:
        raise ApiError(422, "expiry_before_receipt", "Expiry date is before the receipt date")


class WasteIn(BaseModel):
    batch_id: int
    qty: float = Field(gt=0)
    note: str = ""


class AdjustIn(BaseModel):
    batch_id: int
    delta: float
    note: str = ""


def _run(fn, *args):
    try:
        with db.tx() as conn:
            fn(conn, *args)
            batch = conn.execute(BATCH_SQL + " WHERE bb.batch_id=%s", (args[0],)).fetchone()
            localize(conn, [batch], "ingredient", id_key="ingredient_id", out_key={"name": "ingredient_name"})
            return {"ok": True, "batch": batch}
    except LookupError as e:
        raise ApiError(404, "batch_not_found", str(e))
    except stock.StockError as e:
        raise ApiError(409, e.code, str(e), **e.params)


@router.post("/waste", status_code=201)
def waste(b: WasteIn):
    from decimal import Decimal
    return _run(stock.waste_batch, b.batch_id, Decimal(str(b.qty)), b.note)


@router.post("/adjust", status_code=201)
def adjust(b: AdjustIn):
    from decimal import Decimal
    return _run(stock.adjust_batch, b.batch_id, Decimal(str(b.delta)), b.note)


@router.get("/movements")
def movements(ingredient_id: int | None = None, limit: int = 100):
    limit = max(1, min(limit, 1000))
    sql = ("SELECT m.movement_id AS id, b.ingredient_id, i.name AS ingredient_name, m.batch_id, m.order_id, "
           "m.on_hand_delta, m.reserved_delta, m.reason, m.note, m.created_at "
           "FROM stock_movements m JOIN stock_batches b USING (batch_id) JOIN ingredients i USING (ingredient_id) ")
    params: list = []
    if ingredient_id is not None:
        sql += "WHERE b.ingredient_id = %s "
        params.append(ingredient_id)
    sql += "ORDER BY m.movement_id DESC LIMIT %s"
    params.append(limit)
    with db.tx() as conn:
        return localize(conn, conn.execute(sql, params).fetchall(), "ingredient", id_key="ingredient_id",
                        out_key={"name": "ingredient_name"})
