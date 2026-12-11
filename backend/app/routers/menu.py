"""Public menu / tables / settings and the manager's menu, category, table and settings admin."""
import secrets
from typing import Any

import psycopg.errors as pge
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from psycopg.types.json import Jsonb

from ..errors import ApiError
from .. import auth, config, db, state
from ..i18n import (FIELDS, attach_admin_translations, current_lang, localize, save_translations)
from ..services import costing
from typing import Literal

router = APIRouter()
admin = Depends(auth.require_manager)

MENU_SQL = """
SELECT m.menu_id AS id, m.name, m.description, m.price, m.category_id, m.image_url, m.active,
       ARRAY(SELECT a.allergen FROM menu_allergens a WHERE a.menu_id = m.menu_id
             ORDER BY array_position(ARRAY['gluten','dairy','nuts','egg','soy','fish','shellfish','sesame']::varchar[], a.allergen)) AS allergens,
       ARRAY(SELECT d.tag FROM menu_dietary d WHERE d.menu_id = m.menu_id
             ORDER BY array_position(ARRAY['vegetarian','vegan','spicy','halal']::varchar[], d.tag)) AS dietary,
       m.prep_minutes, ap.portions AS available_portions
FROM menu_items m JOIN available_portions ap USING (menu_id)
"""
ADMIN_MENU_SQL = MENU_SQL.replace("USING (menu_id)\n", "USING (menu_id) JOIN dish_cost dc USING (menu_id)\n", 1).replace(
    "ap.portions AS available_portions", "ap.portions AS available_portions, dc.cost, m.price AS _price")


def _with_margin(row: dict) -> dict:
    row.update(costing.margin_fields(row.pop("_price"), row["cost"]))
    return row


def _categories(conn) -> list[dict]:
    return localize(conn, conn.execute("SELECT category_id AS id, name, station, icon FROM categories ORDER BY sort_order, name").fetchall(),
                    "category")


Translations = dict[str, dict[str, str]]


def _lang_match(item: dict, q: str) -> bool:
    """Localized-name search (the Trie only indexes the English names): any word of the name starts with q."""
    ql = q.lower()
    return any(w.startswith(ql) for w in item["name"].lower().replace("-", " ").split()) or item["name"].lower().startswith(ql)


@router.get("/menu")
def menu(q: str | None = None):
    with db.tx() as conn:
        items = localize(conn, conn.execute(MENU_SQL + " WHERE m.active ORDER BY m.name").fetchall(), "menu_item",
                         fields=("name", "description"))
        cats = _categories(conn)
    if q and q.strip():
        with state.lock:
            ids = set(state.menu_trie.prefix(q.strip()))
        translated = current_lang.get() != "en"
        items = [i for i in items if i["id"] in ids or (translated and _lang_match(i, q.strip()))]
    order = {c["id"]: n for n, c in enumerate(cats)}
    items.sort(key=lambda i: (order.get(i["category_id"], 999), i["name"]))
    with db.tx() as conn:
        rank = _popular_ranks(conn)
    for i in items:
        i["popular_rank"] = rank.get(i["id"])
    return {"categories": cats, "items": items}


POPULAR_DAYS = 30
POPULAR_TOP = 12


def _popular_ranks(conn) -> dict[int, int]:
    """menu_id -> 1..POPULAR_TOP by portions sold in the last POPULAR_DAYS days. Only the rank leaves the server, never the counts."""
    rows = conn.execute("SELECT oi.menu_id FROM order_items oi JOIN orders o USING (order_id) "
                        "WHERE o.status <> 'cancelled' AND o.created_at > now() - make_interval(days => %s) "
                        "GROUP BY oi.menu_id ORDER BY sum(oi.qty) DESC, oi.menu_id LIMIT %s", (POPULAR_DAYS, POPULAR_TOP)).fetchall()
    return {r["menu_id"]: n for n, r in enumerate(rows, 1)}


@router.get("/tables/{qr_token}", )
def table_by_token(qr_token: str):
    with db.tx() as conn:
        row = conn.execute("SELECT table_no, label FROM dining_tables WHERE qr_token = %s", (qr_token,)).fetchone()
    if row is None:
        raise ApiError(404, "unknown_table_code", "Unknown table code")
    return row


def _settings(conn) -> dict:
    return conn.execute("SELECT name, address, phone, opening_hours, delivery_fee, min_delivery_order, "
                        "online_ordering_enabled, latitude, longitude, dine_in_radius_m, dine_in_prepay "
                        "FROM cafe_settings WHERE id = 1").fetchone()


@router.get("/settings")
def get_settings():
    with db.tx() as conn:
        st = _settings(conn)
    return {**st, "demo_payments": config.DEMO_PAYMENTS} if st else st


class SettingsIn(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    address: str = Field(max_length=300)
    phone: str = Field(max_length=40)
    opening_hours: dict[str, Any] = Field(max_length=14)
    delivery_fee: float = Field(ge=0)
    min_delivery_order: float = Field(ge=0)
    online_ordering_enabled: bool
    latitude: float | None = Field(default=None, ge=-90, le=90)
    longitude: float | None = Field(default=None, ge=-180, le=180)
    dine_in_radius_m: int = Field(default=150, ge=30, le=2000)
    dine_in_prepay: bool = True


@router.put("/admin/settings", dependencies=[admin])
def put_settings(b: SettingsIn):
    if (b.latitude is None) != (b.longitude is None):
        raise ApiError(422, "location_incomplete", "Set both latitude and longitude, or neither")
    with db.tx() as conn:
        conn.execute(
            "INSERT INTO cafe_settings (id, name, address, phone, opening_hours, delivery_fee, min_delivery_order, "
            "online_ordering_enabled) VALUES (1,%s,%s,%s,%s,%s,%s,%s) ON CONFLICT (id) DO UPDATE SET "
            "name=EXCLUDED.name, address=EXCLUDED.address, phone=EXCLUDED.phone, opening_hours=EXCLUDED.opening_hours, "
            "delivery_fee=EXCLUDED.delivery_fee, min_delivery_order=EXCLUDED.min_delivery_order, "
            "online_ordering_enabled=EXCLUDED.online_ordering_enabled",
            (b.name, b.address, b.phone, Jsonb(b.opening_hours), b.delivery_fee, b.min_delivery_order,
             b.online_ordering_enabled))
        conn.execute("UPDATE cafe_settings SET latitude=%s, longitude=%s, dine_in_radius_m=%s, dine_in_prepay=%s WHERE id = 1",
                     (b.latitude, b.longitude, b.dine_in_radius_m, b.dine_in_prepay))
        return _settings(conn)


# ------------------------------------------------------------------ categories
class CategoryIn(BaseModel):
    name: str = Field(min_length=1, max_length=60)
    sort_order: int = 0
    station: str | None = Field(default=None, pattern=r"^[a-z][a-z_]{1,19}$")
    icon: str | None = Field(default=None, pattern=r"^[a-z]{2,20}$")   # customer menu chip icon; None = from the name
    translations: Translations | None = None        # {"uz": {"name": ...}, "ru": {...}}


def _admin_categories(conn, where: str = "", params: tuple = ()) -> list[dict]:
    rows = conn.execute("SELECT category_id AS id, name, sort_order, station, icon FROM categories" + where +
                        " ORDER BY sort_order, name", params).fetchall()
    attach_admin_translations(conn, rows, "category")
    return localize(conn, rows, "category")

@router.get("/admin/categories", dependencies=[admin])
def list_categories():
    with db.tx() as conn:
        return _admin_categories(conn)


@router.post("/admin/categories", status_code=201, dependencies=[admin])
def create_category(b: CategoryIn):
    try:
        with db.tx() as conn:
            cid = conn.execute("INSERT INTO categories (name, sort_order, station, icon) VALUES (%s,%s,%s,%s) RETURNING category_id",
                               (b.name.strip(), b.sort_order, b.station, b.icon)).fetchone()["category_id"]
            save_translations(conn, "category", cid, b.translations)
            return _admin_categories(conn, " WHERE category_id = %s", (cid,))[0]
    except pge.UniqueViolation:
        raise ApiError(409, "category_exists", "A category with this name already exists")


@router.put("/admin/categories/{cid}", dependencies=[admin])
def update_category(cid: int, b: CategoryIn):
    try:
        with db.tx() as conn:
            row = conn.execute("UPDATE categories SET name=%s, sort_order=%s, station=%s, icon=%s WHERE category_id=%s "
                               "RETURNING category_id", (b.name.strip(), b.sort_order, b.station, b.icon, cid)).fetchone()
            if row is not None:
                save_translations(conn, "category", cid, b.translations)
                row = _admin_categories(conn, " WHERE category_id = %s", (cid,))[0]
    except pge.UniqueViolation:
        raise ApiError(409, "category_exists", "A category with this name already exists")
    if row is None:
        raise ApiError(404, "category_not_found", "Category not found")
    return row


@router.delete("/admin/categories/{cid}", dependencies=[admin])
def delete_category(cid: int):
    try:
        with db.tx() as conn:
            n = conn.execute("DELETE FROM categories WHERE category_id=%s", (cid,)).rowcount
            conn.execute("DELETE FROM translations WHERE entity='category' AND entity_id=%s", (cid,))
    except (pge.ForeignKeyViolation, pge.RestrictViolation):
        raise ApiError(409, "category_in_use", "Category still has dishes")
    if not n:
        raise ApiError(404, "category_not_found", "Category not found")
    return {"ok": True}


# ------------------------------------------------------------------ menu items + recipes
class RecipeLine(BaseModel):
    ingredient_id: int
    qty: float = Field(gt=0)


class MenuIn(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    description: str = Field(default="", max_length=1000)
    price: float = Field(ge=0, le=1_000_000_000)
    category_id: int
    # our own uploads / bundled photos, or an https image; nothing that could run code or leak over plain http
    image_url: str | None = Field(default=None, max_length=500,
                                  pattern=r"^(/api/uploads/[A-Za-z0-9_-]{8,40}\.(jpg|png|webp|gif)|/img/[A-Za-z0-9/_.-]{1,200}|https://[^\s\"'<>\\]{4,480})$")
    active: bool = True
    allergens: list[Literal["gluten", "dairy", "nuts", "egg", "soy", "fish", "shellfish", "sesame"]] = []
    dietary: list[Literal["vegetarian", "vegan", "spicy", "halal"]] = []
    prep_minutes: int = Field(default=10, ge=1, le=240)
    recipe: list[RecipeLine] | None = None
    translations: Translations | None = None        # {"uz": {"name": ..., "description": ...}, "ru": {...}}


def _recipe(conn, menu_id: int) -> list[dict]:
    return localize(conn, conn.execute("SELECT ri.ingredient_id, i.name AS ingredient_name, i.unit, ri.qty FROM recipe_ingredients ri "
                                       "JOIN ingredients i USING (ingredient_id) WHERE ri.menu_id=%s ORDER BY i.name", (menu_id,)).fetchall(),
                    "ingredient", id_key="ingredient_id", out_key={"name": "ingredient_name"})


def _admin_item(conn, menu_id: int) -> dict:
    row = conn.execute(ADMIN_MENU_SQL + " WHERE m.menu_id=%s", (menu_id,)).fetchone()
    if row is None:
        raise ApiError(404, "dish_not_found", "Dish not found")
    _with_margin(row)
    row["recipe"] = _recipe(conn, menu_id)
    attach_admin_translations(conn, [row], "menu_item")
    localize(conn, [row], "menu_item", fields=("name", "description"))
    return row


def _set_recipe(conn, menu_id: int, lines: list[RecipeLine]) -> None:
    ids = [l.ingredient_id for l in lines]
    if len(set(ids)) != len(ids):
        raise ApiError(422, "recipe_duplicate_ingredient", "Duplicate ingredient in recipe")
    conn.execute("DELETE FROM recipe_ingredients WHERE menu_id=%s", (menu_id,))
    try:
        with conn.cursor() as cur:
            cur.executemany("INSERT INTO recipe_ingredients (menu_id, ingredient_id, qty) VALUES (%s,%s,%s)",
                            [(menu_id, l.ingredient_id, l.qty) for l in lines])
    except pge.ForeignKeyViolation:
        raise ApiError(422, "unknown_ingredient", "Unknown ingredient in recipe")


def _reindex() -> None:
    with db.tx() as conn:
        state.rebuild_trie(conn)


@router.get("/admin/menu", dependencies=[admin])
def admin_menu():
    with db.tx() as conn:
        items = [_with_margin(r) for r in conn.execute(ADMIN_MENU_SQL + " ORDER BY m.name").fetchall()]
        attach_admin_translations(conn, items, "menu_item")
        localize(conn, items, "menu_item", fields=("name", "description"))
        recipes: dict[int, list] = {}
        for r in conn.execute("SELECT ri.menu_id, ri.ingredient_id, i.name AS ingredient_name, i.unit, ri.qty "
                              "FROM recipe_ingredients ri JOIN ingredients i USING (ingredient_id) ORDER BY i.name").fetchall():
            recipes.setdefault(r.pop("menu_id"), []).append(r)
        for it in items:
            it["recipe"] = localize(conn, recipes.get(it["id"], []), "ingredient", id_key="ingredient_id",
                                    out_key={"name": "ingredient_name"})
    return items


def set_tags(conn, menu_id: int, allergens, dietary) -> None:
    """Replace a dish's allergens and dietary tags: one row each in menu_allergens / menu_dietary (1NF)."""
    conn.execute("DELETE FROM menu_allergens WHERE menu_id = %s", (menu_id,))
    conn.execute("DELETE FROM menu_dietary WHERE menu_id = %s", (menu_id,))
    with conn.cursor() as cur:
        if allergens:
            cur.executemany("INSERT INTO menu_allergens (menu_id, allergen) VALUES (%s, %s)", [(menu_id, a) for a in dict.fromkeys(allergens)])
        if dietary:
            cur.executemany("INSERT INTO menu_dietary (menu_id, tag) VALUES (%s, %s)", [(menu_id, d) for d in dict.fromkeys(dietary)])


@router.post("/admin/menu", status_code=201, dependencies=[admin])
def create_menu(b: MenuIn):
    try:
        with db.tx() as conn:
            mid = conn.execute("INSERT INTO menu_items (name, description, price, category_id, image_url, active, "
                               "prep_minutes) VALUES (%s,%s,%s,%s,%s,%s,%s) RETURNING menu_id",
                               (b.name.strip(), b.description, b.price, b.category_id, b.image_url, b.active,
                                b.prep_minutes)).fetchone()["menu_id"]
            set_tags(conn, mid, b.allergens, b.dietary)
            save_translations(conn, "menu_item", mid, b.translations)
            if b.recipe:
                _set_recipe(conn, mid, b.recipe)
            out = _admin_item(conn, mid)
    except pge.UniqueViolation:
        raise ApiError(409, "dish_exists", "A dish with this name already exists")
    except pge.ForeignKeyViolation:
        raise ApiError(422, "unknown_category", "Unknown category")
    _reindex()
    return out


@router.put("/admin/menu/{mid}", dependencies=[admin])
def update_menu(mid: int, b: MenuIn):
    try:
        with db.tx() as conn:
            n = conn.execute("UPDATE menu_items SET name=%s, description=%s, price=%s, category_id=%s, image_url=%s, "
                             "active=%s, prep_minutes=%s WHERE menu_id=%s",
                             (b.name.strip(), b.description, b.price, b.category_id, b.image_url, b.active,
                              b.prep_minutes, mid)).rowcount
            if not n:
                raise ApiError(404, "dish_not_found", "Dish not found")
            set_tags(conn, mid, b.allergens, b.dietary)
            save_translations(conn, "menu_item", mid, b.translations)
            if b.recipe is not None:
                _set_recipe(conn, mid, b.recipe)
            out = _admin_item(conn, mid)
    except pge.UniqueViolation:
        raise ApiError(409, "dish_exists", "A dish with this name already exists")
    except pge.ForeignKeyViolation:
        raise ApiError(422, "unknown_category", "Unknown category")
    _reindex()
    return out


class ActiveIn(BaseModel):
    active: bool


@router.patch("/admin/menu/{mid}/active", dependencies=[admin])
def set_menu_active(mid: int, b: ActiveIn):
    with db.tx() as conn:
        n = conn.execute("UPDATE menu_items SET active=%s WHERE menu_id=%s", (b.active, mid)).rowcount
    if not n:
        raise ApiError(404, "dish_not_found", "Dish not found")
    return {"id": mid, "active": b.active}


@router.delete("/admin/menu/{mid}", dependencies=[admin])
def delete_menu(mid: int):
    try:
        with db.tx() as conn:
            conn.execute("DELETE FROM recipe_ingredients WHERE menu_id=%s", (mid,))
            n = conn.execute("DELETE FROM menu_items WHERE menu_id=%s", (mid,)).rowcount
            conn.execute("DELETE FROM translations WHERE entity='menu_item' AND entity_id=%s", (mid,))
    except (pge.ForeignKeyViolation, pge.RestrictViolation):
        raise ApiError(409, "dish_has_orders", "Dish has been ordered before; deactivate it instead")
    if not n:
        raise ApiError(404, "dish_not_found", "Dish not found")
    _reindex()
    return {"ok": True}


@router.get("/admin/menu/{mid}/recipe", dependencies=[admin])
def get_recipe(mid: int):
    with db.tx() as conn:
        _admin_item(conn, mid)
        return _recipe(conn, mid)


@router.put("/admin/menu/{mid}/recipe", dependencies=[admin])
def put_recipe(mid: int, lines: list[RecipeLine]):
    with db.tx() as conn:
        _admin_item(conn, mid)
        _set_recipe(conn, mid, lines)
        return _recipe(conn, mid)


# ------------------------------------------------------------------ dining tables
class TableIn(BaseModel):
    table_no: int | None = Field(default=None, gt=0)
    label: str | None = Field(default=None, max_length=40)


def new_qr_token() -> str:
    return secrets.token_urlsafe(18)          # 144 bits: cannot be guessed


@router.get("/admin/tables", dependencies=[admin])
def list_tables():
    with db.tx() as conn:
        return conn.execute("SELECT table_no, label, qr_token FROM dining_tables ORDER BY table_no").fetchall()


@router.post("/admin/tables", status_code=201, dependencies=[admin])
def create_table(b: TableIn):
    try:
        with db.tx() as conn:
            no = b.table_no or conn.execute("SELECT COALESCE(MAX(table_no), 0) + 1 AS n FROM dining_tables").fetchone()["n"]
            return conn.execute("INSERT INTO dining_tables (table_no, label, qr_token) VALUES (%s,%s,%s) "
                                "RETURNING table_no, label, qr_token",
                                (no, (b.label or f"Table {no}").strip(), new_qr_token())).fetchone()
    except pge.UniqueViolation:
        raise ApiError(409, "table_exists", "This table already exists")


@router.put("/admin/tables/{table_no}", dependencies=[admin])
def update_table(table_no: int, b: TableIn):
    with db.tx() as conn:
        row = conn.execute("UPDATE dining_tables SET label=%s WHERE table_no=%s RETURNING table_no, label, qr_token",
                           ((b.label or f"Table {table_no}").strip(), table_no)).fetchone()
    if row is None:
        raise ApiError(404, "table_not_found", "Table not found")
    return row


@router.post("/admin/tables/{table_no}/rotate-qr", dependencies=[admin])
def rotate_qr(table_no: int):
    """New QR code for a table: the old one (e.g. photographed by a past guest) stops working. Print the new one."""
    with db.tx() as conn:
        row = conn.execute("UPDATE dining_tables SET qr_token=%s WHERE table_no=%s RETURNING table_no, label, qr_token",
                           (new_qr_token(), table_no)).fetchone()
    if row is None:
        raise ApiError(404, "table_not_found", "Table not found")
    return row


@router.delete("/admin/tables/{table_no}", dependencies=[admin])
def delete_table(table_no: int):
    try:
        with db.tx() as conn:
            n = conn.execute("DELETE FROM dining_tables WHERE table_no=%s", (table_no,)).rowcount
    except (pge.ForeignKeyViolation, pge.RestrictViolation):
        raise ApiError(409, "table_in_use", "This table has order history and cannot be deleted")
    if not n:
        raise ApiError(404, "table_not_found", "Table not found")
    return {"ok": True}
