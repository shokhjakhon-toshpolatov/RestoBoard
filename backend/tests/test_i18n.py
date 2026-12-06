"""Localised data (uz / ru with English fallback), user locale and stable error codes."""
from app import db
from app.routers import ai as ai_router
from app.i18n import parse_accept_language

from .conftest import add_batch, add_dish, add_ingredient, make_client, place


def tr(entity, eid, lang, field, value):
    with db.tx() as c:
        c.execute("INSERT INTO translations VALUES (%s,%s,%s,%s,%s)", (entity, eid, lang, field, value))


def stocked_dish(name="Burger", price=50000):
    ing = add_ingredient("Chicken", "g")
    add_batch(ing, 1000)
    return ing, add_dish(name, price, [(ing, 100)])


def names(menu):
    return {i["id"]: i["name"] for i in menu["items"]}


# ------------------------------------------------------------------ language resolution
def test_parse_accept_language():
    assert parse_accept_language("ru-RU,ru;q=0.9,en;q=0.8") == "ru"
    assert parse_accept_language("de,uz;q=0.5,en;q=0.9") == "en"      # q-values win
    assert parse_accept_language("de-DE, fr") is None
    assert parse_accept_language(None) is None


def test_menu_lang_param_header_and_fallback(anon):
    _, burger = stocked_dish()
    other = add_dish("Soup", 20000)                                  # no translation at all
    tr("menu_item", burger, "uz", "name", "Burger (uz)")
    tr("menu_item", burger, "uz", "description", "Mazali burger")
    tr("menu_item", burger, "ru", "name", "Бургер")
    assert names(anon.get("/api/menu").json())[burger] == "Burger"                       # default English
    uz = anon.get("/api/menu?lang=uz").json()
    assert names(uz)[burger] == "Burger (uz)" and uz["items"][0]["description"] == "Mazali burger"
    assert names(anon.get("/api/menu?lang=ru").json())[burger] == "Бургер"
    ru_item = next(i for i in anon.get("/api/menu?lang=ru").json()["items"] if i["id"] == burger)
    assert ru_item["description"] == ""                                                  # missing field falls back (English = "")
    assert names(anon.get("/api/menu?lang=uz").json())[other] == "Soup"                  # English fallback
    assert names(anon.get("/api/menu", headers={"Accept-Language": "ru-RU,ru;q=0.9"}).json())[burger] == "Бургер"
    assert names(anon.get("/api/menu?lang=uz", headers={"Accept-Language": "ru"}).json())[burger] == "Burger (uz)"   # ?lang wins
    assert names(anon.get("/api/menu?lang=xx").json())[burger] == "Burger"               # unknown -> English


def test_category_and_search_are_localised(anon):
    _, burger = stocked_dish()
    tr("category", 1, "uz", "name", "Asosiy taomlar")
    tr("menu_item", burger, "uz", "name", "Qarsildoq burger")
    m = anon.get("/api/menu?lang=uz").json()
    assert m["categories"][0]["name"] == "Asosiy taomlar"
    assert [i["id"] for i in anon.get("/api/menu?lang=uz&q=Qars").json()["items"]] == [burger]    # translated word search
    assert [i["id"] for i in anon.get("/api/menu?lang=uz&q=Burg").json()["items"]] == [burger]    # English still matches


def test_order_kitchen_and_admin_lists_are_localised(anon, kitchen, manager):
    ing, burger = stocked_dish()
    tr("menu_item", burger, "ru", "name", "Бургер")
    tr("ingredient", ing, "ru", "name", "Курица")
    o = place(anon, burger)
    got = anon.get(f"/api/orders/{o['order_id']}?lang=ru", headers={"X-Order-Token": o['guest_token']}).json()
    assert got["items"][0]["name"] == "Бургер"
    assert anon.get(f"/api/orders/{o['order_id']}", headers={"X-Order-Token": o['guest_token']}).json()["items"][0]["name"] == "Burger"
    q = kitchen.get("/api/kitchen/queue", headers={"Accept-Language": "ru"}).json()
    assert q["pending"][0]["items"][0]["name"] == "Бургер"
    assert manager.get("/api/admin/orders?lang=ru").json()[0]["items"][0]["name"] == "Бургер"
    assert manager.get("/api/admin/ingredients?lang=ru").json()[0]["name"] == "Курица"
    assert manager.get("/api/admin/batches?lang=ru").json()[0]["ingredient_name"] == "Курица"
    row = next(i for i in manager.get("/api/admin/menu?lang=ru").json() if i["id"] == burger)
    assert row["name"] == "Бургер" and row["name_en"] == "Burger" and row["translations"]["ru"]["name"] == "Бургер"


def test_admin_saves_and_clears_translations(manager, anon):
    _, burger = stocked_dish()
    body = {"name": "Burger", "description": "", "price": 50000, "category_id": 1,
            "translations": {"uz": {"name": "Burger uz", "description": "Mazali"}, "ru": {"name": "Бургер"}}}
    r = manager.put(f"/api/admin/menu/{burger}", json=body)
    assert r.status_code == 200 and r.json()["translations"]["uz"]["description"] == "Mazali"
    assert names(anon.get("/api/menu?lang=uz").json())[burger] == "Burger uz"
    body["translations"] = {"uz": {"name": "", "description": ""}}           # empty value removes the override
    manager.put(f"/api/admin/menu/{burger}", json=body)
    assert names(anon.get("/api/menu?lang=uz").json())[burger] == "Burger"
    assert names(anon.get("/api/menu?lang=ru").json())[burger] == "Бургер"   # ru untouched
    bad = manager.put(f"/api/admin/menu/{burger}", json={**body, "translations": {"de": {"name": "x"}}})
    assert bad.status_code == 422 and bad.json()["code"] == "unsupported_language"
    # categories + ingredients accept translations too
    c = manager.put("/api/admin/categories/1", json={"name": "Mains", "translations": {"ru": {"name": "Основное"}}}).json()
    assert c["translations"]["ru"]["name"] == "Основное"
    ing = manager.post("/api/admin/ingredients", json={"name": "Salt", "unit": "g", "translations": {"uz": {"name": "Tuz"}}}).json()
    assert manager.get("/api/admin/ingredients?lang=uz").json()[0]["name"] in ("Tuz", "Chicken")
    assert ing["name_en"] == "Salt"


# ------------------------------------------------------------------ user locale
def test_user_locale_is_saved_and_returned():
    c = make_client("manager")
    assert c.get("/api/auth/me").json()["user"]["locale"] is None
    assert c.put("/api/auth/locale", json={"locale": "uz"}).json()["user"]["locale"] == "uz"
    assert c.get("/api/auth/me").json()["user"]["locale"] == "uz"
    assert make_client().put("/api/auth/locale", json={"locale": "ru"}).status_code == 401
    assert c.put("/api/auth/locale", json={"locale": "de"}).status_code == 422
    r = make_client().post("/api/auth/register", json={"name": "Ann", "email": "ann@x.io", "password": "Sunny-garden-42", "locale": "ru"})
    assert r.json()["user"]["locale"] == "ru"


# ------------------------------------------------------------------ error codes
def test_error_codes(anon, kitchen, manager):
    r = anon.post("/api/auth/login", json={"email": "manager@cafe.local", "password": "nope"})
    assert r.status_code == 401 and r.json()["code"] == "invalid_credentials" and r.json()["detail"] == "Wrong email or password"
    assert anon.get("/api/admin/orders").json()["code"] == "not_authenticated"
    assert kitchen.get("/api/admin/orders").json()["code"] == "forbidden"
    assert anon.get("/api/nope").json()["code"] == "not_found"
    v = anon.post("/api/orders", json={"channel": "dine_in"})
    assert v.status_code == 422 and v.json()["code"] == "validation_error" and isinstance(v.json()["detail"], list)
    assert anon.get("/api/tables/zzz").json()["code"] == "unknown_table_code"


def test_order_error_codes(anon, kitchen, manager):
    ing = add_ingredient("Beef", "g")
    add_batch(ing, 100)
    big = add_dish("Steak", 80000, [(ing, 60)])
    ok = place(anon, big)                                                       # pending orders reserve nothing yet
    second = place(anon, big, table_no=2)
    # second accept cannot be covered by stock
    assert kitchen.post(f"/api/kitchen/orders/{ok['order_id']}/accept").status_code == 200
    r = kitchen.post(f"/api/kitchen/orders/{second['order_id']}/accept")
    assert r.status_code == 409 and r.json()["code"] == "insufficient_stock"
    assert r.json()["params"]["ingredient"] == "Beef" and r.json()["params"]["unit"] == "g"
    # sold out / limited portions at order time
    r = anon.post("/api/orders", json={"channel": "dine_in", "table_no": 1, "table_token": "tok1", "items": [{"menu_id": big, "qty": 1}]})
    assert r.status_code == 409 and r.json()["code"] == "sold_out" and r.json()["params"]["dish"] == "Steak"
    ing2 = add_ingredient("Rice", "g")
    add_batch(ing2, 250)
    rice = add_dish("Plov", 20000, [(ing2, 100)])
    r = anon.post("/api/orders", json={"channel": "dine_in", "table_no": 1, "table_token": "tok1", "items": [{"menu_id": rice, "qty": 5}]})
    assert r.json()["code"] == "insufficient_portions" and r.json()["params"]["left"] == 2
    # online / delivery rules
    body = {"channel": "delivery", "customer_name": "A", "customer_phone": "123", "delivery_address": "X",
            "items": [{"menu_id": rice, "qty": 1}]}
    r = anon.post("/api/orders", json=body)
    assert r.status_code == 422 and r.json()["code"] == "min_order_not_met" and r.json()["params"]["min"] == 30000
    manager.put("/api/admin/settings", json={"name": "T", "address": "a", "phone": "1", "opening_hours": {}, "delivery_fee": 0,
                                             "min_delivery_order": 0, "online_ordering_enabled": False})
    r = anon.post("/api/orders", json=body)
    assert r.status_code == 403 and r.json()["code"] == "online_disabled"
    r = anon.post("/api/orders", json={"channel": "dine_in", "table_no": 1, "table_token": "tok1", "items": [{"menu_id": 99999, "qty": 1}]})
    assert r.json()["code"] == "dish_not_on_menu"
    r = kitchen.post(f"/api/kitchen/orders/{ok['order_id']}/ready")                # accepted -> cannot mark ready
    assert r.status_code == 409 and r.json()["code"] == "invalid_transition" and r.json()["params"]["status"] == "accepted"
    assert anon.get(f"/api/orders/{ok['order_id']}", headers={"X-Order-Token": "bad"}).json()["code"] == "invalid_order_token"
    assert kitchen.post("/api/kitchen/orders/9999/accept").json()["code"] == "order_not_found"


def test_admin_error_codes(manager):
    manager.post("/api/admin/suppliers", json={"name": "Acme"})
    assert manager.post("/api/admin/suppliers", json={"name": "Acme"}).json()["code"] == "supplier_exists"
    assert manager.post("/api/admin/categories", json={"name": "Mains"}).json()["code"] == "category_exists"
    assert manager.put("/api/admin/categories/99", json={"name": "Z"}).json()["code"] == "category_not_found"
    assert manager.get("/api/reports/daily_sales?from=2025-01-10&to=2025-01-01").json()["code"] == "invalid_date_range"


# ------------------------------------------------------------------ assistant language
def test_assistant_prompt_follows_ui_locale():
    assert "Uzbek" in ai_router.system_prompt("uz") and "Latin" in ai_router.system_prompt("uz")
    assert "Russian" in ai_router.system_prompt("ru")
    assert "interface language" not in ai_router.system_prompt(None)
