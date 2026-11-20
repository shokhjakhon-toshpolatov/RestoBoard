"""Dine-in table tabs: customer endpoints (by table QR token) and staff endpoints."""
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from .. import auth, db, state
from ..services import sessions as ssvc

router = APIRouter()


def _tab(conn, table: dict, session: dict | None) -> dict:
    return {"table_no": table["table_no"], "label": table["label"],
            "session": ssvc.detail(conn, session) if session else None}


@router.get("/tables/{qr_token}/session")
def my_session(qr_token: str):
    with db.tx() as conn:
        t = ssvc.get_by_qr(conn, qr_token)
        return _tab(conn, t, ssvc.open_session(conn, t["table_no"], create=False))


@router.post("/tables/{qr_token}/request-bill")
def request_bill(qr_token: str):
    with db.tx() as conn:
        t = ssvc.get_by_qr(conn, qr_token)
        s = ssvc.request_bill(conn, t["table_no"])
        out = _tab(conn, t, s)
    state.bump()
    return out


@router.post("/tables/{qr_token}/call-waiter")
def call_waiter(qr_token: str):
    with db.tx() as conn:
        t = ssvc.get_by_qr(conn, qr_token)
        s = ssvc.call_waiter(conn, t["table_no"])
        out = _tab(conn, t, s)
    state.bump()
    return out


staff = APIRouter(prefix="/admin/table-sessions", dependencies=[Depends(auth.require_staff)])


class PayIn(BaseModel):
    method: Literal["cash", "card"]


@staff.get("")
def list_sessions(status: Literal["open", "bill_requested", "closed", "active"] = "active", limit: int = 100):
    where = "s.status <> 'closed'" if status == "active" else "s.status = %s"
    params = () if status == "active" else (status,)
    with db.tx() as conn:
        rows = conn.execute(
            f"SELECT s.session_id AS id, s.table_no, s.status, s.opened_at, s.closed_at, s.waiter_called_at, s.bill_requested_at, "
            f"d.label FROM table_sessions s JOIN dining_tables d USING (table_no) WHERE {where} "
            f"ORDER BY s.opened_at DESC LIMIT {max(1, min(limit, 500))}", params).fetchall()
        return [ssvc.detail(conn, r) for r in rows]


@staff.post("/{session_id}/pay")
def pay(session_id: int, body: PayIn):
    with db.tx() as conn:
        out = ssvc.pay(conn, session_id, body.method)
    state.bump()
    return out


@staff.post("/{session_id}/ack-waiter")
def ack_waiter(session_id: int):
    with db.tx() as conn:
        s = ssvc.ack_waiter(conn, session_id)
    state.bump()
    return s


router.include_router(staff)
