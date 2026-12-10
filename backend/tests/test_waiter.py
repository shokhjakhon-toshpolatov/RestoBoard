"""Waiters: sign-up and approval, tables they take, calls that reach the right waiter, serving and taking payment."""
from app import auth, db

from .conftest import add_batch, add_dish, add_ingredient, make_client, place


def _waiter(name: str, email: str) -> None:
    with db.tx() as c:
        c.execute("INSERT INTO users (name,email,password_hash,role,status) VALUES (%s,%s,%s,'waiter','active')",
                  (name, email, auth.hash_password("waiter-pass-1")))


def _login(email: str):
    c = make_client()
    assert c.post("/api/auth/login", json={"email": email, "password": "waiter-pass-1"}).status_code == 200
    return c


def _ready_order(anon, kitchen, table_no: int) -> int:
    ing = add_ingredient(); add_batch(ing, 1000)
    dish = add_dish("Plov", recipe=[(ing, 100)])
    oid = place(anon, dish, table_no=table_no)["order_id"]
    for step in ("accept", "start", "ready"):
        assert kitchen.post(f"/api/kitchen/orders/{oid}/{step}").status_code == 200
    return oid


def test_waiter_signs_up_and_waits_for_the_manager(anon, manager):
    r = anon.post("/api/auth/register-waiter", json={"name": "Aziz", "username": "waiter9", "password": "Tashkent-2026"})
    assert r.status_code == 201
    r = anon.post("/api/auth/login", json={"login": "waiter9", "password": "Tashkent-2026"})
    assert r.status_code == 403 and r.json()["code"] == "account_pending"
    wid = next(s["id"] for s in manager.get("/api/admin/staff", params={"status": "pending"}).json()["items"] if s["role"] == "waiter")
    assert manager.patch(f"/api/admin/staff/{wid}", json={"status": "active"}).status_code == 200
    assert anon.post("/api/auth/login", json={"login": "waiter9", "password": "Tashkent-2026"}).json()["user"]["role"] == "waiter"


def test_a_call_goes_to_the_tables_waiter_and_free_tables_to_everyone(anon):
    _waiter("Aziz", "aziz@cafe.local"); _waiter("Dilnoza", "dilnoza@cafe.local")
    aziz, dilnoza = _login("aziz@cafe.local"), _login("dilnoza@cafe.local")
    assert aziz.post("/api/waiter/tables/1/take").status_code == 200
    assert dilnoza.post("/api/waiter/tables/1/take").json()["code"] == "not_your_table"       # already Aziz's
    anon.post("/api/tables/tok1/call-waiter"); anon.post("/api/tables/tok2/call-waiter")
    a = [c["table_no"] for c in aziz.get("/api/waiter/board").json()["calls"]]
    d = [c["table_no"] for c in dilnoza.get("/api/waiter/board").json()["calls"]]
    assert sorted(a) == [1, 2] and d == [2]                                                    # table 2 is nobody's: both see it
    sid = next(c["session_id"] for c in aziz.get("/api/waiter/board").json()["calls"] if c["table_no"] == 1)
    assert dilnoza.post(f"/api/waiter/calls/{sid}/ack").status_code == 403
    assert aziz.post(f"/api/waiter/calls/{sid}/ack").status_code == 200
    assert [c["table_no"] for c in aziz.get("/api/waiter/board").json()["calls"]] == [2]
    assert aziz.post("/api/waiter/tables/1/release").status_code == 200
    assert dilnoza.post("/api/waiter/tables/1/take").status_code == 200


def test_waiter_serves_ready_orders_and_takes_payment(anon, kitchen):
    _waiter("Aziz", "aziz@cafe.local"); aziz = _login("aziz@cafe.local")
    oid = _ready_order(anon, kitchen, 1)
    assert [o["id"] for o in aziz.get("/api/waiter/board").json()["serve"]] == [oid]
    assert aziz.post(f"/api/waiter/orders/{oid}/served").status_code == 200
    anon.post("/api/tables/tok1/request-bill")
    call = next(c for c in aziz.get("/api/waiter/board").json()["calls"] if c["kind"] == "bill")
    r = aziz.post(f"/api/waiter/sessions/{call['session_id']}/pay", json={"method": "cash"})
    assert r.status_code == 200 and r.json()["status"] == "closed"


def test_blocking_a_waiter_frees_their_tables(manager):
    _waiter("Aziz", "aziz@cafe.local"); aziz = _login("aziz@cafe.local")
    aziz.post("/api/waiter/tables/3/take")
    wid = next(s["id"] for s in manager.get("/api/admin/staff").json()["items"] if s["role"] == "waiter")
    manager.patch(f"/api/admin/staff/{wid}", json={"status": "blocked"})
    with db.tx() as c:
        assert c.execute("SELECT waiter_id FROM dining_tables WHERE table_no = 3").fetchone()["waiter_id"] is None


def test_roles_stay_in_their_lanes(kitchen):
    _waiter("Aziz", "aziz@cafe.local"); aziz = _login("aziz@cafe.local")
    assert kitchen.get("/api/waiter/board").status_code == 403
    for path in ("/api/admin/staff", "/api/reports/summary", "/api/finance/pnl", "/api/kitchen/queue"):
        assert aziz.get(path).status_code == 403, path
