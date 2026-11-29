"""Manager: suppliers, purchase orders, stock counts."""
from datetime import date
from typing import Literal

import psycopg.errors as pge
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from ..errors import ApiError
from .. import auth, db
from ..services import purchasing as psvc

router = APIRouter(prefix="/admin")
mgr = Depends(auth.require_manager)

# ----------------------------------------------------------------------------------------------- suppliers
SUP_SQL = "SELECT supplier_id AS id, name, phone, email, notes FROM suppliers"


class SupplierIn(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    phone: str | None = Field(default=None, max_length=40)
    email: str | None = Field(default=None, max_length=120)
    notes: str = ""


@router.get("/suppliers", dependencies=[mgr])
def list_suppliers():
    with db.tx() as conn:
        return conn.execute(SUP_SQL + " ORDER BY name").fetchall()


@router.post("/suppliers", status_code=201, dependencies=[mgr])
def create_supplier(b: SupplierIn):
    try:
        with db.tx() as conn:
            return conn.execute("INSERT INTO suppliers (name, phone, email, notes) VALUES (%s,%s,%s,%s) "
                                "RETURNING supplier_id AS id, name, phone, email, notes",
                                (b.name.strip(), b.phone, b.email, b.notes)).fetchone()
    except pge.UniqueViolation:
        raise ApiError(409, "supplier_exists", "A supplier with this name already exists")


@router.get("/suppliers/{sid}", dependencies=[mgr])
def get_supplier(sid: int):
    with db.tx() as conn:
        row = conn.execute(SUP_SQL + " WHERE supplier_id = %s", (sid,)).fetchone()
    if row is None:
        raise ApiError(404, "supplier_not_found", "Supplier not found")
    return row


@router.put("/suppliers/{sid}", dependencies=[mgr])
def update_supplier(sid: int, b: SupplierIn):
    try:
        with db.tx() as conn:
            row = conn.execute("UPDATE suppliers SET name=%s, phone=%s, email=%s, notes=%s WHERE supplier_id=%s "
                               "RETURNING supplier_id AS id, name, phone, email, notes",
                               (b.name.strip(), b.phone, b.email, b.notes, sid)).fetchone()
    except pge.UniqueViolation:
        raise ApiError(409, "supplier_exists", "A supplier with this name already exists")
    if row is None:
        raise ApiError(404, "supplier_not_found", "Supplier not found")
    return row


@router.delete("/suppliers/{sid}", dependencies=[mgr])
def delete_supplier(sid: int):
    try:
        with db.tx() as conn:
            n = conn.execute("DELETE FROM suppliers WHERE supplier_id = %s", (sid,)).rowcount
    except (pge.ForeignKeyViolation, pge.RestrictViolation):
        raise ApiError(409, "supplier_has_orders", "Supplier has purchase orders")
    if not n:
        raise ApiError(404, "supplier_not_found", "Supplier not found")
    return {"ok": True}


# ------------------------------------------------------------------------------------------ purchase orders
class POLineIn(BaseModel):
    ingredient_id: int
    qty_purchase_units: float = Field(gt=0)
    unit_cost_per_purchase_unit: float = Field(default=0, ge=0)


class POIn(BaseModel):
    supplier_id: int
    expected_on: date | None = None
    note: str = ""
    lines: list[POLineIn] = Field(default_factory=list)


class POUpdate(BaseModel):
    supplier_id: int | None = None
    expected_on: date | None = None
    note: str | None = None
    lines: list[POLineIn] | None = None


class SuggestIn(BaseModel):
    history_days: int = Field(default=14, ge=1, le=365)
    lead_days: int = Field(default=3, ge=1, le=60)


class ReceiveLine(BaseModel):
    line_no: int
    qty_received: float = Field(gt=0)                       # purchase units
    expires_on: date
    unit_cost_per_purchase_unit: float | None = Field(default=None, ge=0)   # override if the invoice differs


class ReceiveIn(BaseModel):
    lines: list[ReceiveLine] = Field(min_length=1)


@router.get("/purchase-orders", dependencies=[mgr])
def list_pos(status: Literal["draft", "sent", "partially_received", "received", "cancelled"] | None = None,
             supplier_id: int | None = None):
    where, params = [], []
    if status:
        where.append("po.status = %s"); params.append(status)
    if supplier_id:
        where.append("po.supplier_id = %s"); params.append(supplier_id)
    with db.tx() as conn:
        return conn.execute(psvc.PO_HEAD + (" WHERE " + " AND ".join(where) if where else "") +
                            " ORDER BY po.created_at DESC, po.po_id DESC", params).fetchall()


@router.post("/purchase-orders", status_code=201, dependencies=[mgr])
def create_po(b: POIn):
    try:
        with db.tx() as conn:
            po_id = conn.execute("INSERT INTO purchase_orders (supplier_id, expected_on, note) VALUES (%s,%s,%s) RETURNING po_id",
                                 (b.supplier_id, b.expected_on, b.note)).fetchone()["po_id"]
            psvc.set_lines(conn, po_id, [l.model_dump() for l in b.lines])
            return psvc.po_detail(conn, po_id)
    except pge.ForeignKeyViolation:
        raise ApiError(422, "unknown_supplier", "Unknown supplier")


@router.post("/purchase-orders/from-suggestions", status_code=201, dependencies=[mgr])
def from_suggestions(b: SuggestIn | None = None):
    b = b or SuggestIn()
    with db.tx() as conn:
        return psvc.create_from_suggestions(conn, b.history_days, b.lead_days)


@router.get("/purchase-orders/{po_id}", dependencies=[mgr])
def get_po(po_id: int):
    with db.tx() as conn:
        return psvc.po_detail(conn, po_id)


@router.put("/purchase-orders/{po_id}", dependencies=[mgr])
def update_po(po_id: int, b: POUpdate):
    try:
        with db.tx() as conn:
            po = psvc._lock_po(conn, po_id)
            if po["status"] != "draft":
                raise ApiError(409, "po_not_draft", "Only draft purchase orders can be edited")
            fields = b.model_dump(exclude_unset=True, exclude={"lines"})
            if fields.get("supplier_id") is None:
                fields.pop("supplier_id", None)
            if fields.get("note") is None:
                fields.pop("note", None)
            if fields:
                conn.execute("UPDATE purchase_orders SET " + ", ".join(f"{k} = %s" for k in fields) + " WHERE po_id = %s",
                             (*fields.values(), po_id))
            if b.lines is not None:
                psvc.set_lines(conn, po_id, [l.model_dump() for l in b.lines])
            return psvc.po_detail(conn, po_id)
    except pge.ForeignKeyViolation:
        raise ApiError(422, "unknown_supplier", "Unknown supplier")


@router.delete("/purchase-orders/{po_id}", dependencies=[mgr])
def delete_po(po_id: int):
    with db.tx() as conn:
        po = psvc._lock_po(conn, po_id)
        if po["status"] not in ("draft", "cancelled"):
            raise ApiError(409, "po_cannot_delete", "Only draft or cancelled purchase orders can be deleted")
        conn.execute("DELETE FROM purchase_orders WHERE po_id = %s", (po_id,))
    return {"ok": True}


@router.post("/purchase-orders/{po_id}/send", dependencies=[mgr])
def send_po(po_id: int):
    with db.tx() as conn:
        psvc.send(conn, po_id)
        return psvc.po_detail(conn, po_id)


@router.post("/purchase-orders/{po_id}/cancel", dependencies=[mgr])
def cancel_po(po_id: int):
    with db.tx() as conn:
        psvc.cancel(conn, po_id)
        return psvc.po_detail(conn, po_id)


@router.post("/purchase-orders/{po_id}/receive", dependencies=[mgr])
def receive_po(po_id: int, b: ReceiveIn):
    with db.tx() as conn:
        psvc.receive(conn, po_id, [l.model_dump() for l in b.lines])
        return psvc.po_detail(conn, po_id)


# ------------------------------------------------------------------------------------------------ stock counts
class CountIn(BaseModel):
    ingredient_ids: list[int] | None = None


class CountLine(BaseModel):
    ingredient_id: int
    counted_qty: float | None = Field(ge=0)


class CountLines(BaseModel):
    lines: list[CountLine]


@router.get("/stock-counts")
def list_counts(_: dict = Depends(auth.require_manager)):
    with db.tx() as conn:
        return conn.execute(
            "SELECT c.count_id AS id, c.status, c.created_at, c.applied_at, u.name AS created_by_name, "
            "(SELECT COUNT(*) FROM stock_count_lines WHERE count_id = c.count_id)::int AS line_count, "
            "(SELECT COUNT(counted_qty) FROM stock_count_lines WHERE count_id = c.count_id)::int AS counted_count "
            "FROM stock_counts c LEFT JOIN users u ON u.user_id = c.created_by ORDER BY c.count_id DESC").fetchall()


@router.post("/stock-counts", status_code=201)
def create_count(b: CountIn | None = None, user: dict = Depends(auth.require_manager)):
    with db.tx() as conn:
        cid = psvc.create_count(conn, user["user_id"], b.ingredient_ids if b else None)
        return psvc.count_detail(conn, cid)


@router.get("/stock-counts/{cid}", dependencies=[mgr])
def get_count(cid: int):
    with db.tx() as conn:
        return psvc.count_detail(conn, cid)


@router.put("/stock-counts/{cid}/lines", dependencies=[mgr])
def put_count_lines(cid: int, b: CountLines):
    with db.tx() as conn:
        psvc.set_count_lines(conn, cid, [l.model_dump() for l in b.lines])
        return psvc.count_detail(conn, cid)


@router.post("/stock-counts/{cid}/apply", dependencies=[mgr])
def apply_count(cid: int):
    with db.tx() as conn:
        psvc.apply_count(conn, cid)
        return psvc.count_detail(conn, cid)
