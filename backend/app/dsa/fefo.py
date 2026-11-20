"""First-Expired-First-Out batch allocation.

``allocate_fefo`` uses the own MinHeap keyed (expires_on, batch_id):
    build heap O(n) + k pops O(k log n), where k = number of batches actually consumed.
``allocate_linear`` is the baseline: scan all remaining batches for the minimum
each time, O(n * k).  Both must return identical allocations (tested).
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


def allocate_fefo(batches: Sequence[Batch], need) -> list[tuple[int, Decimal]]:
    """Return [(batch_id, qty)] taking earliest-expiring batches first. Raises InsufficientStock."""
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
    """Baseline O(n*k): repeatedly scan for the earliest-expiring batch."""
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
