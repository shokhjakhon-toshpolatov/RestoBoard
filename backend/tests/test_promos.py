"""Promo codes: validation rules, discount maths, totals/reports net of discount, manager CRUD."""
from datetime import date, timedelta

from app import db

from .conftest import add_dish, place


def make(manager, **kw):
    body = {"code": "save10", "kind": "percent", "value": 10}
    body.update(kw)
    r = manager.post("/api/admin/promos", json=body)
    assert r.status_code == 201, r.text
    return r.json()


def check(client, code, menu_id, qty=1, channel="dine_in"):
    return client.post("/api/promo/check", json={"code": code, "channel": channel, "items": [{"menu_id": menu_id, "qty": qty}]})


def test_percent_code_discounts_items_and_total(manager, anon):
    dish = add_dish(price=50000)
    p = make(manager)
    assert p["code"] == "SAVE10" and p["uses"] == 0
    r = check(anon, " save10 ", dish, qty=3)                      # case / space insensitive
    assert r.status_code == 200 and float(r.json()["discount"]) == 15000
    o = place(anon, dish, qty=3, promo_code="Save10")
    assert float(o["discount"]) == 15000 and float(o["total"]) == 135000
    row = manager.get("/api/admin/promos").json()[0]
    assert row["uses"] == 1 and float(row["discount_given"]) == 15000


def test_amount_code_never_exceeds_subtotal_and_skips_delivery_fee(manager, anon):
    dish = add_dish(price=40000)
    make(manager, code="BIG", kind="amount", value=999999)
    o = anon.post("/api/orders", json={"channel": "delivery", "customer_name": "A", "customer_phone": "+998901234567",
                                       "delivery_address": "x", "items": [{"menu_id": dish, "qty": 1}], "promo_code": "big"}).json()
    assert float(o["discount"]) == 40000 and float(o["total"]) == 10000     # only the 10 000 delivery fee is left


def test_rules_reject_with_stable_codes(manager, anon):
    dish = add_dish(price=20000)
    today = date.today()
    make(manager, code="OFF", active=False)
    make(manager, code="SOON", starts_on=str(today + timedelta(days=3)))
    make(manager, code="OLD", starts_on=str(today - timedelta(days=9)), ends_on=str(today - timedelta(days=2)))
    make(manager, code="ONLINE", channels=["pickup", "delivery"])
    make(manager, code="MIN", min_order=50000)
    expect = {"NOPE": "promo_not_found", "OFF": "promo_not_found", "SOON": "promo_not_started", "OLD": "promo_expired",
              "ONLINE": "promo_wrong_channel", "MIN": "promo_min_order"}
    for code, err in expect.items():
        r = check(anon, code, dish)
        assert r.json()["code"] == err, (code, r.text)
        # the order endpoint enforces the same rules, so a stale cart cannot sneak a discount through
        b = {"channel": "dine_in", "table_no": 1, "table_token": "tok1", "items": [{"menu_id": dish, "qty": 1}], "note": "", "promo_code": code}
        assert anon.post("/api/orders", json=b).json()["code"] == err
    assert check(anon, "MIN", dish, qty=3).status_code == 200


def test_max_uses_counts_live_orders_and_cancel_frees_a_use(manager, anon, kitchen):
    dish = add_dish(price=10000)
    make(manager, code="ONCE", max_uses=1)
    o = place(anon, dish, promo_code="ONCE")
    assert check(anon, "ONCE", dish).json()["code"] == "promo_used_up"
    assert anon.post(f"/api/orders/{o['order_id']}/cancel", json={}, headers={"X-Order-Token": o["guest_token"]}).status_code == 200
    assert check(anon, "ONCE", dish).status_code == 200


def test_revenue_reports_are_net_of_discount(manager, anon, kitchen):
    dish = add_dish(price=100000)
    make(manager, code="HALF", value=50)
    o = place(anon, dish, promo_code="HALF")
    oid = o["order_id"]
    for a in ("accept", "start", "ready", "served"):
        assert kitchen.post(f"/api/kitchen/orders/{oid}/{a}").status_code == 200
    assert manager.post(f"/api/admin/orders/{oid}/pay", json={"method": "cash"}).status_code == 200
    s = manager.get("/api/reports/summary").json()
    assert float(s["revenue"]) == 50000
    order = anon.get(f"/api/orders/{oid}", headers={"X-Order-Token": o["guest_token"]}).json()
    assert order["promo_code"] == "HALF" and float(order["discount"]) == 50000 and float(order["total"]) == 50000


def test_manager_crud_and_validation(manager, anon):
    assert manager.post("/api/admin/promos", json={"code": "x", "kind": "percent", "value": 5}).json()["code"] == "promo_code_format"
    assert manager.post("/api/admin/promos", json={"code": "TOO", "kind": "percent", "value": 150}).json()["code"] == "promo_percent_range"
    p = make(manager, code="EDIT")
    assert manager.post("/api/admin/promos", json={"code": "edit", "kind": "amount", "value": 1}).json()["code"] == "promo_exists"
    u = manager.put(f"/api/admin/promos/{p['id']}", json={"code": "EDIT2", "kind": "amount", "value": 5000, "active": False}).json()
    assert (u["code"], u["kind"], u["active"]) == ("EDIT2", "amount", False)
    assert anon.get("/api/admin/promos").status_code in (401, 403)
    # unused codes can be deleted; used ones only switched off
    assert manager.delete(f"/api/admin/promos/{p['id']}").status_code == 204
    dish = add_dish(price=10000)
    used = make(manager, code="USED")
    place(anon, dish, promo_code="USED")
    assert manager.delete(f"/api/admin/promos/{used['id']}").json()["code"] == "promo_in_use"
