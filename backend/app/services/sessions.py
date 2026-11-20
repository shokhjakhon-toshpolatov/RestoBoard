"""Dine-in table tabs. A table has at most one running session (open | bill_requested); every dine-in order is
attached to it (created on first order). Closed by paying the whole tab."""
from __future__ import annotations

from decimal import Decimal

from fastapi import HTTPException

from ..errors import ApiError

from . import orders as osvc

SESSION_COLS = "session_id AS id, table_no, status, opened_at, closed_at, waiter_called_at, bill_requested_at"


def open_session(conn, table_no: int, create: bool = True) -> dict | None:
    row = conn.execute(f"SELECT {SESSION_COLS} FROM table_sessions WHERE table_no = %s AND status <> 'closed' FOR UPDATE",
                       (table_no,)).fetchone()
    if row is None and create:
        conn.execute("INSERT INTO table_sessions (table_no) VALUES (%s) ON CONFLICT (table_no) WHERE status <> 'closed' DO NOTHING",
                     (table_no,))
        row = conn.execute(f"SELECT {SESSION_COLS} FROM table_sessions WHERE table_no = %s AND status <> 'closed' FOR UPDATE",
                           (table_no,)).fetchone()
    return row


def reopen_for_new_order(conn, session: dict) -> None:
    """A new order on a tab that asked for the bill puts the tab back to 'open'."""
    if session["status"] == "bill_requested":
        conn.execute("UPDATE table_sessions SET status = 'open', bill_requested_at = NULL WHERE session_id = %s",
                     (session["id"],))


def detail(conn, session: dict, public: bool = True) -> dict:
    """Session + its orders (cancelled ones included, flagged by status) + totals."""
    from ..routers.orders import public_view
    rows = osvc.fetch_orders(conn, "o.session_id = %s", (session["id"],))
    live = [o for o in rows if o["status"] != "cancelled"]
    total = sum((o["total"] for o in live), Decimal(0))
    unpaid = sum((o["total"] for o in live if not o["paid"]), Decimal(0))
    return {**session, "orders": [public_view(o) for o in rows], "total": total, "unpaid_total": unpaid,
            "all_served": all(o["status"] == "served" for o in live)}


def get_by_qr(conn, qr_token: str) -> dict:
    t = conn.execute("SELECT table_no, label FROM dining_tables WHERE qr_token = %s", (qr_token,)).fetchone()
    if t is None:
        raise ApiError(404, "unknown_table_code", "Unknown table code")
    return t


def request_bill(conn, table_no: int) -> dict:
    s = open_session(conn, table_no, create=False)
    if s is None:
        raise ApiError(409, "no_open_tab", "There is no open tab for this table")
    if s["status"] == "open":
        conn.execute("UPDATE table_sessions SET status = 'bill_requested', bill_requested_at = now() WHERE session_id = %s",
                     (s["id"],))
    return conn.execute(f"SELECT {SESSION_COLS} FROM table_sessions WHERE session_id = %s", (s["id"],)).fetchone()


def call_waiter(conn, table_no: int) -> dict:
    s = open_session(conn, table_no, create=True)
    conn.execute("UPDATE table_sessions SET waiter_called_at = COALESCE(waiter_called_at, now()) WHERE session_id = %s",
                 (s["id"],))
    return conn.execute(f"SELECT {SESSION_COLS} FROM table_sessions WHERE session_id = %s", (s["id"],)).fetchone()


def ack_waiter(conn, session_id: int) -> dict:
    row = conn.execute(f"UPDATE table_sessions SET waiter_called_at = NULL WHERE session_id = %s AND status <> 'closed' "
                       f"RETURNING {SESSION_COLS}", (session_id,)).fetchone()
    if row is None:
        raise ApiError(404, "session_not_found", "Open table session not found")
    return row


def pay(conn, session_id: int, method: str) -> dict:
    s = conn.execute(f"SELECT {SESSION_COLS} FROM table_sessions WHERE session_id = %s FOR UPDATE", (session_id,)).fetchone()
    if s is None:
        raise ApiError(404, "session_not_found", "Table session not found")
    if s["status"] == "closed":
        raise ApiError(409, "tab_closed", "This tab is already closed")
    rows = osvc.fetch_orders(conn, "o.session_id = %s AND o.status <> 'cancelled'", (session_id,))
    busy = [o["id"] for o in rows if o["status"] != "served"]
    if busy:
        raise ApiError(409, "orders_in_progress", "Orders still in progress: " + ", ".join(f"#{i}" for i in busy),
                       orders=", ".join(f"#{i}" for i in busy))
    to_pay = [o for o in rows if not o["paid"]]
    for o in to_pay:
        osvc.pay(conn, o["id"], method)
    conn.execute("UPDATE table_sessions SET status = 'closed', closed_at = now(), waiter_called_at = NULL WHERE session_id = %s",
                 (session_id,))
    out = conn.execute(f"SELECT {SESSION_COLS} FROM table_sessions WHERE session_id = %s", (session_id,)).fetchone()
    out = detail(conn, out)
    out["paid_now"] = sum((o["total"] for o in to_pay), Decimal(0))
    out["payment_method"] = method
    return out


def flags_by_table(conn) -> dict[int, dict]:
    rows = conn.execute("SELECT session_id, table_no, status, waiter_called_at FROM table_sessions WHERE status <> 'closed'").fetchall()
    return {r["table_no"]: {"session_id": r["session_id"], "bill_requested": r["status"] == "bill_requested",
                            "waiter_called": r["waiter_called_at"] is not None} for r in rows}


def attach_flags(rows: list[dict], flags: dict[int, dict]) -> None:
    for o in rows:
        f = flags.get(o["table_no"]) if o.get("table_no") is not None else None
        o["session_id"] = f["session_id"] if f else None
        o["bill_requested"] = bool(f and f["bill_requested"])
        o["waiter_called"] = bool(f and f["waiter_called"])
