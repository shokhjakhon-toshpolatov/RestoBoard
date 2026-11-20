"""FIFO queue as a singly linked list (no collections.deque).

Complexity (n = length):
    enqueue  O(1)   (tail pointer)
    dequeue  O(1)   (head only - the FIFO priority order)
    peek     O(1)
    len      O(1)   (maintained counter)
    iter     O(n)
    remove   O(n)   (unlink ANY node: used when the kitchen starts a non-head order or an accepted order is cancelled;
                     singly linked, so we walk with a trailing `prev` pointer)
    index    O(n)   (0-based position = how many entries are ahead)
    in       O(n)
"""
from __future__ import annotations

from typing import Any, Iterator


class _Node:
    __slots__ = ("value", "next")

    def __init__(self, value: Any) -> None:
        self.value = value
        self.next: _Node | None = None


class LinkedQueue:
    def __init__(self) -> None:
        self._head: _Node | None = None
        self._tail: _Node | None = None
        self._size = 0

    def __len__(self) -> int:
        return self._size

    def __bool__(self) -> bool:
        return self._size > 0

    def __iter__(self) -> Iterator[Any]:
        node = self._head
        while node is not None:
            yield node.value
            node = node.next

    def __contains__(self, value: Any) -> bool:
        return any(v == value for v in self)

    def enqueue(self, value: Any) -> None:
        """Append at the tail. O(1)."""
        node = _Node(value)
        if self._tail is None:
            self._head = self._tail = node
        else:
            self._tail.next = node
            self._tail = node
        self._size += 1

    def dequeue(self) -> Any:
        """Remove and return the head. O(1). Raises IndexError when empty."""
        if self._head is None:
            raise IndexError("dequeue from empty queue")
        node = self._head
        self._head = node.next
        if self._head is None:
            self._tail = None
        self._size -= 1
        return node.value

    def peek(self) -> Any:
        """Head value without removing. O(1). Raises IndexError when empty."""
        if self._head is None:
            raise IndexError("peek from empty queue")
        return self._head.value

    def index(self, value: Any) -> int:
        """0-based position of the first occurrence (= number of entries ahead of it). O(n). -1 if absent."""
        for n, v in enumerate(self):
            if v == value:
                return n
        return -1

    def remove(self, value: Any) -> bool:
        """Unlink the first occurrence of value from anywhere in the queue. O(n) (head removal is O(1)).
        Returns False if absent."""
        prev: _Node | None = None
        node = self._head
        while node is not None:
            if node.value == value:
                if prev is None:
                    self._head = node.next
                else:
                    prev.next = node.next
                if node is self._tail:
                    self._tail = prev
                self._size -= 1
                return True
            prev, node = node, node.next
        return False

    def clear(self) -> None:
        self._head = self._tail = None
        self._size = 0
