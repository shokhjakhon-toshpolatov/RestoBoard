#!/usr/bin/env python
"""Sample staff for the cafe: chefs, couriers (active, pending, blocked), a second manager. Idempotent; safe to run on a live database.

    python sql/seed_staff.py              # uses DATABASE_URL (default postgresql://localhost/cafe)

Every sample account signs in with the password  staff123  (e-mail = first.last@restoboard.uz). Names and numbers are made up.
Also called by seed.py. `assign_couriers` gives past delivery orders a courier so the data looks lived-in.
"""
from __future__ import annotations

import argparse
import os
import random
import sys
from pathlib import Path

import psycopg
from psycopg.rows import dict_row

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from app import auth, config  # noqa: E402


def demo_password(default: str) -> str:
    """The well-known demo passwords are for a local database only. SEED_PASSWORD replaces all of them; in production
    (APP_ENV=production) it is required, so a public server is never seeded with manager123 and friends."""
    pw = (os.environ.get("SEED_PASSWORD") or "").strip()
    if pw:
        auth.check_password(pw)
        return pw
    if config.PRODUCTION:
        raise SystemExit("Refusing to seed demo passwords in production: set SEED_PASSWORD to a strong password first.")
    return default

PASSWORD = "staff123"
# (name, role, status)
STAFF = [
    ("Nilufar Saidova", "manager", "active"),
    ("Bobur Rahimov", "kitchen", "active"), ("Dilnoza Karimova", "kitchen", "active"), ("Jasur Tursunov", "kitchen", "active"),
    ("Sardor Aliyev", "courier", "active"), ("Otabek Yusupov", "courier", "active"), ("Mirzo Nazarov", "courier", "active"),
    ("Akmal Ismoilov", "courier", "active"), ("Rustam Qodirov", "courier", "active"),
    ("Shahzod Ergashev", "courier", "pending"), ("Kamola Ortiqova", "courier", "pending"),     # applied, waiting for the manager
    ("Timur Hasanov", "courier", "blocked"),
]
EXISTING_PHONES = {"manager@cafe.local": "+998 71 200 10 01", "kitchen@cafe.local": "+998 71 200 10 02"}


def email_for(name: str) -> str:
    return name.lower().replace(" ", ".") + "@restoboard.uz"


def add_staff(conn) -> int:
    rng = random.Random(2024)                              # same numbers on every run
    pw = auth.hash_password(demo_password(PASSWORD))
    added = 0
    for name, role, status in STAFF:
        phone = f"+998 {rng.choice([90, 91, 93, 94, 95, 97, 99, 33, 88])} {rng.randint(100, 999)} {rng.randint(10, 99)} {rng.randint(10, 99)}"
        added += conn.execute("INSERT INTO users (name, email, password_hash, role, phone, status) VALUES (%s,%s,%s,%s,%s,%s) "
                              "ON CONFLICT (email) DO NOTHING", (name, email_for(name), pw, role, phone, status)).rowcount
    for email, phone in EXISTING_PHONES.items():
        conn.execute("UPDATE users SET phone = %s WHERE email = %s AND phone IS NULL", (phone, email))
    return added


def assign_couriers(conn) -> int:
    """Past delivery orders get one of the active couriers (spread evenly), so courier stats are not empty."""
    ids = [r["user_id"] for r in conn.execute("SELECT user_id FROM users WHERE role = 'courier' AND status = 'active' ORDER BY user_id").fetchall()]
    if not ids:
        return 0
    return conn.execute("UPDATE orders SET courier_id = (%s::int[])[1 + order_id %% %s] WHERE channel = 'delivery' AND status = 'served' AND courier_id IS NULL",
                        (ids, len(ids))).rowcount


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--url", default=os.environ.get("DATABASE_URL", "postgresql://localhost/cafe"))
    a = ap.parse_args()
    with psycopg.connect(a.url, row_factory=dict_row) as conn:
        n = add_staff(conn)
        m = assign_couriers(conn)
    print(f"staff added: {n}; past deliveries given a courier: {m}")


if __name__ == "__main__":
    main()
