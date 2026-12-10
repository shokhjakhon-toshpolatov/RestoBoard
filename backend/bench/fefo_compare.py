#!/usr/bin/env python
"""FEFO allocation: three ways compared at real cafe sizes and at growing sizes.

    python bench/fefo_compare.py        # -> bench/out/fefo_compare.csv

b = usable batches of ONE ingredient. In our seeded cafe the average is 4 and the largest is 11.
One order takes about b/20 batches (at least 1). Median of 5 seeds, each the median of 5 timing repeats.
All three return the same allocation (checked before timing).
"""
from __future__ import annotations

import csv
import random
import statistics
import sys
import timeit
from datetime import date, timedelta
from decimal import Decimal
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from app.dsa.fefo import allocate_fefo, allocate_heap, allocate_linear  # noqa: E402

SIZES = [4, 11, 50, 1000, 10000]
SEEDS = [1, 2, 3, 4, 5]
METHODS = [("scan", allocate_linear), ("heap", allocate_heap), ("sort", allocate_fefo)]
OUT = Path(__file__).resolve().parent / "out" / "fefo_compare.csv"


def micros(fn, batches, need) -> float:
    n = max(5, 20000 // len(batches))
    return statistics.median(timeit.repeat(lambda: fn(batches, need), number=n, repeat=5)) / n * 1e6


def main() -> None:
    rows = []
    print(f"{'b':>6} {'k':>4} | " + " ".join(f"{m:>11}" for m, _ in METHODS) + "   (microseconds per order)")
    for b in SIZES:
        k = max(1, b // 20)
        per = {m: [] for m, _ in METHODS}
        for seed in SEEDS:
            rng = random.Random(seed * 1009 + b)
            batches = [(date(2026, 1, 1) + timedelta(days=rng.randint(0, 60)), i, Decimal(rng.randint(5, 100))) for i in range(b)]
            need = Decimal(int(sum(x[2] for x in batches) / b * k)) or Decimal(1)
            ref = allocate_linear(batches, need)
            for m, fn in METHODS:
                assert fn(batches, need) == ref
                per[m].append(micros(fn, batches, need))
        med = {m: statistics.median(v) for m, v in per.items()}
        rows.append({"batches": b, "k": k, **{m: round(v, 2) for m, v in med.items()}})
        print(f"{b:>6} {k:>4} | " + " ".join(f"{med[m]:>11.1f}" for m, _ in METHODS))
    OUT.parent.mkdir(exist_ok=True)
    with OUT.open("w", newline="") as f:
        w = csv.DictWriter(f, fieldnames=list(rows[0]))
        w.writeheader()
        w.writerows(rows)
    print("written to", OUT)


if __name__ == "__main__":
    main()
