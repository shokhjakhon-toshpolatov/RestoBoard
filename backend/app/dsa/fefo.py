"""First-Expired-First-Out batch allocation.

Three ways to take the earliest-expiring batches first, all returning identical allocations (tested):

``allocate_fefo``   USED BY THE APP. Sort the usable batches by (expires_on, batch_id) with Python's built-in
                    sort (Timsort, written in C), then take them in order.  O(b log b) time, O(b) extra space;
                    a cafe has only a few batches per ingredient, so this is a handful of comparisons.
``allocate_heap``   Our first version: build our own MinHeap in O(b), then pop the k batches needed, O(k log b).
                    Better complexity when k is much smaller than b, but slower in practice: the sort runs in C,
                    our heap in Python. Measured in bench/fefo_compare.py; the sort was faster at every size.
``allocate_linear`` Baseline: scan all remaining batches for the minimum on every pick, O(b * k).
"""
from __future__ import annotations

from decimal import Decimal
from typing import Sequence

from .heap import MinHeap

# A batch is (expires_on, batch_id, available_qty)
Batch = tuple


class InsufficientStock(Exception):
    def __init__(self, need, have):
        self.need, self.have = need, have
        super().__init__(f"need {need}, have {have}")


def _take(ordered, need) -> list[tuple[int, Decimal]]:
    """Greedy: take batches in the given (earliest-first) order until `need` is covered."""
    remaining = need
    out: list[tuple[int, Decimal]] = []
    for _exp, batch_id, avail in ordered:
        if remaining <= 0:
            break
        take = avail if avail < remaining else remaining
        out.append((batch_id, take))
        remaining -= take
    if remaining > 0:
        raise InsufficientStock(need, need - remaining)
    return out


def allocate_fefo(batches: Sequence[Batch], need) -> list[tuple[int, Decimal]]:
    """Return [(batch_id, qty)] taking earliest-expiring batches first. Raises InsufficientStock."""
    return _take(sorted(b for b in batches if b[2] > 0), need)


def allocate_heap(batches: Sequence[Batch], need) -> list[tuple[int, Decimal]]:
    """Same result using our own MinHeap: build O(b), then k pops O(k log b)."""
    heap = MinHeap.from_iterable(b for b in batches if b[2] > 0)
    remaining = need
    out: list[tuple[int, Decimal]] = []
    while remaining > 0 and heap:
        _exp, batch_id, avail = heap.pop()
        take = avail if avail < remaining else remaining
        out.append((batch_id, take))
        remaining -= take
    if remaining > 0:
        raise InsufficientStock(need, need - remaining)
    return out


def allocate_linear(batches: Sequence[Batch], need) -> list[tuple[int, Decimal]]:
    """Baseline O(b*k): repeatedly scan for the earliest-expiring batch."""
    pool = [b for b in batches if b[2] > 0]
    remaining = need
    out: list[tuple[int, Decimal]] = []
    while remaining > 0 and pool:
        best = 0
        for i in range(1, len(pool)):
            if (pool[i][0], pool[i][1]) < (pool[best][0], pool[best][1]):
                best = i
        _exp, batch_id, avail = pool.pop(best)
        take = avail if avail < remaining else remaining
        out.append((batch_id, take))
        remaining -= take
    if remaining > 0:
        raise InsufficientStock(need, need - remaining)
    return out
