"""Finance: expenses, recurring costs, P&L, money calendar, cash-up, budgets, discount report, plate-cost snapshots."""
from datetime import date, timedelta
from decimal import Decimal

from app import db
from app.services import finance as fin
from app.services.costing import today

from .conftest import add_batch, add_ingredient, place
from .test_ops import cost_setup, serve_paid

D = Decimal


def test_expense_crud_and_validation(manager):
    r = manager.post("/api/finance/expenses", json={"spent_on": str(today()), "category": "rent", "amount": 5000000, "description": " Rent "})
    assert r.status_code == 201 and r.json()["description"] == "Rent" and r.json()["paid_from"] == "bank"
    eid = r.json()["id"]
    r = manager.put(f"/api/finance/expenses/{eid}", json={"spent_on": str(today()), "category": "utilities", "amount": 700000, "paid_from": "till"})
    assert r.status_code == 200 and r.json()["category"] == "utilities" and r.json()["amount"] == 700000
    assert manager.post("/api/finance/expenses", json={"spent_on": str(today() + timedelta(days=1)), "category": "rent", "amount": 1}).status_code == 422
    assert manager.post("/api/finance/expenses", json={"spent_on": str(today()), "category": "lava", "amount": 1}).status_code == 422
    assert manager.post("/api/finance/expenses", json={"spent_on": str(today()), "category": "rent", "amount": 0}).status_code == 422
    assert manager.post("/api/finance/expenses", json={"spent_on": str(today()), "category": "rent", "amount": 1, "supplier_id": 999}).json()["code"] == "unknown_supplier"
    assert [e["id"] for e in manager.get("/api/finance/expenses").json()] == [eid]
    assert manager.get("/api/finance/expenses", params={"category": "rent"}).json() == []
    assert manager.delete(f"/api/finance/expenses/{eid}").status_code == 204
    assert manager.delete(f"/api/finance/expenses/{eid}").status_code == 404


def test_finance_is_manager_only(kitchen, anon):
    assert kitchen.get("/api/finance/pnl").status_code == 403
    assert anon.get("/api/finance/expenses").status_code == 401


def test_recurring_costs_materialize_once_and_deleted_occurrence_stays_deleted(manager):
    start = (today().replace(day=1) - timedelta(days=40)).replace(day=1)           # two months back
    r = manager.post("/api/finance/recurring", json={"name": "Rent", "category": "rent", "amount": 3000000, "day_of_month": 1,
                                                     "starts_on": str(start)})
    assert r.status_code == 201
    tid = r.json()["id"]
    rows = [e for e in manager.get("/api/finance/expenses").json() if e["template_id"] == tid]
    assert len(rows) == 3 and all(e["amount"] == 3000000 for e in rows)              # 3 first-of-months up to today
    assert manager.delete(f"/api/finance/expenses/{rows[0]['id']}").status_code == 204
    with db.tx() as c:
        assert fin.materialize_recurring(c) == 0                                    # not recreated
    assert len([e for e in manager.get("/api/finance/expenses").json() if e["template_id"] == tid]) == 2
    nxt = today().replace(day=1) + timedelta(days=32)
    with db.tx() as c:
        assert fin.materialize_recurring(c, upto=nxt.replace(day=1)) == 1            # next month's rent
    r = manager.put(f"/api/finance/recurring/{tid}", json={"name": "Rent", "category": "rent", "amount": 1, "active": False})
    assert r.status_code == 200 and r.json()["active"] is False
    assert manager.delete(f"/api/finance/recurring/{tid}").status_code == 204
    assert manager.delete(f"/api/finance/recurring/{tid}").status_code == 404


def test_pnl_uses_cost_snapshot_waste_and_expenses(anon, kitchen, manager):
    mid = cost_setup(manager)                                       # plate cost 31 000, price 50 000
    serve_paid(anon, kitchen, manager, mid, 2)                      # revenue 100 000, COGS 62 000
    with db.tx() as c:
        assert c.execute("SELECT unit_cost FROM order_items").fetchone()["unit_cost"] == 31000
        c.execute("UPDATE stock_batches SET unit_cost = unit_cost * 10")            # prices rise afterwards ...
    manager.post("/api/finance/expenses", json={"spent_on": str(today()), "category": "salaries", "amount": 20000})
    p = manager.get("/api/finance/pnl").json()
    assert p["revenue"] == 100000 and p["cogs"] == 62000                            # ... but the sale keeps its old cost
    assert p["gross_profit"] == 38000 and p["expenses"]["salaries"] == 20000 and p["expenses_total"] == 20000
    assert p["net_profit"] == 18000 and p["net_margin_pct"] == D("18.0") and p["orders"] == 1
    assert p["prev"]["revenue"] == 0
    assert manager.get("/api/finance/pnl", params={"from": "2026-02-01", "to": "2026-01-01"}).status_code == 422
    r = manager.get("/api/finance/pnl", params={"from": "2026-02-01", "to": "2026-02-10", "prev_from": "2026-01-01", "prev_to": "2026-01-10"}).json()
    assert r["prev_from"] == "2026-01-01" and r["prev_to"] == "2026-01-10"
    assert manager.get("/api/finance/pnl", params={"prev_from": "2026-01-01"}).status_code == 422


def test_pnl_budgets_scale_and_supplier_spend(manager):
    sup = manager.post("/api/admin/suppliers", json={"name": "Dairy Co"}).json()["id"]
    ing = add_ingredient("Milk", "ml")
    with db.tx() as c:
        c.execute("UPDATE ingredients SET default_supplier_id = %s WHERE ingredient_id = %s", (sup, ing))
        c.execute("INSERT INTO stock_batches (ingredient_id,received_qty,expires_on,unit_cost) VALUES (%s,1000,current_date + 5,4)", (ing,))
    r = manager.put("/api/finance/budgets", json={"lines": [{"category": "rent", "monthly_amount": 3000000}, {"category": "revenue", "monthly_amount": 90000000}]})
    assert r.status_code == 200 and {x["category"]: x["monthly_amount"] for x in r.json()}["rent"] == 3000000
    y = today().year
    p = manager.get("/api/finance/pnl", params={"from": f"{y}-01-01", "to": f"{y}-03-31"}).json()
    assert p["budgets"]["rent"] == 9000000 and p["months"] == 3
    p = manager.get("/api/finance/pnl").json()
    assert p["stock_purchases"] == 4000 and p["stock_by_supplier"][0]["name"] == "Dairy Co"
    manager.put("/api/finance/budgets", json={"lines": [{"category": "rent", "monthly_amount": None}]})
    assert "rent" not in manager.get("/api/finance/pnl").json()["budgets"]
    assert manager.put("/api/finance/budgets", json={"lines": [{"category": "rent"}, {"category": "rent"}]}).status_code == 422


def test_months_in():
    assert fin.months_in(date(2026, 1, 1), date(2026, 1, 31)) == 1
    assert fin.months_in(date(2026, 2, 1), date(2026, 2, 14)) == D("0.5")


def test_calendar_counts_receipts_and_expenses_not_count_corrections(anon, kitchen, manager):
    mid = cost_setup(manager)                                       # receipts 310 000
    with db.tx() as c:
        c.execute("UPDATE stock_batches SET received_at = now()")
    add_batch(add_ingredient("Salt", "g"), 500)                     # no cost: flagged, not counted
    ing = add_ingredient("Ice", "g")
    with db.tx() as c:                                              # known cost but expired -> count surplus creates a batch
        c.execute("INSERT INTO stock_batches (ingredient_id,received_qty,received_at,expires_on,unit_cost) "
                  "VALUES (%s,1,now() - interval '400 days',current_date - 1,5)", (ing,))
    cid = manager.post("/api/admin/stock-counts", json={"ingredient_ids": [ing]}).json()["id"]
    manager.put(f"/api/admin/stock-counts/{cid}/lines", json={"lines": [{"ingredient_id": ing, "counted_qty": 100}]})
    assert manager.post(f"/api/admin/stock-counts/{cid}/apply").status_code == 200
    manager.post("/api/finance/expenses", json={"spent_on": str(today()), "category": "rent", "amount": 90000})
    serve_paid(anon, kitchen, manager, mid, 2)

    r = manager.get("/api/finance/calendar").json()
    assert r["earned"] == 100000 and r["spent_stock"] == 310000 and r["spent_expenses"] == 90000 and r["spent"] == 400000
    day = next(d for d in r["days"] if d["day"] == today().isoformat())
    assert day["earned"] == 100000 and day["spent"] == 400000
    assert r["uncosted_receipts"] >= 1 and r["revenue_target"] is None
    assert manager.get("/api/finance/calendar", params={"year": 2001}).json()["days"] == []
    assert manager.get("/api/finance/calendar", params={"year": 1500}).status_code == 422


def test_cashup_expected_cash_and_variance(anon, kitchen, manager):
    mid = cost_setup(manager)
    serve_paid(anon, kitchen, manager, mid, 1)                      # 50 000 cash (serve_paid pays cash)
    o = place(anon, mid, qty=2)["order_id"]
    for step in ("accept", "start", "ready", "served"):
        kitchen.post(f"/api/kitchen/orders/{o}/{step}")
    manager.post(f"/api/admin/orders/{o}/pay", json={"method": "card"})            # 100 000 card
    o3 = place(anon, mid, qty=1)["order_id"]
    for step in ("accept", "start", "ready", "served"):
        kitchen.post(f"/api/kitchen/orders/{o3}/{step}")            # served, not paid yet
    manager.post("/api/finance/expenses", json={"spent_on": str(today()), "category": "supplies", "amount": 8000, "paid_from": "till"})

    c = manager.get("/api/finance/cashup").json()
    by = {m["method"]: m for m in c["methods"]}
    assert by["cash"]["amount"] == 50000 and by["card"]["amount"] == 100000 and c["total"] == 150000 and c["orders"] == 2
    assert c["till_total"] == 8000 and c["expected_cash"] == 42000 and c["counted_cash"] is None
    assert c["unpaid_orders"] == 1 and c["unpaid_amount"] == 50000
    r = manager.put(f"/api/finance/cashup/{today()}", json={"opening_float": 100000, "counted_cash": 141000, "note": "short"})
    assert r.status_code == 200
    c = r.json()
    assert c["expected_cash"] == 142000 and c["counted_cash"] == 141000 and c["variance"] == -1000 and c["counted_by"]
    h = manager.get("/api/finance/cashup/history").json()
    assert h[0]["day"] == today().isoformat() and h[0]["variance"] == -1000 and h[0]["card"] == 100000
    assert manager.put(f"/api/finance/cashup/{today() + timedelta(days=1)}", json={"counted_cash": 1}).status_code == 422
    assert manager.delete(f"/api/finance/cashup/{today()}").status_code == 204
    assert manager.get("/api/finance/cashup").json()["variance"] is None


def test_discounts_report(anon, kitchen, manager):
    mid = cost_setup(manager)
    assert manager.post("/api/admin/promos", json={"code": "TEN", "kind": "percent", "value": 10}).status_code == 201
    oid = place(anon, mid, qty=2, promo_code="TEN")["order_id"]
    for step in ("accept", "start", "ready", "served"):
        kitchen.post(f"/api/kitchen/orders/{oid}/{step}")
    manager.post(f"/api/admin/orders/{oid}/pay", json={"method": "cash"})
    r = manager.get("/api/reports/discounts").json()
    assert r["total_discount"] == 10000 and r["items"][0]["code"] == "TEN" and r["items"][0]["uses"] == 1
    assert r["items"][0]["revenue"] == 90000 and r["discount_pct"] == D("10.0")


def test_ai_tools_pnl_and_cashup(anon, kitchen, manager):
    import json
    from app import ai_tools
    mid = cost_setup(manager)
    serve_paid(anon, kitchen, manager, mid, 1)
    manager.post("/api/finance/expenses", json={"spent_on": str(today()), "category": "rent", "amount": 10000})
    p = json.loads(ai_tools.run_tool("get_profit_and_loss", {}))
    assert p["revenue_uzs"] == 50000 and p["expenses_by_category_uzs"] == {"rent": 10000} and "previous_period" in p
    c = json.loads(ai_tools.run_tool("get_cashup", {}))
    assert c["takings_by_method_uzs"]["cash"] == 50000 and c["variance_uzs"] is None
