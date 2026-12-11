"""Operations features: kitchen flexibility, table tabs, purchasing, stock counts, costing, menu info."""
from datetime import date, timedelta
from decimal import Decimal

import pytest

from app import db, state
from app.dsa.queue import LinkedQueue

from .conftest import add_batch, add_dish, add_ingredient, balance, place
from .test_api import burger_setup

D = Decimal


def accept_all(kitchen, ids):
    for i in ids:
        assert kitchen.post(f"/api/kitchen/orders/{i}/accept").status_code == 200


# ------------------------------------------------------------------------------------------ 1. kitchen
def test_linked_queue_index_and_remove_any_node():
    q = LinkedQueue()
    for i in range(5):
        q.enqueue(i)
    assert q.index(3) == 3 and q.index(99) == -1
    assert q.remove(2) and list(q) == [0, 1, 3, 4]
    assert q.remove(4) and q._tail.value == 3
    q.enqueue(9)
    assert list(q) == [0, 1, 3, 9] and q.dequeue() == 0


def test_start_non_head_reports_skipped_ahead(anon, kitchen):
    ing, burger = burger_setup(grams=5000)
    ids = [place(anon, burger, table_no=t)["order_id"] for t in (1, 2, 3)]
    accept_all(kitchen, ids)
    r = kitchen.post(f"/api/kitchen/orders/{ids[2]}/start")
    assert r.status_code == 200 and r.json()["skipped_ahead"] == 2
    assert [o["id"] for o in kitchen.get("/api/kitchen/queue").json()["queue"]] == ids[:2]
    assert kitchen.post(f"/api/kitchen/orders/{ids[2]}/start").status_code == 409      # already preparing


def test_station_shown_on_kitchen_items(anon, kitchen, manager):
    r = manager.put("/api/admin/categories/1", json={"name": "Mains", "station": "hot"})
    assert r.status_code == 200 and r.json()["station"] == "hot"
    assert manager.put("/api/admin/categories/1", json={"name": "Mains", "station": "Bad Station"}).status_code == 422
    ing, burger = burger_setup()
    oid = place(anon, burger)["order_id"]
    q = kitchen.get("/api/kitchen/queue").json()
    assert q["pending"][0]["items"][0]["station"] == "hot"


# ------------------------------------------------------------------------------------------ 2. tabs
def test_dine_in_orders_share_one_session_and_pay_closes_it(anon, kitchen, manager):
    ing, burger = burger_setup(grams=5000)
    a = place(anon, burger, qty=1, table_no=1)
    b = place(anon, burger, qty=2, table_no=1)
    tab = anon.get("/api/tables/tok1/session").json()
    assert tab["table_no"] == 1 and len(tab["session"]["orders"]) == 2 and tab["session"]["total"] == 150000
    assert anon.get("/api/tables/tok2/session").json()["session"] is None
    sid = tab["session"]["id"]
    # cannot pay while orders are in progress
    assert manager.post(f"/api/admin/table-sessions/{sid}/pay", json={"method": "cash"}).status_code == 409
    for o in (a, b):
        i = o["order_id"]
        for step in ("accept", "start", "ready", "served"):
            assert kitchen.post(f"/api/kitchen/orders/{i}/{step}").status_code == 200
    r = manager.post(f"/api/admin/table-sessions/{sid}/pay", json={"method": "card"})
    assert r.status_code == 200 and r.json()["status"] == "closed" and r.json()["paid_now"] == 150000
    assert all(o["paid"] for o in r.json()["orders"])
    assert manager.post(f"/api/admin/table-sessions/{sid}/pay", json={"method": "card"}).status_code == 409
    assert anon.get("/api/tables/tok1/session").json()["session"] is None
    c = place(anon, burger, table_no=1)                                   # new tab afterwards
    assert anon.get("/api/tables/tok1/session").json()["session"]["id"] != sid


def test_bill_request_waiter_flags_and_ack(anon, kitchen, manager):
    ing, burger = burger_setup(grams=5000)
    assert anon.post("/api/tables/tok1/request-bill").status_code == 409     # nothing ordered yet
    oid = place(anon, burger, table_no=1)["order_id"]
    assert anon.post("/api/tables/tok1/request-bill").json()["session"]["status"] == "bill_requested"
    assert anon.post("/api/tables/tok1/call-waiter").status_code == 200
    q = kitchen.get("/api/kitchen/queue").json()
    o = q["pending"][0]
    assert o["bill_requested"] and o["waiter_called"]
    assert q["tables"] == [{"table_no": 1, "session_id": o["session_id"], "bill_requested": True, "waiter_called": True}]
    sess = manager.get("/api/admin/table-sessions", params={"status": "bill_requested"}).json()
    assert len(sess) == 1 and sess[0]["waiter_called_at"] is not None
    assert manager.get("/api/admin/table-sessions", params={"status": "open"}).json() == []
    sid = sess[0]["id"]
    assert manager.post(f"/api/admin/table-sessions/{sid}/ack-waiter").json()["waiter_called_at"] is None
    assert kitchen.get("/api/kitchen/queue").json()["pending"][0]["waiter_called"] is False
    place(anon, burger, table_no=1)                                          # new order re-opens the tab
    assert anon.get("/api/tables/tok1/session").json()["session"]["status"] == "open"
    assert anon.post("/api/tables/nope/call-waiter").status_code == 404


def test_call_waiter_without_orders_creates_session(anon, kitchen):
    assert anon.post("/api/tables/tok3/call-waiter").status_code == 200
    q = kitchen.get("/api/kitchen/queue").json()
    assert q["tables"][0]["table_no"] == 3 and q["tables"][0]["waiter_called"]


# ------------------------------------------------------------------------------------------ 3. purchasing
def make_supplier(manager, name="Dairy Co"):
    r = manager.post("/api/admin/suppliers", json={"name": name, "phone": "+998 90 000 00 00"})
    assert r.status_code == 201, r.text
    return r.json()["id"]


def test_supplier_crud(manager):
    sid = make_supplier(manager)
    assert manager.post("/api/admin/suppliers", json={"name": "Dairy Co"}).status_code == 409
    assert manager.put(f"/api/admin/suppliers/{sid}", json={"name": "Dairy Ltd", "email": "a@b.c"}).json()["email"] == "a@b.c"
    assert [s["name"] for s in manager.get("/api/admin/suppliers").json()] == ["Dairy Ltd"]
    assert manager.delete(f"/api/admin/suppliers/{sid}").status_code == 200
    assert manager.get(f"/api/admin/suppliers/{sid}").status_code == 404


def flour_setup(manager):
    sup = make_supplier(manager)
    r = manager.post("/api/admin/ingredients", json={"name": "Flour", "unit": "g", "low_level": 500, "purchase_unit": "kg",
                                                     "purchase_unit_factor": 1000, "default_supplier_id": sup})
    assert r.status_code == 201, r.text
    return sup, r.json()["id"]


def test_po_partial_receive_with_unit_conversion(manager):
    sup, ing = flour_setup(manager)
    r = manager.post("/api/admin/purchase-orders", json={
        "supplier_id": sup, "lines": [{"ingredient_id": ing, "qty_purchase_units": 10, "unit_cost_per_purchase_unit": 12000}]})
    assert r.status_code == 201 and r.json()["status"] == "draft" and r.json()["total_cost"] == 120000
    po = r.json()["id"]
    assert manager.post(f"/api/admin/purchase-orders/{po}/receive", json={"lines": [
        {"line_no": 1, "qty_received": 1, "expires_on": str(date.today() + timedelta(days=30))}]}).status_code == 409
    assert manager.post(f"/api/admin/purchase-orders/{po}/send").json()["status"] == "sent"
    assert manager.put(f"/api/admin/purchase-orders/{po}", json={"note": "x"}).status_code == 409
    exp = str(date.today() + timedelta(days=60))
    r = manager.post(f"/api/admin/purchase-orders/{po}/receive", json={"lines": [{"line_no": 1, "qty_received": 2.5, "expires_on": exp}]})
    assert r.status_code == 200 and r.json()["status"] == "partially_received" and r.json()["lines"][0]["qty_received"] == 2.5
    assert balance(ing)["on_hand"] == 2500                                   # 2.5 kg -> 2500 g
    with db.tx() as c:
        b = c.execute("SELECT received_qty, unit_cost, po_id FROM stock_batches WHERE ingredient_id=%s", (ing,)).fetchone()
    assert b["unit_cost"] == D("12") and b["po_id"] == po                    # 12000 per kg = 12 per g
    assert manager.post(f"/api/admin/purchase-orders/{po}/receive", json={"lines": [
        {"line_no": 1, "qty_received": 8, "expires_on": exp}]}).status_code == 409   # only 7.5 outstanding
    r = manager.post(f"/api/admin/purchase-orders/{po}/receive", json={"lines": [{"line_no": 1, "qty_received": 7.5, "expires_on": exp}]})
    assert r.json()["status"] == "received" and balance(ing)["on_hand"] == 10000
    assert manager.post(f"/api/admin/purchase-orders/{po}/cancel").status_code == 409


def test_po_from_suggestions(manager, kitchen, anon):
    sup, ing = flour_setup(manager)
    nosup = add_ingredient("Salt", "g", low=100)                              # low but no supplier
    add_batch(ing, 300, 20)
    # consumption: 14 days x ... use real orders so avg daily use is non-zero
    dish = add_dish("Bread", 10000, [(ing, 100)])
    oid = place(anon, dish)["order_id"]
    kitchen.post(f"/api/kitchen/orders/{oid}/accept"); kitchen.post(f"/api/kitchen/orders/{oid}/start")
    r = manager.post("/api/admin/purchase-orders/from-suggestions")
    assert r.status_code == 201, r.text
    out = r.json()
    assert len(out["created"]) == 1 and out["created"][0]["supplier_id"] == sup and out["created"][0]["status"] == "draft"
    line = out["created"][0]["lines"][0]
    # available 200, low 500 -> avg 100/14*3 = 21 - 200 <= 0 -> refill to 2x low (1000) - 200 = 800 g = 1 kg
    assert line["ingredient_id"] == ing and line["qty_purchase_units"] == 1
    assert out["skipped_no_supplier"] == ["Salt"]
    again = manager.post("/api/admin/purchase-orders/from-suggestions").json()
    assert again["created"] == [] and again["skipped_already_ordered"] == ["Flour"]


# ------------------------------------------------------------------------------------------ stock counts
def test_stock_count_variance_applied_fefo(manager):
    ing = add_ingredient("Milk", "ml")
    with db.tx() as c:                                      # three batches with different expiry / cost
        for qty, days, cost in ((400, 3, 10), (400, 5, 10), (200, 9, 20)):
            c.execute("INSERT INTO stock_batches (ingredient_id,received_qty,received_at,expires_on,unit_cost) "
                      "VALUES (%s,%s,now() - interval '2 days',current_date + %s,%s)", (ing, qty, days, cost))
    r = manager.post("/api/admin/stock-counts", json={"ingredient_ids": [ing]})
    assert r.status_code == 201 and r.json()["lines"][0]["expected_qty"] == 1000
    cid = r.json()["id"]
    assert manager.post(f"/api/admin/stock-counts/{cid}/apply").status_code == 409        # nothing counted
    r = manager.put(f"/api/admin/stock-counts/{cid}/lines", json={"lines": [{"ingredient_id": ing, "counted_qty": 550}]})
    assert r.json()["lines"][0]["variance"] == -450
    r = manager.post(f"/api/admin/stock-counts/{cid}/apply")
    assert r.status_code == 200 and r.json()["status"] == "applied"
    assert balance(ing)["on_hand"] == 550
    with db.tx() as c:
        rows = c.execute("SELECT b.expires_on - current_date AS d, SUM(m.on_hand_delta) AS q FROM stock_movements m "
                         "JOIN stock_batches b USING (batch_id) WHERE m.reason='adjust' GROUP BY 1 ORDER BY 1").fetchall()
    assert [(r["d"], r["q"]) for r in rows] == [(3, -400), (5, -50)]                       # earliest expiry emptied first
    line = r.json()["lines"][0] if False else manager.get(f"/api/admin/stock-counts/{cid}").json()
    assert line["lines"][0]["variance"] == -450 and line["lines"][0]["value"] == -5400      # 450 ml x weighted avg 12
    assert line["shrink_value"] == -5400
    assert manager.post(f"/api/admin/stock-counts/{cid}/apply").status_code == 409
    assert manager.put(f"/api/admin/stock-counts/{cid}/lines", json={"lines": []}).status_code == 409


def test_stock_count_surplus_goes_to_newest_batch(manager):
    ing = add_ingredient("Rice", "g")
    old = add_batch(ing, 100, 5)
    with db.tx() as c:
        c.execute("UPDATE stock_batches SET received_at = now() - interval '30 days' WHERE batch_id=%s", (old,))
    new = add_batch(ing, 100, 50)
    cid = manager.post("/api/admin/stock-counts", json={"ingredient_ids": [ing]}).json()["id"]
    manager.put(f"/api/admin/stock-counts/{cid}/lines", json={"lines": [{"ingredient_id": ing, "counted_qty": 230}]})
    assert manager.post(f"/api/admin/stock-counts/{cid}/apply").status_code == 200
    with db.tx() as c:
        m = c.execute("SELECT batch_id, on_hand_delta FROM stock_movements WHERE reason='adjust'").fetchall()
    assert [(x["batch_id"], x["on_hand_delta"]) for x in m] == [(new, 30)]


def test_stock_count_cannot_remove_reserved(manager, anon, kitchen):
    ing, burger = burger_setup(grams=500, per=150)
    oid = place(anon, burger, qty=3)["order_id"]
    kitchen.post(f"/api/kitchen/orders/{oid}/accept")                         # 450 reserved
    cid = manager.post("/api/admin/stock-counts", json={"ingredient_ids": [ing]}).json()["id"]
    manager.put(f"/api/admin/stock-counts/{cid}/lines", json={"lines": [{"ingredient_id": ing, "counted_qty": 100}]})
    assert manager.post(f"/api/admin/stock-counts/{cid}/apply").status_code == 409
    assert balance(ing)["on_hand"] == 500


# ------------------------------------------------------------------------------------------ 4. costing
def cost_setup(manager, second=200):
    a = add_ingredient("Beef", "g")
    b = add_ingredient("Bun", "piece")
    with db.tx() as c:
        for ing, qty, cost in ((a, 1000, 100), (a, 1000, second), (b, 10, 1000)):      # weighted avg beef = 150 / g
            c.execute("INSERT INTO stock_batches (ingredient_id,received_qty,received_at,expires_on,unit_cost) "
                      "VALUES (%s,%s,now() - interval '2 days',current_date + 9,%s)", (ing, qty, cost))
    return add_dish("Burger", 50000, [(a, 200), (b, 1)])                             # 200*150 + 1000 = 31000


def test_dish_cost_and_margin(manager):
    mid = cost_setup(manager)
    item = next(i for i in manager.get("/api/admin/menu").json() if i["id"] == mid)
    assert item["cost"] == 31000 and item["margin"] == 19000 and item["food_cost_pct"] == D("62.0")


def test_cost_falls_back_to_last_known(manager):
    ing = add_ingredient("Tea", "g")
    with db.tx() as c:
        c.execute("INSERT INTO stock_batches (ingredient_id,received_qty,received_at,expires_on,unit_cost) "
                  "VALUES (%s,100,now() - interval '10 days',current_date - 2,7)", (ing,))     # expired -> not usable
    mid = add_dish("Tea cup", 10000, [(ing, 4)])
    assert next(i for i in manager.get("/api/admin/menu").json() if i["id"] == mid)["cost"] == 28


def serve_paid(anon, kitchen, manager, dish, qty):
    oid = place(anon, dish, qty=qty)["order_id"]
    for step in ("accept", "start", "ready", "served"):
        assert kitchen.post(f"/api/kitchen/orders/{oid}/{step}").status_code == 200
    assert manager.post(f"/api/admin/orders/{oid}/pay", json={"method": "cash"}).status_code == 200


def test_margins_report_and_summary(anon, kitchen, manager):
    mid = cost_setup(manager, second=150 + 50 - 50)      # flat 150/g so selling does not shift the average
    with db.tx() as c:
        c.execute("UPDATE stock_batches SET unit_cost = 150 WHERE unit_cost = 100")
    serve_paid(anon, kitchen, manager, mid, 2)
    r = manager.get("/api/reports/margins", params={"days": 7}).json()
    row = r["items"][0]
    assert row["sold"] == 2 and row["revenue"] == 100000 and row["cost"] == 62000 and row["profit"] == 38000
    assert row["food_cost_pct"] == D("62.0") and r["profit"] == 38000
    s = manager.get("/api/reports/summary").json()
    assert s["gross_profit"] == 38000 and s["food_cost_pct"] == D("62.0")


def test_waste_report_value(manager):
    ing = add_ingredient("Cream", "ml")
    with db.tx() as c:
        bid = c.execute("INSERT INTO stock_batches (ingredient_id,received_qty,received_at,expires_on,unit_cost) "
                        "VALUES (%s,1000,now(),current_date + 5,3) RETURNING batch_id", (ing,)).fetchone()["batch_id"]
    assert manager.post("/api/admin/waste", json={"batch_id": bid, "qty": 100, "note": "spilled"}).status_code == 201
    r = manager.get("/api/reports/waste", params={"days": 30}).json()
    assert r["total_value"] == 300 and r["items"][0]["name"] == "Cream" and r["items"][0]["qty"] == 100


def test_ai_tools_margins_and_waste(anon, kitchen, manager):
    import json
    from app import ai_tools
    mid = cost_setup(manager)
    with db.tx() as c:
        c.execute("UPDATE stock_batches SET unit_cost = 150 WHERE unit_cost IN (100, 200)")
    serve_paid(anon, kitchen, manager, mid, 1)
    m = json.loads(ai_tools.run_tool("get_margins", {"days": 7}))
    assert m["most_profitable"][0]["name"] == "Burger" and m["profit_uzs"] == 19000
    assert "total_value_uzs" in json.loads(ai_tools.run_tool("get_waste", {}))


# ------------------------------------------------------------------------------------------ 5. menu info
def test_allergens_and_dietary_are_rows_1nf(anon, manager):
    """Each allergen / dietary tag is its own row; the API still returns lists, in a fixed order, without duplicates."""
    ing, burger = burger_setup(grams=5000)
    r = manager.put(f"/api/admin/menu/{burger}", json={"name": "Burger", "price": 50000, "category_id": 1,
                                                       "allergens": ["egg", "gluten", "gluten"], "dietary": ["halal", "spicy"]})
    assert r.status_code == 200
    with db.tx() as c:
        rows = c.execute("SELECT allergen FROM menu_allergens WHERE menu_id = %s ORDER BY allergen", (burger,)).fetchall()
        tags = c.execute("SELECT tag FROM menu_dietary WHERE menu_id = %s ORDER BY tag", (burger,)).fetchall()
    assert [x["allergen"] for x in rows] == ["egg", "gluten"] and [x["tag"] for x in tags] == ["halal", "spicy"]
    item = next(i for i in anon.get("/api/menu").json()["items"] if i["id"] == burger)
    assert item["allergens"] == ["gluten", "egg"] and item["dietary"] == ["spicy", "halal"]
    # clearing them removes the rows
    assert manager.put(f"/api/admin/menu/{burger}", json={"name": "Burger", "price": 50000, "category_id": 1}).status_code == 200
    with db.tx() as c:
        assert c.execute("SELECT COUNT(*) AS n FROM menu_allergens WHERE menu_id = %s", (burger,)).fetchone()["n"] == 0


def test_menu_info_and_estimated_ready(anon, kitchen, manager):
    ing, burger = burger_setup(grams=5000)
    r = manager.put(f"/api/admin/menu/{burger}", json={"name": "Burger", "price": 50000, "category_id": 1,
                                                       "allergens": ["gluten", "dairy"], "dietary": ["halal"], "prep_minutes": 15})
    assert r.status_code == 200 and r.json()["prep_minutes"] == 15
    assert manager.put(f"/api/admin/menu/{burger}", json={"name": "Burger", "price": 1, "category_id": 1,
                                                          "allergens": ["lava"]}).status_code == 422
    item = anon.get("/api/menu").json()["items"][0]
    assert item["allergens"] == ["gluten", "dairy"] and item["dietary"] == ["halal"] and item["prep_minutes"] == 15
    o1 = place(anon, burger, table_no=1)
    o2 = place(anon, burger, table_no=2)
    assert o1["estimated_ready_at"]
    kitchen.post(f"/api/kitchen/orders/{o1['order_id']}/accept")
    kitchen.post(f"/api/kitchen/orders/{o2['order_id']}/accept")
    g1 = anon.get(f"/api/orders/{o1['order_id']}", headers={"X-Order-Token": o1["guest_token"]}).json()
    g2 = anon.get(f"/api/orders/{o2['order_id']}", headers={"X-Order-Token": o2["guest_token"]}).json()
    from datetime import datetime
    t1 = datetime.fromisoformat(g1["estimated_ready_at"]) - datetime.fromisoformat(g1["accepted_at"])
    t2 = datetime.fromisoformat(g2["estimated_ready_at"]) - datetime.fromisoformat(g2["accepted_at"])
    assert t1.total_seconds() == 15 * 60                       # nobody ahead
    assert t2.total_seconds() == (15 + 3) * 60                 # one order ahead x 3 min
    kitchen.post(f"/api/kitchen/orders/{o1['order_id']}/start")
    kitchen.post(f"/api/kitchen/orders/{o1['order_id']}/ready")
    assert anon.get(f"/api/orders/{o1['order_id']}", headers={"X-Order-Token": o1["guest_token"]}).json()["estimated_ready_at"] is None


def test_reorder_filters_unavailable(anon):
    ing = add_ingredient("Beef", "g")
    add_batch(ing, 500, 10)
    a = add_dish("Steak", 80000, [(ing, 100)])
    b = add_dish("Water", 5000)
    o = anon.post("/api/orders", json={"table_no": 1, "table_token": "tok1", "items": [{"menu_id": a, "qty": 2}, {"menu_id": b, "qty": 1}]}).json()
    r = anon.post(f"/api/orders/{o['order_id']}/reorder", headers={"X-Order-Token": o["guest_token"]})
    assert r.status_code == 200 and sorted((i["menu_id"], i["qty"]) for i in r.json()["items"]) == [(a, 2), (b, 1)]
    with db.tx() as c:
        c.execute("UPDATE menu_items SET active = FALSE WHERE menu_id = %s", (b,))
        c.execute("UPDATE stock_batches SET received_qty = 350 WHERE ingredient_id = %s", (ing,))   # 200 g held by o
    r = anon.post(f"/api/orders/{o['order_id']}/reorder", headers={"X-Order-Token": o["guest_token"]}).json()
    assert r["items"] == [{"menu_id": a, "qty": 1}] and r["unavailable"] == [{"menu_id": b, "name": "Water"}]
    assert anon.post(f"/api/orders/{o['order_id']}/reorder", headers={"X-Order-Token": "bad"}).status_code == 403
    assert anon.get(f"/api/orders/{o['order_id']}", headers={"X-Order-Token": o["guest_token"]}).json()["items"][0]["menu_id"] == a

