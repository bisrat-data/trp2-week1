"""Held-out figures per configuration, from runs/summary.csv.
   python3 scripts/heldout_table.py
Keeps, for each (config, task), the latest trial that reached the agent (a trial that failed in setup, with 0 LLM
calls, never replaces one that ran; all trials stay in summary.csv). Definitions:
  passed            tasks with reward 1
  cost (list)       uncached input + cached input + output, USD at list prices (scripts/prices.json)
  cost per pass     total cost / tasks passed  (n/a when 0 passed)
  cache hit         mean of per-trial cache hit rates (cached input / all input), trials with calls only
  median latency    median of per-trial median LLM-call latencies (ms)
  wall-clock        mean agent execution time per task (s), from Harbor result.json
  switches          total model changes between consecutive answered calls
"""
import csv, os, statistics as st

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
held = [l.strip()[2:].split()[0] for l in open(os.path.join(ROOT, "HELDOUT.md")) if l.startswith("- ")]
rows = [r for r in csv.DictReader(open(os.path.join(ROOT, "runs", "summary.csv")))
        if r["config"] in ("A", "B", "D") and r["task"].split("/")[-1] in held]
latest = {}
# A trial with 0 LLM calls (failed in setup, before the agent ran) only replaces an earlier trial if that one
# also had 0 calls; otherwise the latest trial that reached the agent is kept.
for r in sorted(rows, key=lambda r: r["started_at"] or ""):
    k = (r["config"], r["task"].split("/")[-1])
    if int(r["calls"] or 0) > 0 or k not in latest or int(latest[k]["calls"] or 0) == 0:
        latest[k] = r
f = lambda x: float(x) if x not in ("", None) else None
print("| Config | Tasks | Passed | Uncached in $ | Cached in $ | Output $ | Total $ (list) | Cost per pass $ | Opus 5.5 repriced $ (EST.) | Cache hit (mean) | Median call ms | Wall-clock s/task (mean) | Switches |")
print("|---|---|---|---|---|---|---|---|---|---|---|---|---|")
for c in ("A", "B", "D"):
    rs = [r for (cc, _), r in latest.items() if cc == c]
    if not rs:
        continue
    n = len(rs); p = sum(int(r["passed"]) for r in rs)
    un = sum(f(r["uncached_in_usd"]) or 0 for r in rs); ca = sum(f(r["cached_in_usd"]) or 0 for r in rs); ou = sum(f(r["output_usd"]) or 0 for r in rs)
    tot = un + ca + ou; ref = sum(f(r["ref_cost_usd"]) or 0 for r in rs)
    hits = [f(r["cache_hit_rate"]) for r in rs if f(r["cache_hit_rate"]) is not None and int(r["calls"] or 0) > 0]
    lat = [f(r["median_call_ms"]) for r in rs if f(r["median_call_ms"]) is not None]
    wall = [f(r["agent_seconds"]) for r in rs if f(r["agent_seconds"]) is not None]
    sw = sum(int(r["switches"] or 0) for r in rs)
    print(f"| {c} | {n} | {p} | {un:.4f} | {ca:.4f} | {ou:.4f} | {tot:.4f} | {(tot / p) if p else float('nan'):.4f} | {ref:.4f} | "
          f"{(st.mean(hits) if hits else float('nan')):.3f} | {(st.median(lat) if lat else float('nan')):.0f} | {(st.mean(wall) if wall else float('nan')):.0f} | {sw} |")
print()
for (c, t), r in sorted(latest.items()):
    print(f"{c} {t[:34]:34} pass {r['passed']} calls {r['calls']:>3} sw {r['switches']} wall {f(r['agent_seconds']) or 0:.0f}s {r['error'] or ''}")
