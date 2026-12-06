import asyncio

from fastapi import APIRouter, Cookie, Depends, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import StreamingResponse

from .. import auth, db, state
from ..errors import ApiError
from ..i18n import localize
from ..services import orders as osvc
from ..services import sessions as ssvc

router = APIRouter(prefix="/kitchen", dependencies=[Depends(auth.require_staff)])


def kitchen_view(o: dict) -> dict:
    return {k: o[k] for k in ("id", "table_no", "channel", "status", "created_at", "accepted_at", "ready_at",
                              "pickup_at", "customer_name", "customer_phone", "delivery_address", "note",
                              "items", "total", "paid", "session_id", "bill_requested", "waiter_called",
                              "estimated_ready_at", "courier_name")}


@router.get("/queue")
def queue():
    with db.tx() as conn:
        by_status: dict[str, list] = {s: [] for s in ("pending", "accepted", "preparing", "ready", "out_for_delivery")}
        flags = ssvc.flags_by_table(conn)
        rows = osvc.fetch_orders(conn, "o.status IN ('pending','accepted','preparing','ready','out_for_delivery')")
        ssvc.attach_flags(rows, flags)
        for o in rows:
            by_status[o["status"]].append(kitchen_view(o))
        tables = [{"table_no": t, **f} for t, f in sorted(flags.items())]
    accepted = {o["id"]: o for o in by_status["accepted"]}
    with state.lock:
        ids = list(state.kitchen_queue)
    ordered = [accepted.pop(i) for i in ids if i in accepted]
    ordered.extend(accepted.values())          # safety net: accepted but missing from memory queue
    return {"pending": by_status["pending"], "queue": ordered, "preparing": by_status["preparing"],
            "ready": by_status["ready"] + by_status["out_for_delivery"], "tables": tables}


def _result(order_id: int) -> dict:
    with db.tx() as conn:
        o = osvc.get_order(conn, order_id)
        ssvc.attach_flags([o], ssvc.flags_by_table(conn))
    state.bump()
    return kitchen_view(o)


@router.post("/orders/{order_id}/accept")
def accept(order_id: int):
    with db.tx() as conn:
        osvc.accept(conn, order_id)
    with state.lock:
        state.kitchen_queue.enqueue(order_id)
    return _result(order_id)


@router.post("/orders/{order_id}/start")
def start(order_id: int):
    """Start ANY accepted order. The FIFO queue is only the suggested priority: starting a non-head order
    unlinks it from the middle of the LinkedQueue (O(n)); `skipped_ahead` = older orders still waiting."""
    with state.lock:                           # serialise: position lookup + removal must be atomic
        pos = state.kitchen_queue.index(order_id)
        with db.tx() as conn:
            osvc.start(conn, order_id)         # 404/409 unless the order is 'accepted'
        if pos == 0:
            state.kitchen_queue.dequeue()      # O(1) head
        elif pos > 0:
            state.kitchen_queue.remove(order_id)
    return {**_result(order_id), "skipped_ahead": max(pos, 0)}


@router.post("/orders/{order_id}/ready")
def ready(order_id: int):
    with db.tx() as conn:
        osvc.ready(conn, order_id)
    return _result(order_id)


def _delivery_is_for_couriers(conn, order_id: int, user: dict) -> None:
    """Chefs prepare delivery orders; couriers (or the manager, as an override) hand them over."""
    if user["role"] != "manager" and osvc.get_order(conn, order_id)["channel"] == "delivery":
        raise ApiError(403, "delivery_by_courier", "Delivery orders are handed over by couriers")


@router.post("/orders/{order_id}/dispatch")
def dispatch(order_id: int, user: dict = Depends(auth.current_user)):
    with db.tx() as conn:
        _delivery_is_for_couriers(conn, order_id, user)
        osvc.dispatch(conn, order_id)
    return _result(order_id)


@router.post("/orders/{order_id}/served")
def served(order_id: int, user: dict = Depends(auth.current_user)):
    with db.tx() as conn:
        _delivery_is_for_couriers(conn, order_id, user)
        osvc.served(conn, order_id)
    return _result(order_id)


@router.post("/orders/{order_id}/cancel")
def cancel(order_id: int):
    with db.tx() as conn:
        osvc.cancel(conn, order_id)
    with state.lock:
        state.kitchen_queue.remove(order_id)
    return _result(order_id)


@router.get("/stock")
def stock():
    """Read-only stock for the kitchen: what is on hand / reserved / free per ingredient, and the batches that expire soon."""
    with db.tx() as conn:
        ings = conn.execute("SELECT ingredient_id, name, unit, low_level, on_hand, reserved, available, expired_qty, is_low FROM stock_balance "
                            "ORDER BY is_low DESC, name").fetchall()
        batches = conn.execute("SELECT b.batch_id, b.ingredient_id, i.name, i.unit, b.on_hand, b.expires_on, b.expired FROM batch_balance b "
                               "JOIN ingredients i USING (ingredient_id) WHERE b.on_hand > 0 AND b.expires_on <= current_date + 7 "
                               "ORDER BY b.expires_on, i.name").fetchall()
        localize(conn, ings, "ingredient", id_key="ingredient_id")           # names in the chef's language
        localize(conn, batches, "ingredient", id_key="ingredient_id")
    ings.sort(key=lambda r: (not r["is_low"], r["name"].casefold()))          # low first, then by the translated name
    return {"ingredients": ings, "expiring": batches}


STREAM_MAX_S = 3600          # the browser's EventSource reconnects by itself (and is re-authenticated then)
RECHECK_S = 30               # a blocked / logged-out account loses the stream within this many seconds


@router.get("/events")
async def events(request: Request, cafe_token: str | None = Cookie(default=None)):
    """Server-sent events: emits `update` whenever any order changes (clients then refetch /queue)."""
    async def still_allowed() -> bool:
        u = await run_in_threadpool(auth.user_for_token, cafe_token)
        return u is not None and u["role"] in ("kitchen", "manager")

    async def gen():
        seen = -1
        idle = 0
        for tick in range(STREAM_MAX_S):
            if tick and tick % RECHECK_S == 0 and (await request.is_disconnected() or not await still_allowed()):
                return
            if state.event_version != seen:
                seen = state.event_version
                idle = 0
                yield f"event: update\ndata: {seen}\n\n"
            else:
                idle += 1
                if idle >= 15:
                    idle = 0
                    yield ": keep-alive\n\n"
            await asyncio.sleep(1)
    return StreamingResponse(gen(), media_type="text/event-stream",
                             headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})
