#!/usr/bin/env python3
"""Collect Harbor run outputs into runs/summary.csv and traces/<config>/*.jsonl.

For every trial under runs/<config>/<job>/<trial>/result.json this writes one CSV row, and
copies the router's decision records (logs/agent/copper/decisions-*.jsonl) into traces/,
adding the task outcome to every decision record so a policy change can be replayed.
"""
import csv
import glob
import json
import os
from datetime import datetime

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PRICES = json.load(open(os.path.join(ROOT, "scripts", "prices.json")))


def ts(x):
    return datetime.fromisoformat(x.replace("Z", "+00:00")) if x else None


def secs(t):
    if not t or not t.get("started_at") or not t.get("finished_at"):
        return None
    return (ts(t["finished_at"]) - ts(t["started_at"])).total_seconds()


def price(key):
    return PRICES.get(key) or {"input": 0, "output": 0, "cacheRead": 0, "cacheWrite": 0}


def main():
    rows = []
    for res_path in sorted(glob.glob(os.path.join(ROOT, "runs", "*", "*", "*", "result.json"))):
        trial_dir = os.path.dirname(res_path)
        job_dir = os.path.dirname(trial_dir)
        config = os.path.basename(os.path.dirname(job_dir))
        r = json.load(open(res_path))
        rewards = (r.get("verifier_result") or {}).get("rewards") or {}
        reward = rewards.get("reward", next(iter(rewards.values()), 0) if rewards else 0)
        ar = r.get("agent_result") or {}
        row = {
            "config": config,
            "job": os.path.basename(job_dir),
            "task": r.get("task_name"),
            "trial": r.get("trial_name"),
            "started_at": r.get("started_at"),
            "passed": 1 if (reward or 0) >= 1 else 0,
            "error": (r.get("exception_info") or {}).get("exception_type", ""),
            "harbor_cost_usd": ar.get("cost_usd"),
            "harbor_input_tokens_incl_cache": ar.get("n_input_tokens"),
            "harbor_cache_tokens": ar.get("n_cache_tokens"),
            "harbor_output_tokens": ar.get("n_output_tokens"),
            "agent_seconds": secs(r.get("agent_execution")),
            "calls": 0, "switches": 0, "uncached_in_usd": 0.0, "cached_in_usd": 0.0, "output_usd": 0.0,
            "router_cost_usd": 0.0, "ref_cost_usd": 0.0, "cache_hit_rate": None,
            "median_call_ms": None, "p90_call_ms": None, "decide_ms_total": 0, "plugin_loaded": 0,
        }
        # Router traces for this trial.
        trace_files = glob.glob(os.path.join(trial_dir, "agent", "copper", "decisions-*.jsonl"))
        lat, tin, tread = [], 0, 0
        out_lines = []
        prev_model = None
        ref = price("reference/anthropic/claude-opus-5-5")
        for tf in trace_files:
            for line in open(tf):
                rec = json.loads(line)
                if rec["type"] == "plugin_loaded":
                    row["plugin_loaded"] = 1
                if rec["type"] == "decision":
                    row["decide_ms_total"] += rec.get("decide_ms", 0)
                if rec["type"] == "usage":
                    p = price(f'{rec["provider"]}/{rec["model"]}')
                    row["calls"] += 1
                    key = f'{rec["provider"]}/{rec["model"]}'
                    if prev_model and key != prev_model:
                        row["switches"] += 1
                    prev_model = key
                    unc = rec["input"] + rec["cacheWrite"]
                    row["uncached_in_usd"] += unc * p["input"] / 1e6
                    row["cached_in_usd"] += rec["cacheRead"] * p["cacheRead"] / 1e6
                    row["output_usd"] += rec["output"] * p["output"] / 1e6
                    row["router_cost_usd"] += rec.get("list_price_usd", rec.get("reported_usd")) or 0
                    row["ref_cost_usd"] += (unc * ref["input"] + rec["cacheRead"] * ref["cacheRead"] + rec["output"] * ref["output"]) / 1e6
                    tin += rec["input"] + rec["cacheRead"] + rec["cacheWrite"]
                    tread += rec["cacheRead"]
                    if rec.get("latency_ms"):
                        lat.append(rec["latency_ms"])
                rec["task_outcome"] = {"task": row["task"], "trial": row["trial"], "passed": row["passed"], "config": config}
                out_lines.append(json.dumps(rec))
        if lat:
            lat.sort()
            row["median_call_ms"] = lat[len(lat) // 2]
            row["p90_call_ms"] = lat[min(len(lat) - 1, int(0.9 * len(lat)))]
        row["cache_hit_rate"] = round(tread / tin, 4) if tin else None
        if out_lines:
            dest = os.path.join(ROOT, "traces", config)
            os.makedirs(dest, exist_ok=True)
            with open(os.path.join(dest, f'{str(row["task"]).replace("/", "_")}__{row["trial"]}.jsonl'), "w") as f:
                f.write("\n".join(out_lines) + "\n")
        rows.append(row)
    if not rows:
        print("no results found under runs/")
        return
    with open(os.path.join(ROOT, "runs", "summary.csv"), "w", newline="") as f:
        w = csv.DictWriter(f, fieldnames=list(rows[0].keys()))
        w.writeheader()
        w.writerows(rows)
    print(f"wrote runs/summary.csv with {len(rows)} trials")


if __name__ == "__main__":
    main()
