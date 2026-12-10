"""The waiter's app: calls from tables, dine-in orders to carry out, and the tables they look after.

A table can belong to one waiter (dining_tables.waiter_id), taken in the app at the start of a shift. A call or a ready
order from a waiter's own table is theirs; a table nobody has taken is open to every waiter. The manager can still do
all of this from the dashboard."""
from typing import Literal

from fastapi import APIRouter, Depends
from pydantic import BaseModel

from .. import auth, db, state
from ..errors import ApiError
from ..services import orders as osvc
from ..services import sessions as ssvc
from .orders import public_view

router = APIRouter(prefix="/waiter", dependencies=[Depends(auth.require_waiter)])


class PayIn(BaseModel):
    method: Literal["cash", "card"]


def _table(conn, table_no: int, lock: bool = False) -> dict:
    t = conn.execute("SELECT table_no, label, waiter_id FROM dining_tables WHERE table_no = %s" + (" FOR UPDATE" if lock else ""),
                     (table_no,)).fetchone()
    if t is None:
        raise ApiError(404, "table_not_found", "Table not found")
    return t


def _mine_or_open(t: dict, user: dict) -> None:
    """A waiter acts on their own tables and on tables nobody has taken, never on a colleague's."""
    if t["waiter_id"] not in (None, user["user_id"]):
        raise ApiError(403, "not_your_table", "Another waiter looks after this table")


def _session_table(conn, session_id: int) -> dict:
    s = conn.execute("SELECT table_no FROM table_sessions WHERE session_id = %s AND status <> 'closed'", (session_id,)).fetchone()
    if s is None:
        raise ApiError(404, "session_not_found", "Open table session not found")
    return _table(conn, s["table_no"])


@router.get("/board")
def board(user: dict = Depends(auth.current_user)):
    me = user["user_id"]
    with db.tx() as conn:
        tables = conn.execute(
            "SELECT d.table_no, d.label, d.waiter_id, w.name AS waiter_name, s.session_id, s.status, s.opened_at, s.waiter_called_at, "
            "s.bill_requested_at FROM dining_tables d LEFT JOIN users w ON w.user_id = d.waiter_id "
            "LEFT JOIN table_sessions s ON s.table_no = d.table_no AND s.status <> 'closed' ORDER BY d.table_no").fetchall()
        mine_or_open = {t["table_no"] for t in tables if t["waiter_id"] in (None, me)}
        calls, out_tables = [], []
        for t in tables:
            sess = None
            if t["session_id"]:
                sess = ssvc.detail(conn, {"id": t["session_id"], "table_no": t["table_no"], "status": t["status"], "opened_at": t["opened_at"],
                                          "closed_at": None, "waiter_called_at": t["waiter_called_at"], "bill_requested_at": t["bill_requested_at"]})
            row = {"table_no": t["table_no"], "label": t["label"], "mine": t["waiter_id"] == me, "taken_by": t["waiter_name"] if t["waiter_id"] not in (None, me) else None,
                   "session": sess}
            out_tables.append(row)
            if t["table_no"] in mine_or_open and t["session_id"]:
                if t["waiter_called_at"]:
                    calls.append({"kind": "waiter", "session_id": t["session_id"], "table_no": t["table_no"], "label": t["label"],
                                  "at": t["waiter_called_at"], "mine": row["mine"]})
                if t["status"] == "bill_requested":
                    calls.append({"kind": "bill", "session_id": t["session_id"], "table_no": t["table_no"], "label": t["label"],
                                  "at": t["bill_requested_at"], "mine": row["mine"], "total": sess["unpaid_total"] if sess else 0})
        ready = osvc.fetch_orders(conn, "o.channel = 'dine_in' AND o.status = 'ready' AND o.table_no = ANY(%s)",
                                  (list(mine_or_open),), order_by="o.ready_at NULLS LAST, o.order_id") if mine_or_open else []
    calls.sort(key=lambda c: c["at"])
    return {"me": {"id": me, "name": user["name"]}, "calls": calls, "serve": [public_view(o) for o in ready], "tables": out_tables}


@router.post("/tables/{table_no}/take")
def take(table_no: int, user: dict = Depends(auth.current_user)):
    with db.tx() as conn:
        _mine_or_open(_table(conn, table_no, lock=True), user)
        conn.execute("UPDATE dining_tables SET waiter_id = %s WHERE table_no = %s", (user["user_id"], table_no))
    state.bump()
    return {"ok": True}


@router.post("/tables/{table_no}/release")
def release(table_no: int, user: dict = Depends(auth.current_user)):
    with db.tx() as conn:
        t = _table(conn, table_no, lock=True)
        if t["waiter_id"] != user["user_id"]:
            raise ApiError(409, "not_your_table", "This is not your table")
        conn.execute("UPDATE dining_tables SET waiter_id = NULL WHERE table_no = %s", (table_no,))
    state.bump()
    return {"ok": True}


@router.post("/calls/{session_id}/ack")
def ack(session_id: int, user: dict = Depends(auth.current_user)):
    with db.tx() as conn:
        _mine_or_open(_session_table(conn, session_id), user)
        s = ssvc.ack_waiter(conn, session_id)
    state.bump()
    return s


@router.post("/sessions/{session_id}/pay")
def pay(session_id: int, body: PayIn, user: dict = Depends(auth.current_user)):
    with db.tx() as conn:
        _mine_or_open(_session_table(conn, session_id), user)
        out = ssvc.pay(conn, session_id, body.method)
    state.bump()
    return out


@router.post("/orders/{order_id}/served")
def served(order_id: int, user: dict = Depends(auth.current_user)):
    with db.tx() as conn:
        o = conn.execute("SELECT channel, table_no FROM orders WHERE order_id = %s", (order_id,)).fetchone()
        if o is None or o["channel"] != "dine_in" or o["table_no"] is None:
            raise ApiError(404, "order_not_found", "Dine-in order not found")
        _mine_or_open(_table(conn, o["table_no"]), user)
        osvc.served(conn, order_id)
    state.bump()
    return {"ok": True}
