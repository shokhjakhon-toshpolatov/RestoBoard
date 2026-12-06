"""Staff roles: courier sign-up (phone required, manager approves), the courier delivery flow, and who may see what
(chef = kitchen + read-only stock, courier = own deliveries, manager/owner = admin panel)."""
import pytest
from fastapi.testclient import TestClient

from app.main import app

from .conftest import add_dish, make_client

PW = "Road-runner-77"


def register(anon, name="Sardor Aliyev", email="sardor@cafe.uz", phone="+998 90 111 22 33"):
    return anon.post("/api/auth/register-courier", json={"name": name, "email": email, "phone": phone, "password": PW})


def staff_id(manager, email):
    return next(s["id"] for s in manager.get("/api/admin/staff").json()["items"] if s["email"] == email)


def courier(manager, name="Sardor Aliyev", email="sardor@cafe.uz", phone="+998 90 111 22 33") -> TestClient:
    """A signed-in, approved courier."""
    assert register(TestClient(app), name, email, phone).status_code == 201
    manager.patch(f"/api/admin/staff/{staff_id(manager, email)}", json={"status": "active"})
    c = TestClient(app)
    assert c.post("/api/auth/login", json={"email": email, "password": PW}).status_code == 200
    return c


def delivery_order(anon, kitchen, ready=True, name="Ali Valiyev", phone="+998 93 555 44 66"):
    r = anon.post("/api/orders", json={"channel": "delivery", "customer_name": name, "customer_phone": phone, "delivery_address": "Amir Temur 1, Yunusobod, kv. 4\nhttps://yandex.uz/maps/?pt=69.27,41.31&z=17&l=map",
                                       "items": [{"menu_id": add_dish(), "qty": 1}]})
    assert r.status_code == 201, r.text
    o = r.json()
    if ready:
        for a in ("accept", "start", "ready"):
            assert kitchen.post(f"/api/kitchen/orders/{o['order_id']}/{a}").status_code == 200
    return o


def view(anon, o):
    return anon.get(f"/api/orders/{o['order_id']}", headers={"X-Order-Token": o["guest_token"]}).json()


# ---------------------------------------------------------------- sign-up and approval
def test_courier_signs_up_with_a_phone_and_waits_for_approval(anon, manager):
    assert register(anon, phone="abc").status_code == 422                       # a real number is required
    assert anon.post("/api/auth/register-courier", json={"name": "No Phone", "email": "np@cafe.uz", "password": PW}).status_code == 422
    assert register(anon).status_code == 201
    assert register(anon).status_code == 201                                    # e-mail already used: same answer (no account probing)...
    r = anon.post("/api/auth/login", json={"email": "sardor@cafe.uz", "password": PW})
    assert r.status_code == 403 and r.json()["code"] == "account_pending"
    lst = manager.get("/api/admin/staff").json()
    assert lst["pending"] == 1 and lst["items"][0]["phone"]   # ...and still one account == "+998 90 111 22 33" and lst["items"][0]["status"] == "pending"   # phone visible to the owner
    manager.patch(f"/api/admin/staff/{staff_id(manager, 'sardor@cafe.uz')}", json={"status": "active"})
    r = anon.post("/api/auth/login", json={"email": "sardor@cafe.uz", "password": PW})
    assert r.status_code == 200 and r.json()["user"]["role"] == "courier" and r.json()["user"]["phone"] == "+998 90 111 22 33"


def test_blocking_a_courier_cuts_access_immediately(manager):
    c = courier(manager)
    assert c.get("/api/courier/orders").status_code == 200
    manager.patch(f"/api/admin/staff/{staff_id(manager, 'sardor@cafe.uz')}", json={"status": "blocked"})
    assert c.get("/api/courier/orders").status_code == 401                      # the open session stops working
    r = TestClient(app).post("/api/auth/login", json={"email": "sardor@cafe.uz", "password": PW})
    assert r.status_code == 403 and r.json()["code"] == "account_blocked"


# ---------------------------------------------------------------- who may see what
def test_each_role_only_reaches_its_own_part(anon, kitchen, manager):
    c = courier(manager)
    for path in ("/api/kitchen/queue", "/api/kitchen/stock", "/api/admin/orders", "/api/admin/staff", "/api/admin/interactions/summary", "/api/reports/low_stock"):
        assert c.get(path).status_code == 403, path                             # a courier gets nothing of the kitchen or the admin panel
    for path in ("/api/courier/orders", "/api/admin/orders", "/api/admin/staff", "/api/admin/interactions/summary", "/api/admin/ingredients"):
        assert kitchen.get(path).status_code == 403, path                       # a chef: kitchen + stock only
    assert kitchen.get("/api/kitchen/queue").status_code == 200
    assert kitchen.get("/api/courier/orders").status_code == 403
    for path in ("/api/courier/orders", "/api/kitchen/queue"):
        assert anon.get(path).status_code == 401
    assert manager.get("/api/admin/staff").status_code == 200 and manager.get("/api/kitchen/queue").status_code == 200   # admin sees it all


def test_chef_sees_stock_read_only(kitchen):
    from .conftest import add_batch, add_ingredient
    i = add_ingredient("Chicken", "g", low=100); add_batch(i, 50)
    s = kitchen.get("/api/kitchen/stock").json()
    assert s["ingredients"][0]["name"] == "Chicken" and s["ingredients"][0]["is_low"] is True
    assert kitchen.post("/api/admin/ingredients", json={"name": "X", "unit": "g"}).status_code == 403    # cannot change stock


# ---------------------------------------------------------------- delivery flow
def test_courier_delivery_flow(anon, kitchen, manager):
    a, b = courier(manager), courier(manager, "Otabek Yusupov", "otabek@cafe.uz", "+998 91 222 33 44")
    o = delivery_order(anon, kitchen); oid = o["order_id"]
    assert view(anon, o)["courier"] is None                                      # nobody yet
    free = a.get("/api/courier/orders").json()["available"]
    assert [x["id"] for x in free] == [oid] and free[0]["area"] == "Amir Temur 1, Yunusobod"
    assert "customer_phone" not in free[0] and "address" not in free[0]          # the guest's details stay hidden until the order is taken
    assert kitchen.post(f"/api/kitchen/orders/{oid}/dispatch").status_code == 403    # chefs do not hand over deliveries
    assert a.post(f"/api/courier/orders/{oid}/claim").status_code == 200
    r = b.post(f"/api/courier/orders/{oid}/claim")
    assert r.status_code == 409 and r.json()["code"] == "order_not_available"    # first courier wins
    assert b.get("/api/courier/orders").json()["available"] == [] and b.post(f"/api/courier/orders/{oid}/pickup").status_code == 403
    mine = a.get("/api/courier/orders").json()["mine"][0]
    assert mine["customer_phone"] == "+998 93 555 44 66" and mine["customer_name"] == "Ali Valiyev" and "Yunusobod" in mine["address"]
    assert mine["map_link"].startswith("https://yandex.uz/maps")
    c = view(anon, o)["courier"]
    assert c == {"name": "Sardor Aliyev", "phone": "+998 90 111 22 33"}           # the guest sees who is coming, and the number
    assert a.post(f"/api/courier/orders/{oid}/deliver").status_code == 409        # pick it up first
    assert view(anon, o)["dispatched_at"] is None
    assert a.post(f"/api/courier/orders/{oid}/pickup").status_code == 200 and view(anon, o)["status"] == "out_for_delivery"
    assert view(anon, o)["dispatched_at"]                                        # the guest's countdown starts here
    assert a.post(f"/api/courier/orders/{oid}/release").status_code == 409        # too late to give it back
    code = view(anon, o)["delivery_code"]
    assert len(code) == 4 and "delivery_code" not in mine                         # only the guest knows the code
    wrong = "0000" if code != "0000" else "1111"
    assert a.post(f"/api/courier/orders/{oid}/deliver", json={"code": wrong}).json()["code"] == "wrong_delivery_code"
    assert a.post(f"/api/courier/orders/{oid}/deliver").status_code == 422           # no code, no hand-over
    assert a.post(f"/api/courier/orders/{oid}/deliver", json={"code": code}).status_code == 200
    v = view(anon, o)
    assert v["status"] == "served" and v["paid"] is True and v["payment_method"] == "cash"      # cash collected on delivery
    board = a.get("/api/courier/orders").json()
    assert board["mine"] == [] and [x["id"] for x in board["history"]] == [oid] and board["stats"]["total"] == 1


def test_courier_sees_map_points_and_earns_the_delivery_fee(anon, kitchen, manager):
    a = courier(manager)
    o = delivery_order(anon, kitchen); oid = o["order_id"]
    free = a.get("/api/courier/orders").json()["available"][0]
    assert free["approx"] == {"lat": 41.31, "lon": 69.27} and "dest" not in free      # only a rough point before the order is taken
    a.post(f"/api/courier/orders/{oid}/claim")
    assert a.get("/api/courier/orders").json()["mine"][0]["dest"] == {"lat": 41.31, "lon": 69.27}
    e = a.get("/api/courier/earnings").json()
    assert e["periods"]["today"] == {"deliveries": 0, "earned": 0, "cash": 0} and len(e["daily"]) == 14
    a.post(f"/api/courier/orders/{oid}/pickup"); a.post(f"/api/courier/orders/{oid}/deliver", json={"code": o["delivery_code"]})
    fee, total = float(o["delivery_fee"]), float(o["total"])
    board = a.get("/api/courier/orders").json()
    assert board["stats"]["earned_today"] == fee and "cafe" in board
    e = a.get("/api/courier/earnings", params={"days": 7}).json()
    for p in ("today", "week", "month", "all"):
        assert e["periods"][p] == {"deliveries": 1, "earned": fee, "cash": total}, p   # paid in cash at the door
    assert len(e["daily"]) == 7 and e["daily"][-1]["deliveries"] == 1 and e["daily"][-1]["earned"] == fee
    assert a.get("/api/courier/earnings", params={"days": 3}).status_code == 422
    assert kitchen.get("/api/courier/earnings").status_code == 403


def test_courier_can_give_an_order_back_before_pickup(anon, kitchen, manager):
    a, b = courier(manager), courier(manager, "Otabek Yusupov", "otabek@cafe.uz", "+998 91 222 33 44")
    o = delivery_order(anon, kitchen); oid = o["order_id"]
    a.post(f"/api/courier/orders/{oid}/claim")
    assert a.post(f"/api/courier/orders/{oid}/release").status_code == 200
    assert [x["id"] for x in b.get("/api/courier/orders").json()["available"]] == [oid]
    assert view(anon, o)["courier"] is None


def test_only_ready_delivery_orders_can_be_claimed(anon, kitchen, manager):
    a = courier(manager)
    o = delivery_order(anon, kitchen, ready=False)
    assert a.get("/api/courier/orders").json()["available"] == []
    assert a.post(f"/api/courier/orders/{o['order_id']}/claim").status_code == 409
    assert a.post("/api/courier/orders/999/claim").status_code == 404


# ---------------------------------------------------------------- chat access follows the roles
def test_delivery_chat_is_between_the_guest_the_assigned_courier_and_the_manager(anon, kitchen, manager):
    a, b = courier(manager), courier(manager, "Otabek Yusupov", "otabek@cafe.uz", "+998 91 222 33 44")
    o = delivery_order(anon, kitchen); oid, tok = o["order_id"], o["guest_token"]
    assert a.get(f"/api/orders/{oid}/messages").status_code == 403               # not assigned yet
    a.post(f"/api/courier/orders/{oid}/claim")
    assert anon.post(f"/api/orders/{oid}/messages", headers={"X-Order-Token": tok}, json={"body": "Gate 2"}).status_code == 201
    assert a.get("/api/chats/unread").json() == {str(oid): 1}
    assert a.post(f"/api/orders/{oid}/messages", json={"body": "On my way"}).status_code == 201
    assert b.get(f"/api/orders/{oid}/messages").status_code == 403               # another courier
    assert kitchen.get(f"/api/orders/{oid}/messages").status_code == 403         # the chef never sees a delivery chat
    assert kitchen.get("/api/chats/unread").json() == {}
    assert manager.get(f"/api/orders/{oid}/messages").status_code == 200


def test_pickup_chat_is_for_the_kitchen_not_couriers(anon, kitchen, manager):
    a = courier(manager)
    r = anon.post("/api/orders", json={"channel": "pickup", "customer_name": "Ali", "customer_phone": "+998 90 111 22 33", "items": [{"menu_id": add_dish(), "qty": 1}]}).json()
    oid = r["order_id"]
    assert kitchen.get(f"/api/orders/{oid}/messages").status_code == 200
    assert a.get(f"/api/orders/{oid}/messages").status_code == 403


# ---------------------------------------------------------------- managing staff
def test_manager_creates_and_edits_staff_with_guards(manager, kitchen):
    r = manager.post("/api/admin/staff", json={"name": "Bobur Rahimov", "email": "bobur@cafe.uz", "role": "kitchen", "password": "chef1234"})
    assert r.status_code == 201 and r.json()["role"] == "kitchen" and r.json()["status"] == "active"
    assert manager.post("/api/admin/staff", json={"name": "No Phone", "email": "np@cafe.uz", "role": "courier", "password": "secret12"}).status_code == 422
    assert manager.post("/api/admin/staff", json={"name": "Dup", "email": "BOBUR@cafe.uz", "role": "kitchen", "password": "secret12"}).status_code == 409
    bid = r.json()["id"]
    assert manager.patch(f"/api/admin/staff/{bid}", json={"role": "courier"}).status_code == 422          # becoming a courier needs a phone
    assert manager.patch(f"/api/admin/staff/{bid}", json={"role": "courier", "phone": "+998 90 000 11 22"}).json()["role"] == "courier"
    me = next(s["id"] for s in manager.get("/api/admin/staff").json()["items"] if s["role"] == "manager")
    assert manager.patch(f"/api/admin/staff/{me}", json={"status": "blocked"}).json()["code"] == "cannot_change_self"
    assert manager.patch("/api/admin/staff/9999", json={"status": "blocked"}).status_code == 404
    assert kitchen.post("/api/admin/staff", json={"name": "Hack", "email": "h@cafe.uz", "role": "manager", "password": "secret12"}).status_code == 403
    q = manager.get("/api/admin/staff", params={"q": "00 11"}).json()["items"]                               # search by phone digits
    assert [s["email"] for s in q] == ["bobur@cafe.uz"]


def test_a_demoted_manager_loses_the_admin_panel_at_once(manager):
    manager.post("/api/admin/staff", json={"name": "Second Manager", "email": "m2@cafe.uz", "role": "manager", "password": "secret12"})
    m2 = TestClient(app); assert m2.post("/api/auth/login", json={"email": "m2@cafe.uz", "password": "secret12"}).status_code == 200
    first = next(s["id"] for s in manager.get("/api/admin/staff").json()["items"] if s["email"] == "manager@cafe.local")
    assert m2.patch(f"/api/admin/staff/{first}", json={"role": "kitchen"}).status_code == 200
    assert manager.get("/api/admin/staff").status_code == 401                    # a role change ends the old session at once
    again = TestClient(app); again.post("/api/auth/login", json={"email": "manager@cafe.local", "password": "manager123"})
    assert again.get("/api/kitchen/queue").status_code == 200 and again.get("/api/admin/staff").status_code == 403


def test_chef_stock_names_follow_the_chefs_language(kitchen):
    from app import db

    from .conftest import add_batch, add_ingredient
    i = add_ingredient("Chicken", "g", low=100); add_batch(i, 50, days=3)
    with db.tx() as c:
        c.execute("INSERT INTO translations (entity, entity_id, lang, field, value) VALUES ('ingredient', %s, 'uz', 'name', 'Tovuq')", (i,))
    s = kitchen.get("/api/kitchen/stock", headers={"Accept-Language": "uz"}).json()
    assert s["ingredients"][0]["name"] == "Tovuq" and s["expiring"][0]["name"] == "Tovuq"
    assert kitchen.get("/api/kitchen/stock", headers={"Accept-Language": "en"}).json()["ingredients"][0]["name"] == "Chicken"
