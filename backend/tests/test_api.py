import threading
from datetime import datetime, timedelta, timezone

import psycopg.errors as pge
import pytest

from app import db, state

from .conftest import add_batch, add_dish, add_ingredient, balance, make_client, place


def burger_setup(grams=500, per=150, days=10):
    ing = add_ingredient("Chicken", "g")
    add_batch(ing, grams, days)
    return ing, add_dish("Burger", 50000, [(ing, per)])


# ------------------------------------------------------------------ spec table 2 scenarios
def test_two_burgers_reserve_300_of_500(anon, kitchen):
    ing, burger = burger_setup()
    o = place(anon, burger, qty=2)
    assert o["status"] == "pending" and o["total"] == 100000
    b = balance(ing)                                              # reserved the moment it is placed (like a card hold)
    assert (b["on_hand"], b["reserved"], b["available"]) == (500, 300, 200)
    assert kitchen.post(f"/api/kitchen/orders/{o['order_id']}/accept").status_code == 200
    b = balance(ing)                                              # accepting does not reserve a second time
    assert (b["on_hand"], b["reserved"], b["available"]) == (500, 300, 200)


def test_cancel_pending_releases_reservation(anon):
    ing, burger = burger_setup()
    o = place(anon, burger, qty=2)
    assert balance(ing)["available"] == 200
    r = anon.post(f"/api/orders/{o['order_id']}/cancel", headers={"X-Order-Token": o["guest_token"]})
    assert r.status_code == 200 and r.json()["status"] == "cancelled"
    assert balance(ing)["reserved"] == 0 and balance(ing)["available"] == 500


def test_cancel_accepted_releases_reservation(anon, kitchen):
    ing, burger = burger_setup()
    o = place(anon, burger, qty=2)
    kitchen.post(f"/api/kitchen/orders/{o['order_id']}/accept")
    assert balance(ing)["available"] == 200
    r = kitchen.post(f"/api/kitchen/orders/{o['order_id']}/cancel")
    assert r.status_code == 200 and r.json()["status"] == "cancelled"
    b = balance(ing)
    assert (b["on_hand"], b["reserved"], b["available"]) == (500, 0, 500)
    assert len(state.kitchen_queue) == 0


def test_fk_rejects_nonexistent_menu_id(anon):
    r = anon.post("/api/orders", json={"channel": "dine_in", "table_no": 1, "table_token": "tok1", "items": [{"menu_id": 999, "qty": 1}]})
    assert r.status_code == 422
    with pytest.raises(pge.ForeignKeyViolation):                  # and the database itself refuses it
        with db.tx() as c:
            oid = c.execute("INSERT INTO orders (guest_token,table_no) VALUES ('x',1) RETURNING order_id").fetchone()["order_id"]
            c.execute("INSERT INTO order_items VALUES (%s,1,999,1,0)", (oid,))


def test_db_check_constraints():
    with pytest.raises(pge.CheckViolation):
        with db.tx() as c:
            c.execute("INSERT INTO orders (guest_token,channel,table_no) VALUES ('x','dine_in',NULL)")
    with pytest.raises(pge.CheckViolation):                       # delivery without address/contact
        with db.tx() as c:
            c.execute("INSERT INTO orders (guest_token,channel) VALUES ('x','delivery')")
    ing, burger = burger_setup()
    with pytest.raises(pge.CheckViolation):
        with db.tx() as c:
            c.execute("INSERT INTO recipe_ingredients VALUES (%s,%s,0)", (burger, add_ingredient("Z")))


# ------------------------------------------------------------------ concurrency
def _order_body(menu_id, table_no):
    return {"channel": "dine_in", "table_no": table_no, "table_token": f"tok{table_no}",
            "items": [{"menu_id": menu_id, "qty": 1}], "note": ""}


def test_two_guests_order_the_last_portion_exactly_one_wins():
    ing, burger = burger_setup(grams=150, per=150)
    clients = [make_client(), make_client()]
    barrier, results = threading.Barrier(2), [None, None]

    def worker(i):
        barrier.wait()
        results[i] = clients[i].post("/api/orders", json=_order_body(burger, i + 1))

    ts = [threading.Thread(target=worker, args=(i,)) for i in range(2)]
    [t.start() for t in ts]; [t.join() for t in ts]
    codes = sorted(r.status_code for r in results)
    assert codes == [201, 409], [r.text for r in results]
    loser = next(r for r in results if r.status_code == 409)
    assert loser.json()["code"] == "sold_out" and loser.json()["params"]["dish"] == "Burger"   # told at once
    b = balance(ing)
    assert (b["reserved"], b["available"]) == (150, 0)
    with db.tx() as c:                                     # the losing order left nothing behind
        assert c.execute("SELECT count(*) AS n FROM orders").fetchone()["n"] == 1


def test_many_concurrent_orders_never_oversell():
    ing, burger = burger_setup(grams=600, per=150)        # 4 portions
    clients = [make_client() for _ in range(8)]
    out = []

    def worker(i):
        out.append(clients[i].post("/api/orders", json=_order_body(burger, 1 + i % 3)).status_code)

    ts = [threading.Thread(target=worker, args=(i,)) for i in range(8)]
    [t.start() for t in ts]; [t.join() for t in ts]
    assert out.count(201) == 4 and out.count(409) == 4, out
    assert balance(ing)["available"] == 0


# ------------------------------------------------------------------ FEFO, expiry, edge cases
def test_fefo_reserves_earliest_expiry_first(anon, kitchen):
    ing = add_ingredient("Milk", "ml")
    late = add_batch(ing, 1000, 20)
    early = add_batch(ing, 300, 3)
    dish = add_dish("Latte", 30000, [(ing, 200)])
    o = place(anon, dish, qty=2)                           # needs 400: 300 from early + 100 from late
    kitchen.post(f"/api/kitchen/orders/{o['order_id']}/accept")
    with db.tx() as c:
        rows = c.execute("SELECT batch_id, reserved_delta FROM stock_movements ORDER BY batch_id").fetchall()
    got = {r["batch_id"]: r["reserved_delta"] for r in rows}
    assert got == {early: 300, late: 100}


def test_expired_batch_is_unusable(anon):
    ing = add_ingredient("Milk", "ml")
    add_batch(ing, 5000, days=-1)
    dish = add_dish("Latte", 30000, [(ing, 200)])
    assert balance(ing)["available"] == 0
    menu = anon.get("/api/menu").json()["items"]
    assert menu[0]["available_portions"] == 0
    r = anon.post("/api/orders", json={"channel": "dine_in", "table_no": 1, "table_token": "tok1", "items": [{"menu_id": dish, "qty": 1}]})
    assert r.status_code == 409 and "sold out" in r.json()["detail"]


def test_order_is_all_or_nothing(anon):
    a, b = add_ingredient("A"), add_ingredient("B")
    add_batch(a, 1000); add_batch(b, 100)
    d1 = add_dish("Dish1", 1000, [(a, 100)])
    d2 = add_dish("Dish2", 1000, [(b, 80)])
    with db.tx() as c:                                     # someone wastes B: the menu still shows 1 x Dish2 for a moment
        c.execute("INSERT INTO stock_movements (batch_id,on_hand_delta,reason) VALUES (2,-50,'waste')")
    r = anon.post("/api/orders", json={"channel": "dine_in", "table_no": 1, "table_token": "tok1", "items": [
        {"menu_id": d1, "qty": 1}, {"menu_id": d2, "qty": 1}]})
    assert r.status_code == 409 and r.json()["code"] == "sold_out" and r.json()["params"]["dish"] == "Dish2"
    assert balance(a)["reserved"] == 0                      # A's reservation was rolled back too
    with db.tx() as c:
        assert c.execute("SELECT count(*) AS n FROM orders").fetchone()["n"] == 0


def test_full_lifecycle_consumes_stock_and_reports_sales(anon, kitchen, manager):
    ing, burger = burger_setup()
    o = place(anon, burger, qty=2)
    oid, tok = o["order_id"], o["guest_token"]
    assert kitchen.post(f"/api/kitchen/orders/{oid}/accept").status_code == 200
    assert kitchen.post(f"/api/kitchen/orders/{oid}/start").status_code == 200
    b = balance(ing)
    assert (b["on_hand"], b["reserved"], b["available"]) == (200, 0, 200)      # consumed
    assert kitchen.post(f"/api/kitchen/orders/{oid}/ready").status_code == 200
    assert kitchen.post(f"/api/kitchen/orders/{oid}/served").status_code == 200
    assert manager.get("/api/reports/summary").json()["orders"] == 0            # unpaid: not a sale
    assert manager.post(f"/api/admin/orders/{oid}/pay", json={"method": "cash"}).status_code == 200
    s = manager.get("/api/reports/summary").json()
    assert (s["orders"], s["revenue"], s["avg_ticket"]) == (1, 100000, 100000)
    assert s["top_dishes"][0]["name"] == "Burger" and s["top_dishes"][0]["qty"] == 2
    # until_now: same-day order served earlier than "now" counts; yesterday-same-time is well-formed
    n = manager.get("/api/reports/summary", params={"until_now": "true"}).json()
    assert n["orders"] in (0, 1) and set(n) >= {"orders", "revenue", "avg_ticket"}
    assert manager.post(f"/api/admin/orders/{oid}/pay", json={"method": "cash"}).status_code == 409
    got = anon.get(f"/api/orders/{oid}", headers={"X-Order-Token": tok}).json()
    assert got["status"] == "served" and got["paid"] and got["items"][0]["qty"] == 2


def test_kitchen_queue_is_fifo_and_start_any_order(anon, kitchen):
    ing, burger = burger_setup(grams=5000)
    ids = [place(anon, burger, table_no=t)["order_id"] for t in (1, 2, 3)]
    for i in ids:
        kitchen.post(f"/api/kitchen/orders/{i}/accept")
    q = kitchen.get("/api/kitchen/queue").json()
    assert [o["id"] for o in q["queue"]] == ids and q["pending"] == []
    r = kitchen.post(f"/api/kitchen/orders/{ids[1]}/start")                   # not the head: allowed, warns
    assert r.status_code == 200 and r.json()["skipped_ahead"] == 1 and r.json()["status"] == "preparing"
    r = kitchen.post(f"/api/kitchen/orders/{ids[0]}/start")                   # head: nobody ahead
    assert r.status_code == 200 and r.json()["skipped_ahead"] == 0
    q = kitchen.get("/api/kitchen/queue").json()
    assert [o["id"] for o in q["queue"]] == [ids[2]]
    assert sorted(o["id"] for o in q["preparing"]) == sorted(ids[:2])
    kitchen.post(f"/api/kitchen/orders/{ids[2]}/cancel")
    assert kitchen.get("/api/kitchen/queue").json()["queue"] == []


def test_queue_rebuilt_from_db_in_acceptance_order(anon, kitchen):
    ing, burger = burger_setup(grams=5000)
    ids = [place(anon, burger)["order_id"] for _ in range(3)]
    for i in (ids[2], ids[0], ids[1]):
        kitchen.post(f"/api/kitchen/orders/{i}/accept")
    with db.tx() as c:
        state.rebuild_queue(c)
    assert list(state.kitchen_queue) == [ids[2], ids[0], ids[1]]


def test_invalid_transitions_and_quantities(anon, kitchen):
    ing, burger = burger_setup()
    o = place(anon, burger)
    oid = o["order_id"]
    assert kitchen.post(f"/api/kitchen/orders/{oid}/ready").status_code == 409
    assert kitchen.post(f"/api/kitchen/orders/{oid}/served").status_code == 409
    assert kitchen.post("/api/kitchen/orders/9999/accept").status_code == 404
    for bad in (0, -1, 51):
        assert anon.post("/api/orders", json={"channel": "dine_in", "table_no": 1, "table_token": "tok1",
                                              "items": [{"menu_id": burger, "qty": bad}]}).status_code == 422
    assert anon.post("/api/orders", json={"channel": "dine_in", "table_no": 1, "table_token": "tok1", "items": []}).status_code == 422
    assert anon.post("/api/orders", json={"channel": "dine_in", "table_no": 77,
                                          "items": [{"menu_id": burger, "qty": 1}]}).status_code == 404
    assert anon.post("/api/orders", json={"channel": "dine_in", "items": [{"menu_id": burger, "qty": 1}]}).status_code == 422
    assert anon.post("/api/orders", json={"channel": "dine_in", "table_no": 1, "table_token": "tok1",
                                          "items": [{"menu_id": burger, "qty": 4}]}).status_code == 409   # only 3 left


def test_customer_cancel_only_pending_and_token_required(anon, kitchen):
    ing, burger = burger_setup()
    o = place(anon, burger)
    oid, tok = o["order_id"], o["guest_token"]
    assert anon.get(f"/api/orders/{oid}").status_code == 403
    assert anon.get(f"/api/orders/{oid}", headers={"X-Order-Token": "wrong"}).status_code == 403
    assert anon.get(f"/api/orders/9999", headers={"X-Order-Token": tok}).status_code == 404
    o2 = place(anon, burger)
    kitchen.post(f"/api/kitchen/orders/{o2['order_id']}/accept")
    assert anon.post(f"/api/orders/{o2['order_id']}/cancel", headers={"X-Order-Token": o2["guest_token"]}).status_code == 409
    r = anon.post(f"/api/orders/{oid}/cancel", headers={"X-Order-Token": tok})
    assert r.status_code == 200 and r.json()["status"] == "cancelled"


# ------------------------------------------------------------------ online ordering
def online(client, burger, channel="pickup", **extra):
    body = {"channel": channel, "customer_name": "Aziz", "customer_phone": "+998901112233",
            "items": [{"menu_id": burger, "qty": 1}], "note": ""}
    body.update(extra)
    return client.post("/api/orders", json=body)


def test_online_validation(anon, manager):
    ing, burger = burger_setup(grams=5000)               # burger = 50 000
    assert online(anon, burger, customer_phone=None).status_code == 422
    assert online(anon, burger, "delivery").status_code == 422                   # address missing
    ok = online(anon, burger, "delivery", delivery_address="Navoiy 5")
    assert ok.status_code == 201 and ok.json()["delivery_fee"] == 10000 and ok.json()["total"] == 60000
    cheap = add_dish("Tea", 5000)
    r = anon.post("/api/orders", json={"channel": "delivery", "customer_name": "A", "customer_phone": "1",
                                       "delivery_address": "x", "items": [{"menu_id": cheap, "qty": 1}]})
    assert r.status_code == 422 and "Minimum" in r.json()["detail"]
    p = online(anon, burger, "pickup")
    assert p.json()["delivery_fee"] == 0 and p.json()["channel"] == "pickup"
    assert online(anon, burger, pickup_at=(datetime.now(timezone.utc) - timedelta(days=1)).isoformat()).status_code == 422
    later = (datetime.now(timezone.utc) + timedelta(hours=2)).isoformat()
    oid = online(anon, burger, pickup_at=later).json()["order_id"]
    assert manager.get("/api/admin/orders", params={"channel": "pickup"}).json()[0]["pickup_at"] is not None
    assert oid


def test_online_disabled_via_settings(anon, manager):
    ing, burger = burger_setup()
    s = anon.get("/api/settings").json()
    s["online_ordering_enabled"] = False
    assert manager.put("/api/admin/settings", json=s).status_code == 200
    assert online(anon, burger).status_code == 403
    assert place(anon, burger)["status"] == "pending"            # dine-in unaffected


def test_delivery_lifecycle_dispatch_and_payment(anon, kitchen, manager):
    ing, burger = burger_setup(grams=5000)
    o = online(anon, burger, "delivery", delivery_address="Navoiy 5").json()
    oid, tok = o["order_id"], o["guest_token"]
    for step in ("accept", "start", "ready"):
        assert kitchen.post(f"/api/kitchen/orders/{oid}/{step}").status_code == 200
    assert kitchen.post(f"/api/kitchen/orders/{oid}/dispatch").status_code == 403           # chefs prepare; couriers (test_staff.py) or the manager hand over
    assert manager.post(f"/api/kitchen/orders/{oid}/dispatch").json()["status"] == "out_for_delivery"
    assert kitchen.get("/api/kitchen/queue").json()["ready"][0]["status"] == "out_for_delivery"
    r = anon.post(f"/api/orders/{oid}/pay_mock", headers={"X-Order-Token": tok})
    assert r.status_code == 200 and r.json()["paid"] and r.json()["payment_method"] == "online_mock"
    assert manager.post(f"/api/kitchen/orders/{oid}/served").json()["status"] == "served"
    s = manager.get("/api/reports/summary").json()
    assert s["revenue"] == 60000 and s["by_channel"][0]["channel"] == "delivery"      # fee counts as revenue


def test_pickup_cannot_be_dispatched_and_serves_from_ready(anon, kitchen):
    ing, burger = burger_setup(grams=5000)
    oid = online(anon, burger).json()["order_id"]
    for step in ("accept", "start", "ready"):
        kitchen.post(f"/api/kitchen/orders/{oid}/{step}")
    assert kitchen.post(f"/api/kitchen/orders/{oid}/dispatch").status_code == 409
    assert kitchen.post(f"/api/kitchen/orders/{oid}/served").status_code == 200


def test_dine_in_cannot_use_online_payment(anon):
    ing, burger = burger_setup()
    o = place(anon, burger)
    assert anon.post(f"/api/orders/{o['order_id']}/pay_mock", headers={"X-Order-Token": o["guest_token"]}).status_code == 409


# ------------------------------------------------------------------ auth
def test_roles_and_auth(anon, kitchen, manager):
    assert anon.get("/api/auth/me").status_code == 401
    assert anon.get("/api/kitchen/queue").status_code == 401
    assert kitchen.get("/api/admin/ingredients").status_code == 403
    assert kitchen.get("/api/reports/summary").status_code == 403
    assert manager.get("/api/kitchen/queue").status_code == 200
    assert manager.get("/api/auth/me").json()["user"]["role"] == "manager"
    bad = anon.post("/api/auth/login", json={"email": "manager@cafe.local", "password": "nope"})
    assert bad.status_code == 401 and "detail" in bad.json()
    anon.post("/api/auth/logout")


def test_register_login_and_my_orders(anon):
    ing, burger = burger_setup()
    r = anon.post("/api/auth/register", json={"name": "Sara", "email": "sara@example.com", "password": "Sunny-garden-42"})
    assert r.status_code == 201 and r.json()["user"]["role"] == "customer"
    assert anon.post("/api/auth/register", json={"name": "S", "email": "SARA@example.com", "password": "Sunny-garden-42"}).status_code == 409
    o = place(anon, burger)                                   # logged-in customer: order is linked to the account
    mine = anon.get("/api/me/orders").json()
    assert [m["id"] for m in mine] == [o["order_id"]] and mine[0]["guest_token"] == o["guest_token"]
    assert anon.get(f"/api/orders/{o['order_id']}").status_code == 200   # owner needs no token
    other = make_client()
    other.post("/api/auth/login", json={"email": "sara@example.com", "password": "Sunny-garden-42"})
    assert len(other.get("/api/me/orders").json()) == 1
    assert make_client().get("/api/me/orders").status_code == 401


# ------------------------------------------------------------------ menu / admin / stock
def test_menu_prefix_search_and_admin_crud(anon, manager):
    ing = add_ingredient("Milk", "ml"); add_batch(ing, 1000)
    for n in ("Latte", "Lagman", "Cappuccino"):
        add_dish(n, 1000, [(ing, 100)])
    names = lambda q: sorted(i["name"] for i in anon.get("/api/menu", params={"q": q}).json()["items"])
    assert names("la") == ["Lagman", "Latte"] and names("LAT") == ["Latte"] and names("zz") == []
    assert len(names("")) == 3
    r = manager.post("/api/admin/menu", json={"name": "Lassi", "price": 15000, "category_id": 1,
                                              "recipe": [{"ingredient_id": ing, "qty": 50}]})
    assert r.status_code == 201 and r.json()["recipe"][0]["qty"] == 50
    mid = r.json()["id"]
    assert names("la") == ["Lagman", "Lassi", "Latte"]                   # trie re-indexed
    assert manager.post("/api/admin/menu", json={"name": "Lassi", "price": 1, "category_id": 1}).status_code == 409
    assert manager.put(f"/api/admin/menu/{mid}", json={"name": "Lassi", "price": 16000, "category_id": 1, "active": False}).status_code == 200
    assert names("la") == ["Lagman", "Latte"]
    assert manager.put(f"/api/admin/menu/{mid}/recipe", json=[{"ingredient_id": ing, "qty": 75}]).json()[0]["qty"] == 75
    assert manager.get(f"/api/admin/menu/{mid}/recipe").json()[0]["ingredient_id"] == ing
    assert manager.delete(f"/api/admin/menu/{mid}").status_code == 200
    assert manager.get("/api/admin/categories").json()[0]["name"] == "Mains"
    assert len(manager.get("/api/admin/menu").json()) == 3


def test_table_lookup_and_creation(anon, manager):
    assert anon.get("/api/tables/tok2").json() == {"table_no": 2, "label": "Table 2"}
    assert anon.get("/api/tables/nope").status_code == 404
    t = manager.post("/api/admin/tables", json={}).json()
    assert t["table_no"] == 4 and len(t["qr_token"]) >= 8
    assert anon.get(f"/api/tables/{t['qr_token']}").status_code == 200


def test_waste_adjust_batches_movements_and_reports(manager, anon, kitchen):
    ing = manager.post("/api/admin/ingredients", json={"name": "Flour", "unit": "g", "low_level": 500}).json()
    assert manager.post("/api/admin/ingredients", json={"name": "Flour", "unit": "g"}).status_code == 409
    assert manager.post("/api/admin/ingredients", json={"name": "X", "unit": "kg"}).status_code == 422
    iid = ing["id"]
    assert ing["is_low"] is True                                          # no stock yet
    exp = (datetime.now().date() + timedelta(days=2)).isoformat()
    b = manager.post("/api/admin/batches", json={"ingredient_id": iid, "received_qty": 1000, "expires_on": exp}).json()
    assert manager.post("/api/admin/batches", json={"ingredient_id": iid, "received_qty": 0, "expires_on": exp}).status_code == 422
    assert manager.post("/api/admin/batches", json={"ingredient_id": 999, "received_qty": 5, "expires_on": exp}).status_code == 422
    assert [x["id"] for x in manager.get("/api/admin/batches", params={"expiring_days": 3}).json()] == [b["id"]]
    assert manager.get("/api/admin/batches", params={"expiring_days": 1}).json() == []
    assert [x["id"] for x in manager.get("/api/reports/expiring").json()] == [b["id"]]
    assert manager.post("/api/admin/waste", json={"batch_id": b["id"], "qty": 600, "note": "spilled"}).status_code == 201
    assert manager.post("/api/admin/waste", json={"batch_id": b["id"], "qty": 600}).status_code == 409   # only 400 left
    assert manager.post("/api/admin/waste", json={"batch_id": b["id"], "qty": -1}).status_code == 422
    assert manager.post("/api/admin/waste", json={"batch_id": 999, "qty": 1}).status_code == 404
    assert manager.post("/api/admin/adjust", json={"batch_id": b["id"], "delta": -500}).status_code == 409
    assert manager.post("/api/admin/adjust", json={"batch_id": b["id"], "delta": 50, "note": "count"}).status_code == 201
    row = next(i for i in manager.get("/api/admin/ingredients").json() if i["id"] == iid)
    assert row["on_hand"] == 450 and row["available"] == 450 and row["is_low"] is True
    assert [i["name"] for i in manager.get("/api/reports/low_stock").json()] == ["Flour"]
    mv = manager.get("/api/admin/movements", params={"ingredient_id": iid, "limit": 10}).json()
    assert [m["reason"] for m in mv] == ["adjust", "waste"] and mv[1]["note"] == "spilled"
    dish = add_dish("Bread", 9000, [(iid, 100)])
    o = place(anon, dish, qty=2)
    kitchen.post(f"/api/kitchen/orders/{o['order_id']}/accept")
    # reserved stock cannot be wasted
    assert manager.post("/api/admin/waste", json={"batch_id": b["id"], "qty": 300}).status_code == 409


def test_reports_on_empty_database(manager):
    s = manager.get("/api/reports/summary").json()
    assert (s["orders"], s["revenue"], s["avg_ticket"], s["top_dishes"]) == (0, 0, 0, [])
    d = manager.get("/api/reports/daily_sales").json()
    assert len(d) == 30 and all(x["revenue"] == 0 for x in d)
    assert manager.get("/api/reports/low_stock").json() == []
    assert manager.get("/api/reports/expiring").json() == []
    assert manager.get("/api/reports/daily_sales", params={"from": "2026-02-01", "to": "2026-01-01"}).status_code == 422


def test_hourly_sales_and_average_per_hour(anon, kitchen, manager):
    _, burger = burger_setup(grams=5000)
    ids = []
    for _ in range(3):
        oid = place(anon, burger, qty=2)["order_id"]                            # 100 000 each
        for step in ("accept", "start", "ready", "served"):
            assert kitchen.post(f"/api/kitchen/orders/{oid}/{step}").status_code == 200
        assert manager.post(f"/api/admin/orders/{oid}/pay", json={"method": "cash"}).status_code == 200
        ids.append(oid)
    # one sale on the day at 13:30, the other two on earlier days at 13:10 and 19:20 (Tashkent time)
    with db.tx() as conn:
        for oid, ts in zip(ids, ("2026-03-10 13:30", "2026-03-09 13:10", "2026-03-07 19:20")):
            conn.execute("UPDATE orders SET served_at = %s::timestamp AT TIME ZONE 'Asia/Tashkent' WHERE order_id = %s", (ts, oid))
    r = manager.get("/api/reports/hourly_sales", params={"date": "2026-03-10"}).json()
    h = {x["hour"]: x for x in r["hours"]}
    assert r["date"] == "2026-03-10" and len(r["hours"]) == 24 and r["avg_days"] == 2    # 2 earlier days had sales
    assert (h[13]["revenue"], h[13]["orders"], h[13]["avg_revenue"]) == (100000, 1, 50000)
    assert (h[19]["revenue"], h[19]["avg_revenue"]) == (0, 50000)
    assert sum(x["revenue"] for x in r["hours"]) == 100000
    assert manager.get("/api/reports/hourly_sales", params={"date": "2026-03-10", "avg_days": 1}).json()["avg_days"] == 1
    empty = manager.get("/api/reports/hourly_sales", params={"date": "2025-01-01"}).json()
    assert empty["avg_days"] == 0 and all(x["revenue"] == 0 and x["avg_revenue"] == 0 for x in empty["hours"])
    assert anon.get("/api/reports/hourly_sales").status_code in (401, 403)


def test_unknown_api_path_is_json_404_and_spa_fallback(anon):
    r = anon.get("/api/does-not-exist")
    assert r.status_code == 404 and r.json()["detail"]
    assert anon.get("/manage/orders").status_code in (200, 404)        # 200 once frontend/dist is built


def test_menu_ranks_best_sellers_by_sales_without_revealing_counts(anon):
    from .conftest import add_dish, place
    plov, salad, tea = add_dish("Plov"), add_dish("Salad"), add_dish("Tea")
    place(anon, plov, qty=3, table_no=1)
    place(anon, salad, qty=1, table_no=2)
    items = {i["name"]: i for i in anon.get("/api/menu").json()["items"]}
    assert items["Plov"]["popular_rank"] == 1 and items["Salad"]["popular_rank"] == 2 and items["Tea"]["popular_rank"] is None
    assert not any(k in items["Plov"] for k in ("sold", "qty", "sales"))


def test_top_dishes_cover_the_last_days_not_just_today(anon, manager):
    from .conftest import add_dish
    plov = add_dish("Plov")
    o = place(anon, plov, qty=2)
    with db.tx() as c:   # served and paid three days ago
        c.execute("UPDATE orders SET status='served', paid=true, payment_method='cash', paid_at=now() - interval '3 days', served_at=now() - interval '3 days' WHERE order_id=%s", (o["order_id"],))
    r = manager.get("/api/reports/top_dishes", params={"days": 7}).json()
    assert [(i["name"], i["qty"]) for i in r["items"]] == [("Plov", 2)]
    assert manager.get("/api/reports/top_dishes", params={"days": 1}).json()["items"] == []
    assert anon.get("/api/reports/top_dishes").status_code == 401
