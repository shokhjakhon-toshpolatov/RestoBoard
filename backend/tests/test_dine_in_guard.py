"""QR table orders: the table's QR code is required, guests pay when ordering, and must be at the restaurant."""
from app import db
from app.services.orders import distance_m

from .conftest import add_dish

CAFE = (41.3111, 69.2797)                          # restaurant location used in these tests


def body(dish, **kw):
    b = {"channel": "dine_in", "table_no": 1, "table_token": "tok1", "items": [{"menu_id": dish, "qty": 1}]}
    b.update(kw)
    return b


def settings(**kw):
    with db.tx() as c:                                     # one statement: latitude/longitude must change together
        c.execute("UPDATE cafe_settings SET " + ", ".join(f"{k} = %s" for k in kw), tuple(kw.values()))


def test_guest_needs_the_tables_qr_code(anon):
    dish = add_dish()
    r = anon.post("/api/orders", json=body(dish, table_token=None))
    assert r.status_code == 403 and r.json()["code"] == "table_code_required"
    r = anon.post("/api/orders", json=body(dish, table_token="nope"))
    assert r.status_code == 403 and r.json()["code"] == "unknown_table_code"
    r = anon.post("/api/orders", json=body(dish, table_no=2))                     # tok1 is table 1
    assert r.status_code == 403 and r.json()["code"] == "table_code_mismatch"


def test_qr_code_alone_picks_the_table(anon):
    dish = add_dish()
    r = anon.post("/api/orders", json=body(dish, table_no=None, table_token="tok3"))
    assert r.status_code == 201
    with db.tx() as c:
        assert c.execute("SELECT table_no FROM orders WHERE order_id=%s", (r.json()["order_id"],)).fetchone()["table_no"] == 3


def test_prepay_is_required_and_marks_the_order_paid(anon):
    settings(dine_in_prepay=True)
    dish = add_dish()
    r = anon.post("/api/orders", json=body(dish))
    assert r.status_code == 402 and r.json()["code"] == "payment_required"
    r = anon.post("/api/orders", json=body(dish, payment="online_mock"))
    assert r.status_code == 201
    o = anon.get(f"/api/orders/{r.json()['order_id']}", headers={"X-Order-Token": r.json()["guest_token"]}).json()
    assert o["paid"] is True and o["payment_method"] == "online_mock"


def test_must_be_at_the_restaurant(anon):
    settings(latitude=CAFE[0], longitude=CAFE[1], dine_in_radius_m=150)
    dish = add_dish()
    r = anon.post("/api/orders", json=body(dish))
    assert r.status_code == 403 and r.json()["code"] == "location_required"
    home = {"lat": 41.3400, "lon": 69.3300, "accuracy": 20}                       # ~5 km away
    r = anon.post("/api/orders", json=body(dish, location=home))
    assert r.status_code == 403 and r.json()["code"] == "too_far_from_restaurant"
    assert r.json()["params"]["distance"] > 4000
    vague = {"lat": CAFE[0], "lon": CAFE[1], "accuracy": 5000}
    assert anon.post("/api/orders", json=body(dish, location=vague)).json()["code"] == "location_inaccurate"
    inside = {"lat": CAFE[0] + 0.0005, "lon": CAFE[1], "accuracy": 25}           # ~55 m
    assert anon.post("/api/orders", json=body(dish, location=inside)).status_code == 201


def test_location_check_is_off_until_the_restaurant_is_located(anon):
    dish = add_dish()
    assert anon.post("/api/orders", json=body(dish)).status_code == 201


def test_staff_can_key_in_table_orders(kitchen):
    settings(dine_in_prepay=True, latitude=CAFE[0], longitude=CAFE[1])
    dish = add_dish()
    r = kitchen.post("/api/orders", json={"channel": "dine_in", "table_no": 2, "items": [{"menu_id": dish, "qty": 1}]})
    assert r.status_code == 201


def test_settings_round_trip(manager, anon):
    s = anon.get("/api/settings").json()
    s.update(latitude=CAFE[0], longitude=CAFE[1], dine_in_radius_m=200, dine_in_prepay=True)
    assert manager.put("/api/admin/settings", json=s).status_code == 200
    got = anon.get("/api/settings").json()
    assert (got["latitude"], got["longitude"], got["dine_in_radius_m"]) == (CAFE[0], CAFE[1], 200)
    s.update(longitude=None)
    assert manager.put("/api/admin/settings", json=s).json()["code"] == "location_incomplete"


def test_distance():
    assert abs(distance_m(41.3111, 69.2797, 41.3111 + 0.001, 69.2797) - 111) < 2


def test_category_icon_round_trip(manager, anon):
    cid = manager.post("/api/admin/categories", json={"name": "Soups", "icon": "soup"}).json()["id"]
    assert next(c for c in anon.get("/api/menu").json()["categories"] if c["id"] == cid)["icon"] == "soup"
    assert manager.put(f"/api/admin/categories/{cid}", json={"name": "Soups", "icon": None}).status_code == 200
    assert manager.post("/api/admin/categories", json={"name": "X", "icon": "<b>"}).status_code == 422
