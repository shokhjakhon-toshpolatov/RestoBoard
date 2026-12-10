#!/usr/bin/env python
"""Sample staff for the cafe: chefs, waiters, couriers (active, pending, blocked), a second manager. Idempotent; safe to run on a live database.

    python sql/seed_staff.py              # uses DATABASE_URL (default postgresql://localhost/cafe)

Every demo account signs in with a simple username (owner, manager, cook1, waiter1, courier1, ...) and the one shared
password  Demo1234! Names and numbers are made up.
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

PASSWORD = "Demo1234!"           # the one demo password for every seeded account (SEED_PASSWORD replaces it)
# (name, role, status)
STAFF = [
    ("Nilufar Saidova", "manager", "active"),
    ("Bobur Rahimov", "kitchen", "active"), ("Dilnoza Karimova", "kitchen", "active"), ("Jasur Tursunov", "kitchen", "active"),
    ("Sardor Aliyev", "courier", "active"), ("Otabek Yusupov", "courier", "active"), ("Mirzo Nazarov", "courier", "active"),
    ("Akmal Ismoilov", "courier", "active"), ("Rustam Qodirov", "courier", "active"),
    ("Shahzod Ergashev", "courier", "pending"), ("Kamola Ortiqova", "courier", "pending"),     # applied, waiting for the manager
    ("Timur Hasanov", "courier", "blocked"),
    ("Madina Rashidova", "waiter", "active"), ("Sherzod Umarov", "waiter", "active"),
    ("Laylo Nematova", "waiter", "pending"),                                                  # applied, waiting for the manager
]
EXISTING_PHONES = {"owner": "+998 71 200 10 01", "cook1": "+998 71 200 10 02"}
USERNAME_BASE = {"manager": "manager", "kitchen": "cook", "waiter": "waiter", "courier": "courier"}


def usernames() -> list[str]:
    """manager, cook2, cook3, waiter1, courier1, ... in STAFF order (cook1 and owner come from seed.py)."""
    n = {"kitchen": 1, "waiter": 0, "courier": 0, "manager": 0}
    out = []
    for _name, role, _status in STAFF:
        n[role] += 1
        out.append("manager" if role == "manager" and n[role] == 1 else f"{USERNAME_BASE[role]}{n[role]}")
    return out


def add_staff(conn) -> int:
    rng = random.Random(2024)                              # same numbers on every run
    pw = auth.hash_password(demo_password(PASSWORD))
    added = 0
    for (name, role, status), username in zip(STAFF, usernames()):
        phone = f"+998 {rng.choice([90, 91, 93, 94, 95, 97, 99, 33, 88])} {rng.randint(100, 999)} {rng.randint(10, 99)} {rng.randint(10, 99)}"
        added += conn.execute("INSERT INTO users (name, username, password_hash, role, phone, status) VALUES (%s,%s,%s,%s,%s,%s) "
                              "ON CONFLICT DO NOTHING", (name, username, pw, role, phone, status)).rowcount
    for username, phone in EXISTING_PHONES.items():
        conn.execute("UPDATE users SET phone = %s WHERE username = %s AND phone IS NULL", (phone, username))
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
