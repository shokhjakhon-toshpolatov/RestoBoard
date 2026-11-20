"""Binary min-heap implemented from scratch (no heapq).

Stored in a Python list: children of index i are 2i+1 and 2i+2.

Complexity (n = number of elements):
    push        O(log n)
    pop         O(log n)
    peek / len  O(1)
    heapify     O(n)   (bottom-up build, MinHeap.from_iterable)
"""
from __future__ import annotations

from typing import Any, Iterable, Iterator


class MinHeap:
    """Min-heap of comparable items. FEFO uses tuples ``(expires_on, batch_id, ...)``."""

    __slots__ = ("_a",)

    def __init__(self) -> None:
        self._a: list[Any] = []

    @classmethod
    def from_iterable(cls, items: Iterable[Any]) -> "MinHeap":
        """Build a heap in O(n) using bottom-up sift-down (Floyd)."""
        h = cls()
        h._a = list(items)
        for i in range(len(h._a) // 2 - 1, -1, -1):
            h._sift_down(i)
        return h

    def __len__(self) -> int:
        return len(self._a)

    def __bool__(self) -> bool:
        return bool(self._a)

    def __iter__(self) -> Iterator[Any]:
        """Iterates in internal (heap) order, NOT sorted order."""
        return iter(self._a)

    def peek(self) -> Any:
        """Smallest item without removing it. O(1). Raises IndexError when empty."""
        if not self._a:
            raise IndexError("peek from empty heap")
        return self._a[0]

    def push(self, item: Any) -> None:
        """Insert an item. O(log n)."""
        self._a.append(item)
        self._sift_up(len(self._a) - 1)

    def pop(self) -> Any:
        """Remove and return the smallest item. O(log n). Raises IndexError when empty."""
        a = self._a
        if not a:
            raise IndexError("pop from empty heap")
        top = a[0]
        last = a.pop()
        if a:
            a[0] = last
            self._sift_down(0)
        return top

    def _sift_up(self, i: int) -> None:
        a = self._a
        item = a[i]
        while i > 0:
            parent = (i - 1) // 2
            if item < a[parent]:
                a[i] = a[parent]
                i = parent
            else:
                break
        a[i] = item

    def _sift_down(self, i: int) -> None:
        a = self._a
        n = len(a)
        item = a[i]
        while True:
            child = 2 * i + 1
            if child >= n:
                break
            if child + 1 < n and a[child + 1] < a[child]:
                child += 1
            if a[child] < item:
                a[i] = a[child]
                i = child
            else:
                break
        a[i] = item
