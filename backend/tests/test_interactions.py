"""Complaints (guest side) and the owner's view: complaints inbox + chat archive. Manager only."""
from .conftest import add_dish, make_client


def online(anon, dish, name="Ali Valiyev", phone="+998 90 111 22 33", channel="delivery"):
    b = {"channel": channel, "customer_name": name, "customer_phone": phone, "items": [{"menu_id": dish, "qty": 1}]}
    if channel == "delivery":
        b["delivery_address"] = "Amir Temur 1"
    r = anon.post("/api/orders", json=b)
    assert r.status_code == 201, r.text
    return r.json()


def test_guest_files_and_follows_a_complaint(anon, manager):
    o = online(anon, add_dish()); oid, tok = o["order_id"], o["guest_token"]
    r = anon.post(f"/api/orders/{oid}/complaints", headers={"X-Order-Token": tok}, json={"category": "not_delivered", "body": "  Nobody came "})
    assert r.status_code == 201 and r.json()["status"] == "open" and r.json()["body"] == "Nobody came"
    cid = r.json()["id"]
    manager.patch(f"/api/admin/interactions/complaints/{cid}", json={"status": "resolved", "admin_note": "Refunded"})
    mine = anon.get(f"/api/orders/{oid}/complaints", headers={"X-Order-Token": tok}).json()
    assert mine[0]["status"] == "resolved" and mine[0]["admin_note"] == "Refunded" and mine[0]["resolved_at"]


def test_complaint_rules(anon):
    o = online(anon, add_dish()); oid, tok = o["order_id"], o["guest_token"]
    assert anon.post(f"/api/orders/{oid}/complaints", headers={"X-Order-Token": tok}, json={"category": "other", "body": " "}).status_code == 422
    assert anon.post(f"/api/orders/{oid}/complaints", headers={"X-Order-Token": tok}, json={"category": "nonsense"}).status_code == 422
    stranger = make_client()
    assert stranger.post(f"/api/orders/{oid}/complaints", headers={"X-Order-Token": "bad"}, json={"category": "late"}).status_code == 403
    assert stranger.get(f"/api/orders/{oid}/complaints").status_code == 403
    for _ in range(5):
        assert anon.post(f"/api/orders/{oid}/complaints", headers={"X-Order-Token": tok}, json={"category": "late"}).status_code == 201
    assert anon.post(f"/api/orders/{oid}/complaints", headers={"X-Order-Token": tok}, json={"category": "late"}).status_code == 429


def test_only_the_manager_sees_the_interactions_section(anon, kitchen, manager):
    for path in ("summary", "complaints", "chats"):
        assert anon.get(f"/api/admin/interactions/{path}").status_code == 401
        assert kitchen.get(f"/api/admin/interactions/{path}").status_code == 403       # staff are not the owner
        assert manager.get(f"/api/admin/interactions/{path}").status_code == 200


def test_owner_inbox_filters_searches_and_pages(anon, manager):
    d = add_dish()
    a = online(anon, d, "Ali Valiyev", "+998 90 111 22 33"); b = online(anon, d, "Zarina Karimova", "+998 93 555 44 66")
    anon.post(f"/api/orders/{a['order_id']}/complaints", headers={"X-Order-Token": a["guest_token"]}, json={"category": "wrong_order", "body": "Got pizza"})
    anon.post(f"/api/orders/{b['order_id']}/complaints", headers={"X-Order-Token": b["guest_token"]}, json={"category": "late", "body": "1 hour late"})

    def g(**p):
        return manager.get("/api/admin/interactions/complaints", params=p).json()

    assert g()["total"] == 2 and [c["category"] for c in g()["items"]] == ["late", "wrong_order"]            # newest first
    assert [c["category"] for c in g(sort="asc")["items"]] == ["wrong_order", "late"]                        # oldest first
    assert [c["customer_name"] for c in g(q="zarina")["items"]] == ["Zarina Karimova"]                       # by name
    assert [c["customer_name"] for c in g(q="90 111")["items"]] == ["Ali Valiyev"]                           # by phone digits
    assert [c["customer_name"] for c in g(q=f"#{b['order_id']}")["items"]] == ["Zarina Karimova"]            # by order number
    assert g(status="open")["total"] == 2 and g(status="resolved")["total"] == 0
    assert len(g(limit=1)["items"]) == 1 and g(limit=1, offset=1)["items"][0]["category"] == "wrong_order"
    assert manager.get("/api/admin/interactions/complaints", params={"status": "bogus"}).status_code == 422
    s = manager.get("/api/admin/interactions/summary").json()
    assert s["open"] == 2 and s["in_progress"] == 0 and s["complaints"] == 2


def test_status_changes_track_resolution_time(anon, manager):
    o = online(anon, add_dish())
    cid = anon.post(f"/api/orders/{o['order_id']}/complaints", headers={"X-Order-Token": o["guest_token"]}, json={"category": "quality"}).json()["id"]

    def p(**b):
        return manager.patch(f"/api/admin/interactions/complaints/{cid}", json=b).json()

    assert p(status="in_progress")["resolved_at"] is None
    assert p(status="rejected", admin_note="Not valid")["resolved_at"]
    assert p(status="open")["resolved_at"] is None                                  # re-opened
    assert manager.patch("/api/admin/interactions/complaints/999", json={"status": "open"}).status_code == 404


def test_owner_archive_keeps_chats_after_the_order_ends(anon, kitchen, manager):
    d = add_dish()
    o = online(anon, d, "Ali Valiyev", "+998 90 111 22 33", "pickup"); oid, tok = o["order_id"], o["guest_token"]
    anon.post(f"/api/orders/{oid}/messages", headers={"X-Order-Token": tok}, json={"body": "I will be 5 min late"})
    kitchen.post(f"/api/orders/{oid}/messages", json={"body": "No problem"})
    for a in ("accept", "start", "ready", "served"):
        kitchen.post(f"/api/kitchen/orders/{oid}/{a}")
    assert anon.get(f"/api/orders/{oid}/messages", headers={"X-Order-Token": tok}).json()["messages"] == []      # gone for the guest...
    lst = manager.get("/api/admin/interactions/chats").json()
    assert lst["total"] == 1 and lst["items"][0]["messages"] == 2 and lst["items"][0]["last_body"] == "No problem"   # ...kept for the owner
    assert manager.get("/api/admin/interactions/chats", params={"q": "ali"}).json()["total"] == 1
    assert manager.get("/api/admin/interactions/chats", params={"q": "nobody"}).json()["total"] == 0
    t = manager.get(f"/api/admin/interactions/chats/{oid}").json()
    assert [(m["sender"], m["body"]) for m in t["messages"]] == [("customer", "I will be 5 min late"), ("staff", "No problem")]
    assert t["order"]["customer_name"] == "Ali Valiyev"
    assert kitchen.get(f"/api/admin/interactions/chats/{oid}").status_code == 403
