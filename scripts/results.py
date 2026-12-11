#!/usr/bin/env python3
"""Build the RESULTS tables from runs/summary.csv.

  python3 scripts/results.py [--set tuning|heldout] > results_table.md

Per configuration: pass rate, cost per passed task (uncached input / cached input / output),
cache hit rate, latency per call (median, p90), wall-clock per task, decide time, switches.
Paired differences against A per task with a 95% confidence interval, and the smallest
pass-rate drop this design could detect (80% power, two-sided 5% level).
"""
import argparse
import csv
import math
import os
import statistics as st
from collections import defaultdict

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def load_tasks(name):
    path = os.path.join(ROOT, f"{name.upper()}.md")
    if not os.path.exists(path):
        return None
    out = set()
    for line in open(path):
        line = line.strip()
        if line.startswith("- "):
            out.add(line[2:].split()[0].strip("`").split("/")[-1])
    return out


def f(x, nd=4):
    return "n/a" if x is None else (f"{x:.{nd}f}" if isinstance(x, float) else str(x))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--set", default="tuning")
    args = ap.parse_args()
    keep = load_tasks(args.set)
    rows = list(csv.DictReader(open(os.path.join(ROOT, "runs", "summary.csv"))))
    if keep is not None:
        rows = [r for r in rows if str(r["task"]).split("/")[-1] in keep]
    by = defaultdict(list)
    for r in rows:
        by[r["config"]].append(r)

    print(f"### {args.set} set: per configuration\n")
    print("| Config | Trials | Tasks | Pass rate | Cost/passed task USD (uncached in / cached in / output) | Repriced at Claude Opus 5.5 (ESTIMATE) per passed task | Cache hit | Call latency median / p90 ms | Task wall-clock median s | Router decide ms per task | Switches per task |")
    print("|---|---|---|---|---|---|---|---|---|---|---|")
    for c in sorted(by):
        rs = by[c]
        n = len(rs)
        passed = sum(int(r["passed"]) for r in rs)
        tot = lambda k: sum(float(r[k] or 0) for r in rs)
        per = lambda v: v / passed if passed else None
        hits = [float(r["cache_hit_rate"]) for r in rs if r["cache_hit_rate"] not in ("", None)]
        med = [float(r["median_call_ms"]) for r in rs if r["median_call_ms"]]
        p90 = [float(r["p90_call_ms"]) for r in rs if r["p90_call_ms"]]
        wall = [float(r["agent_seconds"]) for r in rs if r["agent_seconds"]]
        cost_split = f"{f(per(tot('uncached_in_usd')))} / {f(per(tot('cached_in_usd')))} / {f(per(tot('output_usd')))}"
        if c == "F":  # no router traces in the other harness: Harbor's own cost only
            cost_split = f"total {f(per(tot('harbor_cost_usd')))} (split not available)"
        print(f"| {c} | {n} | {len({r['task'] for r in rs})} | {passed}/{n} = {passed / n:.2f} | {cost_split} | {f(per(tot('ref_cost_usd')))} | {f(st.mean(hits) if hits else None, 3)} | {f(st.median(med) if med else None, 0)} / {f(st.median(p90) if p90 else None, 0)} | {f(st.median(wall) if wall else None, 0)} | {f(tot('decide_ms_total') / n, 1)} | {f(tot('switches') / n, 2)} |")

    # Paired differences against A, per task (mean pass over attempts).
    if "A" in by:
        a = defaultdict(list)
        for r in by["A"]:
            a[r["task"]].append(int(r["passed"]))
        print("\n### Paired difference in pass rate against A (per task)\n")
        print("| Config | Paired tasks | Mean difference | 95% CI | Smallest detectable drop (80% power) |")
        print("|---|---|---|---|---|")
        for c in sorted(by):
            if c == "A":
                continue
            b = defaultdict(list)
            for r in by[c]:
                b[r["task"]].append(int(r["passed"]))
            common = sorted(set(a) & set(b))
            if len(common) < 2:
                print(f"| {c} | {len(common)} | n/a | n/a | n/a |")
                continue
            d = [st.mean(b[t]) - st.mean(a[t]) for t in common]
            m = st.mean(d)
            sd = st.stdev(d) if len(d) > 1 else 0.0
            n = len(d)
            tcrit = {2: 12.71, 3: 4.30, 4: 3.18, 5: 2.78, 6: 2.57, 7: 2.45, 8: 2.36, 9: 2.31, 10: 2.26}.get(n, 2.09 if n <= 20 else 1.96)
            half = tcrit * sd / math.sqrt(n)
            # If every paired difference is 0, the SD is 0: use the binomial worst case instead (SD of a paired difference <= 1).
            sd_mde = sd if sd > 0 else 0.5
            mde = (tcrit + 0.84) * sd_mde / math.sqrt(n)
            shown = f"{mde * 100:.0f} points" if mde < 1 else "over 100 points: no drop is detectable"
            print(f"| {c} | {n} | {m:+.3f} | [{max(-1, m - half):+.3f}, {min(1, m + half):+.3f}] | {shown} |")
        print("\nCI: paired t-interval over tasks. Detectable drop: (t + 0.84) x SD of paired differences / sqrt(n); with SD = 0 we use 0.5 as a conservative SD.")


if __name__ == "__main__":
    main()
