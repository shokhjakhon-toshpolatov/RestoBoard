"""psycopg 3 connection pool. DATABASE_URL env (default postgresql://localhost/cafe)."""
from __future__ import annotations

import os
from contextlib import contextmanager
from typing import Iterator

import psycopg
from psycopg.rows import dict_row
from psycopg_pool import ConnectionPool

_pool: ConnectionPool | None = None


def database_url() -> str:
    return os.environ.get("DATABASE_URL", "postgresql://localhost/cafe")


def init_pool(url: str | None = None) -> ConnectionPool:
    global _pool
    if _pool is not None:
        _pool.close()
    _pool = ConnectionPool(
        url or database_url(),
        min_size=1,
        max_size=int(os.environ.get("DB_POOL_MAX", "20")),
        kwargs={"row_factory": dict_row, "options": "-c timezone=Asia/Tashkent"},
        open=False,
    )
    _pool.open(wait=True, timeout=15)
    return _pool


def close_pool() -> None:
    global _pool
    if _pool is not None:
        _pool.close()
        _pool = None


@contextmanager
def tx() -> Iterator[psycopg.Connection]:
    """A pooled connection inside ONE transaction: commits on success, rolls back on error."""
    assert _pool is not None, "pool not initialised"
    with _pool.connection() as conn:   # commits / rolls back on exit
        yield conn
