"""Order chat: only the guest (token / owner) and staff can read or write; online orders only; hidden from them when the order finishes (kept for the owner)."""
from app import db

from .conftest import add_dish, make_client, place


def online(anon, dish, channel="delivery"):
    b = {"channel": channel, "customer_name": "Ali", "customer_phone": "+998 90 111 22 33",
         "items": [{"menu_id": dish, "qty": 1}]}
    if channel == "delivery":
        b["delivery_address"] = "Amir Temur 1"
    r = anon.post("/api/orders", json=b)
    assert r.status_code == 201, r.text
    return r.json()


def test_guest_and_staff_can_talk(anon, kitchen):
    o = online(anon, add_dish(), "pickup"); oid, tok = o["order_id"], o["guest_token"]
    assert anon.post(f"/api/orders/{oid}/messages", headers={"X-Order-Token": tok}, json={"body": "  I am at gate 2 "}).status_code == 201
    assert kitchen.post(f"/api/orders/{oid}/messages", json={"body": "On my way"}).status_code == 201
    r = anon.get(f"/api/orders/{oid}/messages", headers={"X-Order-Token": tok}).json()
    assert r["side"] == "customer" and r["open"] is True
    assert [(m["sender"], m["body"]) for m in r["messages"]] == [("customer", "I am at gate 2"), ("staff", "On my way")]
    assert r["messages"][0]["read"] is False                       # staff has not opened the chat yet
    assert kitchen.get("/api/chats/unread").json() == {str(oid): 1}
    k = kitchen.get(f"/api/orders/{oid}/messages").json()
    assert k["side"] == "staff" and k["messages"][0]["read"] is True      # opening the chat marks the guest's messages read
    assert kitchen.get("/api/chats/unread").json() == {}           # opening it marks the guest's messages as read
    assert anon.get(f"/api/orders/{oid}/messages", headers={"X-Order-Token": tok}).json()["messages"][0]["read"] is True


def test_strangers_cannot_read_or_write(anon):
    o = online(anon, add_dish()); oid = o["order_id"]
    other = make_client()
    for tok in ("", "wrong"):
        assert other.get(f"/api/orders/{oid}/messages", headers={"X-Order-Token": tok}).status_code == 403
        assert other.post(f"/api/orders/{oid}/messages", headers={"X-Order-Token": tok}, json={"body": "hi"}).status_code == 403
        assert other.get(f"/api/orders/{oid}/messages/unread", headers={"X-Order-Token": tok}).status_code == 403
    assert other.get("/api/chats/unread").status_code == 401        # staff only


def test_dine_in_orders_have_no_chat(anon):
    o = place(anon, add_dish())
    r = anon.get(f"/api/orders/{o['order_id']}/messages", headers={"X-Order-Token": o["guest_token"]})
    assert r.status_code == 404 and r.json()["code"] == "chat_unavailable"


def test_chat_closes_and_hides_when_the_order_is_served_but_stays_archived(anon, kitchen):
    o = online(anon, add_dish(), "pickup"); oid, tok = o["order_id"], o["guest_token"]
    anon.post(f"/api/orders/{oid}/messages", headers={"X-Order-Token": tok}, json={"body": "hello"})
    for a in ("accept", "start", "ready", "served"):
        assert kitchen.post(f"/api/kitchen/orders/{oid}/{a}").status_code == 200, a
    with db.tx() as c:                                                  # the owner's archive keeps it
        assert c.execute("SELECT count(*) AS n FROM order_messages").fetchone()["n"] == 1
    for who in (anon.get(f"/api/orders/{oid}/messages", headers={"X-Order-Token": tok}), kitchen.get(f"/api/orders/{oid}/messages")):
        r = who.json()
        assert r["open"] is False and r["messages"] == []               # ...but guest and staff can no longer read it
    r = anon.post(f"/api/orders/{oid}/messages", headers={"X-Order-Token": tok}, json={"body": "late"})
    assert r.status_code == 409 and r.json()["code"] == "chat_closed"


def test_chat_closes_when_the_order_is_cancelled(anon):
    o = online(anon, add_dish()); oid, tok = o["order_id"], o["guest_token"]
    anon.post(f"/api/orders/{oid}/messages", headers={"X-Order-Token": tok}, json={"body": "hello"})
    assert anon.post(f"/api/orders/{oid}/cancel", headers={"X-Order-Token": tok}).status_code == 200
    assert anon.get(f"/api/orders/{oid}/messages", headers={"X-Order-Token": tok}).json()["messages"] == []
    with db.tx() as c:
        assert c.execute("SELECT count(*) AS n FROM order_messages").fetchone()["n"] == 1


def test_blank_and_oversized_messages_are_rejected(anon):
    o = online(anon, add_dish()); oid, tok = o["order_id"], o["guest_token"]
    assert anon.post(f"/api/orders/{oid}/messages", headers={"X-Order-Token": tok}, json={"body": "   "}).status_code == 422
    assert anon.post(f"/api/orders/{oid}/messages", headers={"X-Order-Token": tok}, json={"body": "x" * 1001}).status_code == 422



def test_guest_token_wins_over_a_staff_login_in_the_same_browser(anon, manager):
    """One browser signed in as the manager that also opens the guest's order page must still chat as the GUEST (right side), not as staff."""
    o = online(anon, add_dish()); oid, tok = o["order_id"], o["guest_token"]
    r = manager.post(f"/api/orders/{oid}/messages", headers={"X-Order-Token": tok}, json={"body": "from the guest page"})
    assert r.status_code == 201 and r.json()["sender"] == "customer"
    assert manager.post(f"/api/orders/{oid}/messages", json={"body": "from the admin"}).json()["sender"] == "staff"     # without the token: staff
    th = manager.get(f"/api/orders/{oid}/messages", headers={"X-Order-Token": tok}).json()
    assert th["side"] == "customer" and [m["sender"] for m in th["messages"]] == ["customer", "staff"]
