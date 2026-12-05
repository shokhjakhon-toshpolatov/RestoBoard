from datetime import datetime
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from ..errors import ApiError
from .. import auth, db, state
from ..services import orders as osvc

router = APIRouter()


class ItemIn(BaseModel):
    menu_id: int
    qty: int = Field(gt=0, le=50)


class LocationIn(BaseModel):
    lat: float = Field(ge=-90, le=90)
    lon: float = Field(ge=-180, le=180)
    accuracy: float = Field(default=0, ge=0, le=100_000)


class OrderIn(BaseModel):
    channel: Literal["dine_in", "pickup", "delivery"] = "dine_in"
    table_no: int | None = Field(default=None, gt=0)
    customer_name: str | None = Field(default=None, max_length=80)
    customer_phone: str | None = Field(default=None, max_length=30)
    delivery_address: str | None = Field(default=None, max_length=300)
    pickup_at: datetime | None = None
    items: list[ItemIn] = Field(min_length=1, max_length=40)
    note: str = Field(default="", max_length=300)
    promo_code: str | None = Field(default=None, max_length=40)
    table_token: str | None = Field(default=None, max_length=64)   # the table's QR code (required for guests at a table)
    location: LocationIn | None = None                              # guest's position, checked against the restaurant
    payment: Literal["online_mock"] | None = None                   # pay while ordering (no real provider yet)


class PayIn(BaseModel):
    method: Literal["online_mock"] = "online_mock"


def _check_access(order: dict, token: str | None, user: dict | None) -> None:
    if user and user["role"] in ("kitchen", "manager"):
        return
    if user and order["user_id"] == user["user_id"]:
        return
    with db.tx() as conn:
        row = conn.execute("SELECT guest_token FROM orders WHERE order_id = %s", (order["id"],)).fetchone()
    if token and row and token == row["guest_token"]:
        return
    raise ApiError(403, "invalid_order_token", "Invalid order token")


def public_view(o: dict) -> dict:
    v = {k: o[k] for k in ("id", "table_no", "channel", "status", "created_at", "accepted_at", "ready_at", "dispatched_at",
                              "served_at", "pickup_at", "customer_name", "customer_phone", "delivery_address",
                              "delivery_fee", "discount", "promo_code", "note", "items", "total", "paid", "payment_method", "estimated_ready_at")}
    # the delivery guest sees who is bringing the order and can call them (name + number the courier registered with)
    v["courier"] = {"name": o["courier_name"], "phone": o["courier_phone"]} if o.get("courier_id") and o["channel"] == "delivery" else None
    return v


@router.post("/orders", status_code=201)
def place_order(body: OrderIn, user: dict | None = Depends(auth.current_user_optional)):
    uid = user["user_id"] if user and user["role"] == "customer" else None
    data = body.model_dump()
    data["_staff"] = bool(user and user["role"] in ("kitchen", "manager"))   # staff can key in table orders directly
    with db.tx() as conn:
        res = osvc.create_order(conn, data, uid)
    state.bump()
    return res


@router.get("/orders/{order_id}")
def get_order(order_id: int, token: str | None = None, user: dict | None = Depends(auth.current_user_optional)):
    with db.tx() as conn:
        o = osvc.get_order(conn, order_id)
    _check_access(o, token, user)
    return public_view(o)


@router.post("/orders/{order_id}/cancel")
def cancel_order(order_id: int, token: str | None = None, user: dict | None = Depends(auth.current_user_optional)):
    with db.tx() as conn:
        o = osvc.get_order(conn, order_id)
        _check_access(o, token, user)
        osvc.cancel(conn, order_id, customer=True)
        o = osvc.get_order(conn, order_id)
    state.bump()
    return public_view(o)


@router.post("/orders/{order_id}/pay_mock")
@router.post("/orders/{order_id}/pay")
def pay_online(order_id: int, body: PayIn | None = None, token: str | None = None,
               user: dict | None = Depends(auth.current_user_optional)):
    """Mock 'pay now' step for online orders (no real payment provider)."""
    with db.tx() as conn:
        o = osvc.get_order(conn, order_id)
        _check_access(o, token, user)
        if o["channel"] == "dine_in":
            raise ApiError(409, "online_payment_not_allowed", "Online payment is only available for pickup and delivery orders")
        osvc.pay(conn, order_id, "online_mock")
        o = osvc.get_order(conn, order_id)
    state.bump()
    return public_view(o)


@router.post("/orders/{order_id}/reorder")
def reorder(order_id: int, token: str | None = None, user: dict | None = Depends(auth.current_user_optional)):
    """Cart payload for 'order again': the order's dishes that are still on the menu and in stock."""
    with db.tx() as conn:
        o = osvc.get_order(conn, order_id)
        _check_access(o, token, user)
        qty = {}
        for it in o["items"]:
            qty[it["menu_id"]] = qty.get(it["menu_id"], 0) + it["qty"]
        info = {r["menu_id"]: r for r in conn.execute(
            "SELECT m.menu_id, m.name, m.active, ap.portions FROM menu_items m JOIN available_portions ap USING (menu_id) "
            "WHERE m.menu_id = ANY(%s)", (list(qty),)).fetchall()}
    items, unavailable = [], []
    for mid, q in qty.items():
        d = info.get(mid)
        if d is None or not d["active"] or d["portions"] <= 0:
            unavailable.append({"menu_id": mid, "name": d["name"] if d else None})
        else:
            items.append({"menu_id": mid, "qty": min(q, d["portions"], 50)})
    return {"items": items, "unavailable": unavailable}
