"""Test fixtures. Uses a SEPARATE database (cafe_test) - schema is re-applied once per session and
all data is wiped before every test. TEST_DATABASE_URL overrides; default = DATABASE_URL with db name cafe_test."""
import os
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))


def _test_url() -> str:
    if os.environ.get("TEST_DATABASE_URL"):
        return os.environ["TEST_DATABASE_URL"]
    base = os.environ.get("DATABASE_URL", "postgresql://localhost/cafe")
    head, _, tail = base.partition("?")
    return head.rsplit("/", 1)[0] + "/cafe_test" + (("?" + tail) if tail else "")


os.environ["DATABASE_URL"] = _test_url()
os.environ["JWT_SECRET"] = "test-only-secret-" + "x" * 40
os.environ.setdefault("DEMO_PAYMENTS", "1")

import psycopg  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from app import auth, db, ratelimit, state  # noqa: E402
from app.main import app  # noqa: E402

TABLES = ("revoked_tokens, cash_counts, budgets, expenses, expense_templates, promo_codes, translations, stock_count_lines, stock_counts, purchase_order_lines, purchase_orders, table_sessions, suppliers, ai_messages, ai_conversations, stock_movements, stock_batches, order_items, orders, recipe_ingredients, ingredients, menu_items, "
          "categories, dining_tables, cafe_settings, users")
_HASH = {}


@pytest.fixture(scope="session", autouse=True)
def _schema():
    with psycopg.connect(os.environ["DATABASE_URL"], autocommit=True) as c:
        c.execute((ROOT / "sql" / "schema.sql").read_text())
    db.init_pool()
    yield
    db.close_pool()


@pytest.fixture(autouse=True)
def clean(_schema):
    """Wipe data and insert the fixed baseline: users, settings, 3 tables, one category."""
    ratelimit.reset()
    with db.tx() as conn:
        conn.execute(f"TRUNCATE {TABLES} RESTART IDENTITY CASCADE")
        for name, email, pw, role in (("Mia Manager", "manager@cafe.local", "manager123", "manager"),
                                      ("Kit Kitchen", "kitchen@cafe.local", "kitchen123", "kitchen")):
            if pw not in _HASH:
                _HASH[pw] = auth.hash_password(pw)
            h = _HASH[pw]
            conn.execute("INSERT INTO users (name,email,password_hash,role) VALUES (%s,%s,%s,%s)", (name, email, h, role))
        # baseline: pay-later tables and no location set; test_dine_in_guard.py covers prepay + the location check
        conn.execute("INSERT INTO cafe_settings (id,name,address,phone,opening_hours,delivery_fee,min_delivery_order,"
                     "online_ordering_enabled,dine_in_prepay) VALUES (1,'Test Cafe','Somewhere 1','+998 71 000 00 00','{}',"
                     "10000,30000,true,false)")
        for n in (1, 2, 3):
            conn.execute("INSERT INTO dining_tables (table_no,label,qr_token) VALUES (%s,%s,%s)", (n, f"Table {n}", f"tok{n}"))
        conn.execute("INSERT INTO categories (name) VALUES ('Mains')")
        state.rebuild_queue(conn)
        state.rebuild_trie(conn)
    yield


def make_client(role: str | None = None) -> TestClient:
    c = TestClient(app)
    if role:
        r = c.post("/api/auth/login", json={"email": f"{role}@cafe.local", "password": f"{role}123"})
        assert r.status_code == 200, r.text
    return c


@pytest.fixture
def anon():
    return make_client()


@pytest.fixture
def kitchen():
    return make_client("kitchen")


@pytest.fixture
def manager():
    return make_client("manager")


# ---- data helpers -------------------------------------------------------------------------------
def add_ingredient(name="Chicken", unit="g", low=0) -> int:
    with db.tx() as c:
        return c.execute("INSERT INTO ingredients (name,unit,low_level) VALUES (%s,%s,%s) RETURNING ingredient_id",
                         (name, unit, low)).fetchone()["ingredient_id"]


def add_batch(ing_id: int, qty, days=10) -> int:
    with db.tx() as c:
        return c.execute("INSERT INTO stock_batches (ingredient_id,received_qty,received_at,expires_on) "
                         "VALUES (%s,%s,now() - interval '20 days',current_date + %s) RETURNING batch_id",
                         (ing_id, qty, days)).fetchone()["batch_id"]


def add_dish(name="Burger", price=50000, recipe=(), active=True) -> int:
    with db.tx() as c:
        mid = c.execute("INSERT INTO menu_items (name,price,category_id,active) VALUES (%s,%s,1,%s) RETURNING menu_id",
                        (name, price, active)).fetchone()["menu_id"]
        for ing, q in recipe:
            c.execute("INSERT INTO recipe_ingredients (menu_id,ingredient_id,qty) VALUES (%s,%s,%s)", (mid, ing, q))
        state.rebuild_trie(c)
    return mid


def balance(ing_id: int) -> dict:
    with db.tx() as c:
        return c.execute("SELECT on_hand, reserved, available FROM stock_balance WHERE ingredient_id=%s", (ing_id,)).fetchone()


def place(client, menu_id, qty=1, table_no=1, **extra) -> dict:
    body = {"channel": "dine_in", "table_no": table_no, "table_token": f"tok{table_no}",
            "items": [{"menu_id": menu_id, "qty": qty}], "note": ""}
    body.update(extra)
    r = client.post("/api/orders", json=body)
    assert r.status_code == 201, r.text
    return r.json()
