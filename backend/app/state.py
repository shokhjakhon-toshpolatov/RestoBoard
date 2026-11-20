"""Process-wide in-memory state: the kitchen FIFO queue (LinkedQueue) and the menu Trie."""
from __future__ import annotations

import threading

from .dsa.queue import LinkedQueue
from .dsa.trie import Trie

kitchen_queue = LinkedQueue()      # ids of ACCEPTED orders, oldest first
menu_trie = Trie()                 # active menu item names -> menu_id
lock = threading.Lock()            # guards queue/trie mutations
event_version = 0                  # bumped on any order change (SSE)


def bump() -> None:
    global event_version
    event_version += 1


def rebuild_queue(conn) -> None:
    rows = conn.execute("SELECT order_id FROM orders WHERE status = 'accepted' "
                        "ORDER BY accepted_at, order_id").fetchall()
    with lock:
        kitchen_queue.clear()
        for r in rows:
            kitchen_queue.enqueue(r["order_id"])


def rebuild_trie(conn) -> None:
    rows = conn.execute("SELECT menu_id, name FROM menu_items WHERE active").fetchall()
    with lock:
        global menu_trie
        t = Trie()
        for r in rows:
            t.insert(r["name"], r["menu_id"])
        menu_trie = t
