"""Public menu / tables / settings and the manager's menu, category, table and settings admin."""
import secrets
from typing import Any

import psycopg.errors as pge
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from psycopg.types.json import Jsonb

from .. import auth, db, state
from ..services import costing
from typing import Literal

router = APIRouter()
admin = Depends(auth.require_manager)

MENU_SQL = """
SELECT m.menu_id AS id, m.name, m.description, m.price, m.category_id, m.image_url, m.active,
       m.allergens, m.dietary, m.prep_minutes, ap.portions AS available_portions
FROM menu_items m JOIN available_portions ap USING (menu_id)
"""
ADMIN_MENU_SQL = MENU_SQL.replace("USING (menu_id)\n", "USING (menu_id) JOIN dish_cost dc USING (menu_id)\n", 1).replace(
    "ap.portions AS available_portions", "ap.portions AS available_portions, dc.cost, m.price AS _price")


def _with_margin(row: dict) -> dict:
    row.update(costing.margin_fields(row.pop("_price"), row["cost"]))
    return row


def _categories(conn) -> list[dict]:
    return conn.execute("SELECT category_id AS id, name, station FROM categories ORDER BY sort_order, name").fetchall()


@router.get("/menu")
def menu(q: str | None = None):
    with db.tx() as conn:
        items = conn.execute(MENU_SQL + " WHERE m.active ORDER BY m.name").fetchall()
        cats = _categories(conn)
    if q and q.strip():
        with state.lock:
            ids = set(state.menu_trie.prefix(q.strip()))
        items = [i for i in items if i["id"] in ids]
    order = {c["id"]: n for n, c in enumerate(cats)}
    items.sort(key=lambda i: (order.get(i["category_id"], 999), i["name"]))
    return {"categories": cats, "items": items}


@router.get("/tables/{qr_token}", )
def table_by_token(qr_token: str):
    with db.tx() as conn:
        row = conn.execute("SELECT table_no, label FROM dining_tables WHERE qr_token = %s", (qr_token,)).fetchone()
    if row is None:
        raise HTTPException(404, "Unknown table code")
    return row


def _settings(conn) -> dict:
    return conn.execute("SELECT name, address, phone, opening_hours, delivery_fee, min_delivery_order, "
                        "online_ordering_enabled FROM cafe_settings WHERE id = 1").fetchone()


@router.get("/settings")
def get_settings():
    with db.tx() as conn:
        return _settings(conn)


class SettingsIn(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    address: str
    phone: str = Field(max_length=40)
    opening_hours: dict[str, Any]
    delivery_fee: float = Field(ge=0)
    min_delivery_order: float = Field(ge=0)
    online_ordering_enabled: bool


@router.put("/admin/settings", dependencies=[admin])
def put_settings(b: SettingsIn):
    with db.tx() as conn:
        conn.execute(
            "INSERT INTO cafe_settings (id, name, address, phone, opening_hours, delivery_fee, min_delivery_order, "
            "online_ordering_enabled) VALUES (1,%s,%s,%s,%s,%s,%s,%s) ON CONFLICT (id) DO UPDATE SET "
            "name=EXCLUDED.name, address=EXCLUDED.address, phone=EXCLUDED.phone, opening_hours=EXCLUDED.opening_hours, "
            "delivery_fee=EXCLUDED.delivery_fee, min_delivery_order=EXCLUDED.min_delivery_order, "
            "online_ordering_enabled=EXCLUDED.online_ordering_enabled",
            (b.name, b.address, b.phone, Jsonb(b.opening_hours), b.delivery_fee, b.min_delivery_order,
             b.online_ordering_enabled))
        return _settings(conn)


# ------------------------------------------------------------------ categories
class CategoryIn(BaseModel):
    name: str = Field(min_length=1, max_length=60)
    sort_order: int = 0
    station: str | None = Field(default=None, pattern=r"^[a-z][a-z_]{1,19}$")


@router.get("/admin/categories", dependencies=[admin])
def list_categories():
    with db.tx() as conn:
        return conn.execute("SELECT category_id AS id, name, sort_order, station FROM categories ORDER BY sort_order, name").fetchall()


@router.post("/admin/categories", status_code=201, dependencies=[admin])
def create_category(b: CategoryIn):
    try:
        with db.tx() as conn:
            return conn.execute("INSERT INTO categories (name, sort_order, station) VALUES (%s,%s,%s) "
                                "RETURNING category_id AS id, name, sort_order, station", (b.name.strip(), b.sort_order, b.station)).fetchone()
    except pge.UniqueViolation:
        raise HTTPException(409, "A category with this name already exists")


@router.put("/admin/categories/{cid}", dependencies=[admin])
def update_category(cid: int, b: CategoryIn):
    try:
        with db.tx() as conn:
            row = conn.execute("UPDATE categories SET name=%s, sort_order=%s, station=%s WHERE category_id=%s "
                               "RETURNING category_id AS id, name, sort_order, station", (b.name.strip(), b.sort_order, b.station, cid)).fetchone()
    except pge.UniqueViolation:
        raise HTTPException(409, "A category with this name already exists")
    if row is None:
        raise HTTPException(404, "Category not found")
    return row


@router.delete("/admin/categories/{cid}", dependencies=[admin])
def delete_category(cid: int):
    try:
        with db.tx() as conn:
            n = conn.execute("DELETE FROM categories WHERE category_id=%s", (cid,)).rowcount
    except pge.ForeignKeyViolation:
        raise HTTPException(409, "Category still has dishes")
    if not n:
        raise HTTPException(404, "Category not found")
    return {"ok": True}


# ------------------------------------------------------------------ menu items + recipes
class RecipeLine(BaseModel):
    ingredient_id: int
    qty: float = Field(gt=0)


class MenuIn(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    description: str = ""
    price: float = Field(ge=0)
    category_id: int
    image_url: str | None = None
    active: bool = True
    allergens: list[Literal["gluten", "dairy", "nuts", "egg", "soy", "fish", "shellfish", "sesame"]] = []
    dietary: list[Literal["vegetarian", "vegan", "spicy", "halal"]] = []
    prep_minutes: int = Field(default=10, ge=1, le=240)
    recipe: list[RecipeLine] | None = None


def _recipe(conn, menu_id: int) -> list[dict]:
    return conn.execute("SELECT ri.ingredient_id, i.name AS ingredient_name, i.unit, ri.qty FROM recipe_ingredients ri "
                        "JOIN ingredients i USING (ingredient_id) WHERE ri.menu_id=%s ORDER BY i.name", (menu_id,)).fetchall()


def _admin_item(conn, menu_id: int) -> dict:
    row = conn.execute(ADMIN_MENU_SQL + " WHERE m.menu_id=%s", (menu_id,)).fetchone()
    if row is None:
        raise HTTPException(404, "Dish not found")
    _with_margin(row)
    row["recipe"] = _recipe(conn, menu_id)
    return row


def _set_recipe(conn, menu_id: int, lines: list[RecipeLine]) -> None:
    ids = [l.ingredient_id for l in lines]
    if len(set(ids)) != len(ids):
        raise HTTPException(422, "Duplicate ingredient in recipe")
    conn.execute("DELETE FROM recipe_ingredients WHERE menu_id=%s", (menu_id,))
    try:
        with conn.cursor() as cur:
            cur.executemany("INSERT INTO recipe_ingredients (menu_id, ingredient_id, qty) VALUES (%s,%s,%s)",
                            [(menu_id, l.ingredient_id, l.qty) for l in lines])
    except pge.ForeignKeyViolation:
        raise HTTPException(422, "Unknown ingredient in recipe")


def _reindex() -> None:
    with db.tx() as conn:
        state.rebuild_trie(conn)


@router.get("/admin/menu", dependencies=[admin])
def admin_menu():
    with db.tx() as conn:
        items = [_with_margin(r) for r in conn.execute(ADMIN_MENU_SQL + " ORDER BY m.name").fetchall()]
        recipes: dict[int, list] = {}
        for r in conn.execute("SELECT ri.menu_id, ri.ingredient_id, i.name AS ingredient_name, i.unit, ri.qty "
                              "FROM recipe_ingredients ri JOIN ingredients i USING (ingredient_id) ORDER BY i.name").fetchall():
            recipes.setdefault(r.pop("menu_id"), []).append(r)
        for it in items:
            it["recipe"] = recipes.get(it["id"], [])
    return items


@router.post("/admin/menu", status_code=201, dependencies=[admin])
def create_menu(b: MenuIn):
    try:
        with db.tx() as conn:
            mid = conn.execute("INSERT INTO menu_items (name, description, price, category_id, image_url, active, allergens, dietary, "
                               "prep_minutes) VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s) RETURNING menu_id",
                               (b.name.strip(), b.description, b.price, b.category_id, b.image_url, b.active,
                                list(b.allergens), list(b.dietary), b.prep_minutes)).fetchone()["menu_id"]
            if b.recipe:
                _set_recipe(conn, mid, b.recipe)
            out = _admin_item(conn, mid)
    except pge.UniqueViolation:
        raise HTTPException(409, "A dish with this name already exists")
    except pge.ForeignKeyViolation:
        raise HTTPException(422, "Unknown category")
    _reindex()
    return out


@router.put("/admin/menu/{mid}", dependencies=[admin])
def update_menu(mid: int, b: MenuIn):
    try:
        with db.tx() as conn:
            n = conn.execute("UPDATE menu_items SET name=%s, description=%s, price=%s, category_id=%s, image_url=%s, "
                             "active=%s, allergens=%s, dietary=%s, prep_minutes=%s WHERE menu_id=%s",
                             (b.name.strip(), b.description, b.price, b.category_id, b.image_url, b.active,
                              list(b.allergens), list(b.dietary), b.prep_minutes, mid)).rowcount
            if not n:
                raise HTTPException(404, "Dish not found")
            if b.recipe is not None:
                _set_recipe(conn, mid, b.recipe)
            out = _admin_item(conn, mid)
    except pge.UniqueViolation:
        raise HTTPException(409, "A dish with this name already exists")
    except pge.ForeignKeyViolation:
        raise HTTPException(422, "Unknown category")
    _reindex()
    return out


@router.delete("/admin/menu/{mid}", dependencies=[admin])
def delete_menu(mid: int):
    try:
        with db.tx() as conn:
            conn.execute("DELETE FROM recipe_ingredients WHERE menu_id=%s", (mid,))
            n = conn.execute("DELETE FROM menu_items WHERE menu_id=%s", (mid,)).rowcount
    except pge.ForeignKeyViolation:
        raise HTTPException(409, "Dish has been ordered before; deactivate it instead")
    if not n:
        raise HTTPException(404, "Dish not found")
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
                                (no, (b.label or f"Table {no}").strip(), secrets.token_urlsafe(9))).fetchone()
    except pge.UniqueViolation:
        raise HTTPException(409, "This table already exists")
