#!/usr/bin/env python
"""Two data structures for "always give me the batch that expires first", compared fairly.

    python bench/heap_vs_sorted_list.py        # -> bench/out/heap_vs_sorted_list.csv

Both structures stay alive for a whole simulated day and do the same two jobs:
    delivery arrives -> insert a batch       (heap: push O(log b);   sorted list: insert in place O(b))
    order comes in   -> take the earliest    (heap: pop  O(log b);   sorted list: take the first O(b))

b = batches of one ingredient at the start of the day (our seeded cafe: about 4, at most 11).
A day = 1,000 events, half deliveries and half orders. Total time of the day, median of 5 seeds.
Both return exactly the same batches (checked before timing).
"""
from __future__ import annotations

import bisect
import csv
import random
import statistics
import sys
import time
from datetime import date, timedelta
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from app.dsa.heap import MinHeap  # noqa: E402

SIZES = [4, 11, 50, 1000, 10000, 100000]
SEEDS = [1, 2, 3, 4, 5]
EVENTS = 1000
OUT = Path(__file__).resolve().parent / "out" / "heap_vs_sorted_list.csv"


def make_day(rng: random.Random, b: int):
    batch = lambda i: (date(2026, 1, 1) + timedelta(days=rng.randint(0, 60)), i)   # (expires_on, batch_id)
    start = [batch(i) for i in range(b)]
    events, next_id = [], b
    for _ in range(EVENTS):
        if rng.random() < 0.5:
            events.append(batch(next_id)); next_id += 1        # delivery
        else:
            events.append(None)                                # order
    return start, events


def with_heap(start, events):
    h = MinHeap.from_iterable(start)
    taken = []
    for e in events:
        if e is not None:
            h.push(e)
        elif h:
            taken.append(h.pop())
    return taken


def with_sorted_list(start, events):
    s = sorted(start)
    taken = []
    for e in events:
        if e is not None:
            bisect.insort(s, e)
        elif s:
            taken.append(s.pop(0))
    return taken


def ms(fn, start, events) -> float:
    t = time.perf_counter()
    fn(start, events)
    return (time.perf_counter() - t) * 1000


def main() -> None:
    rows = []
    print(f"{'batches':>8} | {'min-heap':>9} {'sorted list':>12} | winner   (ms for a day of {EVENTS:,} events)")
    for b in SIZES:
        heap_t, list_t = [], []
        for seed in SEEDS:
            start, events = make_day(random.Random(seed * 7919 + b), b)
            assert with_heap(start, events) == with_sorted_list(start, events)
            heap_t.append(statistics.median(ms(with_heap, start, events) for _ in range(5)))
            list_t.append(statistics.median(ms(with_sorted_list, start, events) for _ in range(5)))
        h, s = statistics.median(heap_t), statistics.median(list_t)
        winner = f"sorted list {h / s:.1f}x" if s < h else f"heap {s / h:.1f}x"
        rows.append({"batches": b, "heap_ms": round(h, 3), "sorted_list_ms": round(s, 3), "winner": winner})
        print(f"{b:>8} | {h:>9.2f} {s:>12.2f} | {winner}")
    OUT.parent.mkdir(exist_ok=True)
    with OUT.open("w", newline="") as f:
        w = csv.DictWriter(f, fieldnames=list(rows[0]))
        w.writeheader()
        w.writerows(rows)
    print("written to", OUT)


if __name__ == "__main__":
    main()
