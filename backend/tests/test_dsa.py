import random
from datetime import date, timedelta
from decimal import Decimal

import pytest

from app.dsa.fefo import InsufficientStock, allocate_fefo, allocate_heap, allocate_linear
from app.dsa.heap import MinHeap
from app.dsa.queue import LinkedQueue
from app.dsa.trie import Trie


# ------------------------------------------------------------------ heap
@pytest.mark.parametrize("seed", range(5))
def test_heap_pop_order_matches_sorted(seed):
    rng = random.Random(seed)
    data = [rng.randint(-50, 50) for _ in range(500)]
    h = MinHeap()
    for x in data:
        h.push(x)
    assert len(h) == 500
    assert [h.pop() for _ in range(len(data))] == sorted(data)


def test_heap_heapify_matches_sorted():
    rng = random.Random(1)
    data = [(rng.randint(0, 30), i) for i in range(300)]
    h = MinHeap.from_iterable(data)
    assert [h.pop() for _ in range(300)] == sorted(data)


def test_heap_peek_and_empty():
    h = MinHeap()
    assert not h and len(h) == 0
    with pytest.raises(IndexError):
        h.pop()
    with pytest.raises(IndexError):
        h.peek()
    h.push(5); h.push(3); h.push(3)
    assert h.peek() == 3 and len(h) == 3
    assert [h.pop(), h.pop(), h.pop()] == [3, 3, 5]


def test_heap_single_element_and_interleaved():
    h = MinHeap(); h.push(1)
    assert h.pop() == 1 and len(h) == 0
    ref, h = [], MinHeap()
    rng = random.Random(9)
    for _ in range(1000):
        if ref and rng.random() < 0.4:
            ref.sort(); assert h.pop() == ref.pop(0)
        else:
            x = rng.randint(0, 100); ref.append(x); h.push(x)


# ------------------------------------------------------------------ queue
def test_queue_fifo_order():
    q = LinkedQueue()
    for i in range(10):
        q.enqueue(i)
    assert len(q) == 10 and q.peek() == 0
    assert list(q) == list(range(10))
    assert [q.dequeue() for _ in range(10)] == list(range(10))
    assert len(q) == 0 and not q


def test_queue_empty_errors_and_reuse():
    q = LinkedQueue()
    with pytest.raises(IndexError):
        q.dequeue()
    with pytest.raises(IndexError):
        q.peek()
    q.enqueue("a"); assert q.dequeue() == "a"
    q.enqueue("b")                      # tail pointer must have been reset
    assert list(q) == ["b"] and q.peek() == "b"


def test_queue_remove_head_middle_tail():
    q = LinkedQueue()
    for i in range(5):
        q.enqueue(i)
    assert q.remove(0) and q.remove(2) and q.remove(4)
    assert not q.remove(99)
    assert list(q) == [1, 3] and len(q) == 2
    q.enqueue(7)
    assert list(q) == [1, 3, 7]
    assert 3 in q and 2 not in q


# ------------------------------------------------------------------ trie
WORDS = ["Latte", "Iced Latte", "Lamb Shurpa", "Lagman", "Espresso", "Americano", "Apple Pie", "apple juice",
         "Cappuccino", "Caesar", "Cheesecake", "Tea", "Tiramisu", "Äpfel", "Plov", "Pizza"]


def test_trie_prefix_matches_startswith():
    t = Trie()
    for i, w in enumerate(WORDS):
        t.insert(w, i)
    for p in ["", "l", "la", "lat", "Ap", "APPLE", "c", "ca", "t", "ti", "x", "plov", "pizza ", "ä", "Latte", "Latte "]:
        expect = sorted(i for i, w in enumerate(WORDS) if w.casefold().startswith(p.casefold()))
        assert t.prefix(p) == expect, p


def test_trie_random_vs_startswith():
    rng = random.Random(3)
    words = ["".join(rng.choice("abc ") for _ in range(rng.randint(1, 6))) for _ in range(300)]
    t = Trie()
    for i, w in enumerate(words):
        t.insert(w, i)
    for _ in range(200):
        p = "".join(rng.choice("abc ") for _ in range(rng.randint(0, 4)))
        assert t.prefix(p) == sorted(i for i, w in enumerate(words) if w.startswith(p))


def test_trie_remove_and_duplicates():
    t = Trie()
    t.insert("Tea", 1); t.insert("Tea", 2); t.insert("Tea", 2); t.insert("Team", 3)
    assert t.prefix("te") == [1, 2, 3] and len(t) == 3
    assert t.remove("tea", 1) and not t.remove("tea", 1) and not t.remove("zzz", 1)
    assert t.prefix("tea") == [2, 3]
    assert t.remove("Tea", 2) and t.remove("Team", 3)
    assert t.prefix("") == [] and len(t) == 0
    assert t.prefix("t") == []


def test_trie_empty():
    assert Trie().prefix("a") == [] and Trie().prefix("") == []


# ------------------------------------------------------------------ FEFO allocation
def _batches(rng, n):
    d = date(2026, 1, 1)
    return [(d + timedelta(days=rng.randint(0, 20)), i, Decimal(rng.randint(0, 50))) for i in range(n)]


@pytest.mark.parametrize("seed", range(5))
def test_fefo_sort_heap_and_linear_agree_and_are_earliest_first(seed):
    rng = random.Random(seed)
    bs = _batches(rng, 200)
    need = Decimal(sum(b[2] for b in bs)) // 3
    a = allocate_fefo(bs, need)
    assert a == allocate_heap(bs, need) == allocate_linear(bs, need)
    assert sum(q for _, q in a) == need
    # reference implementation with sorted()
    ref, rem = [], need
    for exp, bid, av in sorted(x for x in bs if x[2] > 0):
        if rem <= 0:
            break
        t = min(av, rem); ref.append((bid, t)); rem -= t
    assert a == ref


def test_fefo_insufficient_and_zero():
    bs = [(date(2026, 1, 1), 1, Decimal(5))]
    with pytest.raises(InsufficientStock) as e:
        allocate_fefo(bs, Decimal(6))
    assert e.value.have == 5
    for f in (allocate_heap, allocate_linear):
        with pytest.raises(InsufficientStock) as e:
            f(bs, Decimal(6))
        assert e.value.have == 5
    assert allocate_fefo(bs, Decimal(0)) == []
    assert allocate_heap(bs, Decimal(0)) == []
    assert allocate_fefo([], Decimal(0)) == []
    with pytest.raises(InsufficientStock):
        allocate_fefo([], Decimal(1))


def test_fefo_tie_on_expiry_uses_batch_id():
    d = date(2026, 1, 1)
    bs = [(d, 9, Decimal(5)), (d, 2, Decimal(5))]
    for f in (allocate_fefo, allocate_heap, allocate_linear):
        assert f(bs, Decimal(7)) == [(2, Decimal(5)), (9, Decimal(2))]


@pytest.mark.parametrize("n", [1, 4, 11])
def test_fefo_small_real_sizes_agree(n):
    """A cafe ingredient usually has 4 batches (11 at most in our data)."""
    rng = random.Random(n)
    bs = _batches(rng, n)
    total = sum(b[2] for b in bs)
    for need in {Decimal(0), Decimal(1), total}:
        if need > total:
            continue
        assert allocate_fefo(bs, need) == allocate_heap(bs, need) == allocate_linear(bs, need)
