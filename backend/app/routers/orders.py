from datetime import datetime
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from .. import auth, db, state
from ..services import orders as osvc

router = APIRouter()


class ItemIn(BaseModel):
    menu_id: int
    qty: int = Field(gt=0, le=50)


class OrderIn(BaseModel):
    channel: Literal["dine_in", "pickup", "delivery"] = "dine_in"
    table_no: int | None = Field(default=None, gt=0)
    customer_name: str | None = Field(default=None, max_length=80)
    customer_phone: str | None = Field(default=None, max_length=30)
    delivery_address: str | None = Field(default=None, max_length=300)
    pickup_at: datetime | None = None
    items: list[ItemIn] = Field(min_length=1, max_length=40)
    note: str = Field(default="", max_length=300)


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
    raise HTTPException(403, "Invalid order token")


def public_view(o: dict) -> dict:
    return {k: o[k] for k in ("id", "table_no", "channel", "status", "created_at", "accepted_at", "ready_at",
                              "served_at", "pickup_at", "customer_name", "customer_phone", "delivery_address",
                              "delivery_fee", "note", "items", "total", "paid", "payment_method")}


@router.post("/orders", status_code=201)
def place_order(body: OrderIn, user: dict | None = Depends(auth.current_user_optional)):
    uid = user["user_id"] if user and user["role"] == "customer" else None
    with db.tx() as conn:
        res = osvc.create_order(conn, body.model_dump(), uid)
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
            raise HTTPException(409, "Online payment is only available for pickup and delivery orders")
        osvc.pay(conn, order_id, "online_mock")
        o = osvc.get_order(conn, order_id)
    state.bump()
    return public_view(o)
