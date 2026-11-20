import asyncio

from fastapi import APIRouter, Depends
from fastapi.responses import StreamingResponse

from .. import auth, db, state
from ..services import orders as osvc

router = APIRouter(prefix="/kitchen", dependencies=[Depends(auth.require_staff)])


def kitchen_view(o: dict) -> dict:
    return {k: o[k] for k in ("id", "table_no", "channel", "status", "created_at", "accepted_at", "ready_at",
                              "pickup_at", "customer_name", "customer_phone", "delivery_address", "note",
                              "items", "total", "paid")}


@router.get("/queue")
def queue():
    with db.tx() as conn:
        by_status: dict[str, list] = {s: [] for s in ("pending", "accepted", "preparing", "ready", "out_for_delivery")}
        for o in osvc.fetch_orders(conn, "o.status IN ('pending','accepted','preparing','ready','out_for_delivery')"):
            by_status[o["status"]].append(kitchen_view(o))
    accepted = {o["id"]: o for o in by_status["accepted"]}
    with state.lock:
        ids = list(state.kitchen_queue)
    ordered = [accepted.pop(i) for i in ids if i in accepted]
    ordered.extend(accepted.values())          # safety net: accepted but missing from memory queue
    return {"pending": by_status["pending"], "queue": ordered, "preparing": by_status["preparing"],
            "ready": by_status["ready"] + by_status["out_for_delivery"]}


def _result(order_id: int) -> dict:
    with db.tx() as conn:
        o = osvc.get_order(conn, order_id)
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
    from fastapi import HTTPException
    with state.lock:                           # serialise: head check + dequeue must be atomic
        if not state.kitchen_queue:
            raise HTTPException(409, "Queue is empty")
        head = state.kitchen_queue.peek()
        if head != order_id:
            raise HTTPException(409, f"Order #{order_id} is not at the head of the queue (next: #{head})")
        with db.tx() as conn:
            osvc.start(conn, order_id)
        state.kitchen_queue.dequeue()
    return _result(order_id)


@router.post("/orders/{order_id}/ready")
def ready(order_id: int):
    with db.tx() as conn:
        osvc.ready(conn, order_id)
    return _result(order_id)


@router.post("/orders/{order_id}/dispatch")
def dispatch(order_id: int):
    with db.tx() as conn:
        osvc.dispatch(conn, order_id)
    return _result(order_id)


@router.post("/orders/{order_id}/served")
def served(order_id: int):
    with db.tx() as conn:
        osvc.served(conn, order_id)
    return _result(order_id)


@router.post("/orders/{order_id}/cancel")
def cancel(order_id: int):
    with db.tx() as conn:
        osvc.cancel(conn, order_id)
    with state.lock:
        state.kitchen_queue.remove(order_id)
    return _result(order_id)


@router.get("/events")
async def events():
    """Server-sent events: emits `update` whenever any order changes (clients then refetch /queue)."""
    async def gen():
        seen = -1
        idle = 0
        while True:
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
