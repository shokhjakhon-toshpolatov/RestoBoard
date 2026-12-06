from datetime import datetime
from typing import Literal

import secrets

from fastapi import APIRouter, Depends, Header, Request
from pydantic import BaseModel, Field

from ..errors import ApiError
from .. import auth, config, db, ratelimit, state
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


def order_token(x_order_token: str | None = Header(default=None, max_length=64)) -> str | None:
    """The guest's order token travels in a header, never in the URL (URLs end up in logs, history and shared links)."""
    return x_order_token or None


def token_matches(conn, order_id: int, token: str | None) -> bool:
    if not token:
        return False
    row = conn.execute("SELECT guest_token FROM orders WHERE order_id = %s", (order_id,)).fetchone()
    return bool(row) and secrets.compare_digest(token.encode(), row["guest_token"].encode())


def _check_access(order: dict, token: str | None, user: dict | None) -> None:
    if user and user["role"] in ("kitchen", "manager"):
        return
    if user and order["user_id"] == user["user_id"]:
        return
    with db.tx() as conn:
        if token_matches(conn, order["id"], token):
            return
    raise ApiError(403, "invalid_order_token", "Invalid order token")


def require_demo_payments() -> None:
    """No payment provider is connected: the online 'pay' step is a demo that charges nothing. Off unless DEMO_PAYMENTS is on."""
    if not config.DEMO_PAYMENTS:
        raise ApiError(503, "payments_unavailable", "Online payment is not available yet. Please pay at the restaurant or to the courier.")


def public_view(o: dict, guest: bool = False) -> dict:
    v = {k: o[k] for k in ("id", "table_no", "channel", "status", "created_at", "accepted_at", "ready_at", "dispatched_at",
                              "served_at", "pickup_at", "customer_name", "customer_phone", "delivery_address",
                              "delivery_fee", "discount", "promo_code", "note", "items", "total", "paid", "payment_method", "estimated_ready_at")}
    # the delivery guest sees who is bringing the order and can call them (name + number the courier registered with)
    v["courier"] = {"name": o["courier_name"], "phone": o["courier_phone"]} if o.get("courier_id") and o["channel"] == "delivery" else None
    if guest and o["channel"] == "delivery" and o["status"] not in ("served", "cancelled"):
        v["delivery_code"] = o.get("delivery_code")      # the guest reads it out to the courier at the door
    return v


def _is_guest(o: dict, token: str | None, user: dict | None) -> bool:
    """The person who placed the order (by account or by token) - not staff who merely can open it."""
    if user and o["user_id"] == user["user_id"]:
        return True
    with db.tx() as conn:
        return token_matches(conn, o["id"], token)


@router.post("/orders", status_code=201)
def place_order(body: OrderIn, request: Request, user: dict | None = Depends(auth.current_user_optional)):
    uid = user["user_id"] if user and user["role"] == "customer" else None
    data = body.model_dump()
    data["_staff"] = bool(user and user["role"] in ("kitchen", "manager"))   # staff can key in table orders directly
    if not data["_staff"]:
        ratelimit.hit(f"order:{ratelimit.client_ip(request)}", 15, 600)      # fake-order floods from one address
        if body.payment:
            require_demo_payments()
    with db.tx() as conn:
        res = osvc.create_order(conn, data, uid)
    state.bump()
    return res


@router.get("/orders/{order_id}")
def get_order(order_id: int, token: str | None = Depends(order_token), user: dict | None = Depends(auth.current_user_optional)):
    with db.tx() as conn:
        o = osvc.get_order(conn, order_id)
    _check_access(o, token, user)
    return public_view(o, guest=_is_guest(o, token, user))


@router.post("/orders/{order_id}/cancel")
def cancel_order(order_id: int, token: str | None = Depends(order_token), user: dict | None = Depends(auth.current_user_optional)):
    with db.tx() as conn:
        o = osvc.get_order(conn, order_id)
        _check_access(o, token, user)
        osvc.cancel(conn, order_id, customer=True)
        o = osvc.get_order(conn, order_id)
    state.bump()
    return public_view(o)


@router.post("/orders/{order_id}/pay_mock")
@router.post("/orders/{order_id}/pay")
def pay_online(order_id: int, body: PayIn | None = None, token: str | None = Depends(order_token),
               user: dict | None = Depends(auth.current_user_optional)):
    """Demo 'pay now' step for online orders (no real payment provider; see require_demo_payments)."""
    require_demo_payments()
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
def reorder(order_id: int, token: str | None = Depends(order_token), user: dict | None = Depends(auth.current_user_optional)):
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
