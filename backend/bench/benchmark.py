#!/usr/bin/env python
"""Benchmarks of the own data structures against naive baselines.

    python bench/benchmark.py            # full run: n = 1k/5k/10k, 5 seeds, median
    python bench/benchmark.py --quick    # tiny run for smoke testing

Outputs (bench/out/): results_raw.csv, results_median.csv, fefo_allocation.png, prefix_search.png, queue_ops.png
 1. FEFO allocation: MinHeap (build O(n) + k pops O(k log n)) vs linear min-scan per pick (O(n k)),
    for a SMALL request (k ~ 10 batches) and a LARGE request (k ~ n/20 batches).
 2. Menu search: Trie.prefix (O(L + K)) vs [x for x in names if x.startswith(p)] (O(N L)).
 3. Kitchen queue: LinkedQueue dequeue (O(1)) vs list.pop(0) (O(n)).
"""
from __future__ import annotations

import argparse
import csv
import random
import statistics
import sys
import time
from datetime import date, timedelta
from decimal import Decimal
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import matplotlib  # noqa: E402

matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402

from app.dsa.fefo import allocate_heap, allocate_linear  # noqa: E402
from app.dsa.queue import LinkedQueue  # noqa: E402
from app.dsa.trie import Trie  # noqa: E402

OUT = Path(__file__).resolve().parent / "out"
SEEDS = [1, 2, 3, 4, 5]
SIZES = [1000, 5000, 10000]
COLORS = {"own (heap / trie / linked list)": "#2f6f4f", "baseline (scan / startswith / list.pop(0))": "#b8582a"}


def timed(fn) -> float:
    t = time.perf_counter()
    fn()
    return time.perf_counter() - t


def make_batches(rng, n):
    base = date(2026, 1, 1)
    return [(base + timedelta(days=rng.randint(0, 60)), i, Decimal(rng.randint(5, 100))) for i in range(n)]


def make_names(rng, n):
    syll = ["la", "ka", "mo", "ri", "to", "ba", "ne", "su", "pi", "ca", "me", "do", "ta", "li", "ro", "ve"]
    return ["".join(rng.choice(syll) for _ in range(rng.randint(2, 5))).title() + f" {i}" for i in range(n)]


def run(sizes, seeds):
    rows = []   # benchmark, workload, n, seed, impl, seconds
    OWN, BASE = list(COLORS)
    for n in sizes:
        for seed in seeds:
            rng = random.Random(seed * 100003 + n)
            batches = make_batches(rng, n)
            avg = sum(b[2] for b in batches) / n
            for wl, k in (("small request (~10 batches)", 10), ("large request (~n/20 batches)", max(10, n // 20))):
                need = Decimal(int(avg * k))
                a = allocate_heap(batches, need)
                assert a == allocate_linear(batches, need)      # same answer, otherwise the timing means nothing
                rows.append(("fefo", wl, n, seed, OWN, timed(lambda: allocate_heap(batches, need))))
                rows.append(("fefo", wl, n, seed, BASE, timed(lambda: allocate_linear(batches, need))))
            # prefix search: 200 queries
            names = make_names(rng, n)
            prefixes = [rng.choice(names)[: rng.randint(1, 3)] for _ in range(200)]
            t = Trie()
            for i, nm in enumerate(names):
                t.insert(nm, i)
            lowered = [x.casefold() for x in names]
            ids_a = [t.prefix(p) for p in prefixes[:20]]
            ids_b = [sorted(i for i, x in enumerate(lowered) if x.startswith(p.casefold())) for p in prefixes[:20]]
            assert ids_a == ids_b
            rows.append(("prefix", "200 queries", n, seed, OWN, timed(lambda: [t.prefix(p) for p in prefixes])))
            rows.append(("prefix", "200 queries", n, seed, BASE,
                         timed(lambda: [[i for i, x in enumerate(lowered) if x.startswith(p.casefold())] for p in prefixes])))
            # queue: enqueue n then dequeue all
            def own_q():
                q = LinkedQueue()
                for i in range(n):
                    q.enqueue(i)
                while q:
                    q.dequeue()

            def list_q():
                q = []
                for i in range(n):
                    q.append(i)
                while q:
                    q.pop(0)
            rows.append(("queue", f"enqueue + dequeue n", n, seed, OWN, timed(own_q)))
            rows.append(("queue", f"enqueue + dequeue n", n, seed, BASE, timed(list_q)))
        print(f"  n={n} done", flush=True)
    return rows


def medians(rows):
    groups: dict[tuple, list[float]] = {}
    for b, wl, n, _s, impl, sec in rows:
        groups.setdefault((b, wl, n, impl), []).append(sec)
    return [(*k, statistics.median(v), min(v), max(v), len(v)) for k, v in sorted(groups.items())]


def plot(med, bench, title, fname, ylabel):
    wls = sorted({m[1] for m in med if m[0] == bench})
    fig, axes = plt.subplots(1, len(wls), figsize=(5.2 * len(wls), 3.9), squeeze=False)
    for ax, wl in zip(axes[0], wls):
        for impl, color in COLORS.items():
            pts = sorted((m[2], m[4] * 1000) for m in med if m[0] == bench and m[1] == wl and m[3] == impl)
            ax.plot([p[0] for p in pts], [p[1] for p in pts], marker="o", color=color, label=impl, linewidth=2)
        ax.set_title(wl, fontsize=10)
        ax.set_xlabel("n"); ax.set_ylabel(ylabel)
        ax.set_yscale("log"); ax.grid(True, alpha=.3, which="both")
        ax.set_xticks(sorted({m[2] for m in med}))
    axes[0][0].legend(fontsize=8)
    fig.suptitle(title, fontsize=11)
    fig.tight_layout()
    fig.savefig(OUT / fname, dpi=140)
    plt.close(fig)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--quick", action="store_true")
    a = ap.parse_args()
    sizes, seeds = ([300, 600], [1, 2]) if a.quick else (SIZES, SEEDS)
    OUT.mkdir(parents=True, exist_ok=True)
    print("running benchmark ...")
    rows = run(sizes, seeds)
    with open(OUT / "results_raw.csv", "w", newline="") as f:
        w = csv.writer(f); w.writerow(["benchmark", "workload", "n", "seed", "impl", "seconds"]); w.writerows(rows)
    med = medians(rows)
    with open(OUT / "results_median.csv", "w", newline="") as f:
        w = csv.writer(f); w.writerow(["benchmark", "workload", "n", "impl", "median_s", "min_s", "max_s", "runs"]); w.writerows(med)
    plot(med, "fefo", "FEFO batch allocation: heap vs linear scan (median of %d seeds)" % len(seeds), "fefo_allocation.png", "ms (log)")
    plot(med, "prefix", "Menu prefix search: Trie vs startswith scan (median of %d seeds)" % len(seeds), "prefix_search.png", "ms (log)")
    plot(med, "queue", "Kitchen queue: LinkedQueue vs list.pop(0) (median of %d seeds)" % len(seeds), "queue_ops.png", "ms (log)")
    print(f"\n{'benchmark':8} {'workload':32} {'n':>6}  {'own ms':>10} {'baseline ms':>12} {'speed-up':>9}")
    by = {(m[0], m[1], m[2], m[3]): m[4] for m in med}
    OWN, BASE = list(COLORS)
    for (b, wl, n, impl), v in sorted(by.items()):
        if impl == OWN:
            base = by[(b, wl, n, BASE)]
            print(f"{b:8} {wl:32} {n:>6}  {v*1000:>10.3f} {base*1000:>12.3f} {base/v:>8.1f}x")
    print(f"\nwritten to {OUT}")


if __name__ == "__main__":
    main()
