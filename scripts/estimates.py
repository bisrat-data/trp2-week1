"""Compare the router's pre-call cost estimate with the list-price cost of the same call, from traces.
   python3 scripts/estimates.py [traces/D]
Only calls that got an answer (usage with tokens) are compared."""
import glob, json, os, sys

d = sys.argv[1] if len(sys.argv) > 1 else "traces/D"
rows = []
for f in sorted(glob.glob(os.path.join(d, "*.jsonl"))):
    recs = [json.loads(l) for l in open(f)]
    dec = {r["decision_id"]: r for r in recs if r.get("type") == "decision" and "decision_id" in r}
    for u in recs:
        if u.get("type") != "usage" or u.get("estimated_usd") is None:
            continue
        actual = u.get("list_price_usd", u.get("reported_usd")) or 0
        if (u.get("input", 0) + u.get("output", 0)) == 0:
            continue
        r = dec.get(u.get("decision_id"), {})
        rows.append((os.path.basename(f)[:40], r.get("call_index"), bool(r.get("switched")), u["estimated_usd"], actual))
sw = [x for x in rows if x[2]]
print(f"answered calls with an estimate: {len(rows)}; of them after a switch: {len(sw)}")
for name, i, s, est, act in sw:
    print(f"SWITCH {name} call {i}: estimated ${est:.5f}  actual (list) ${act:.5f}  ratio {act/est if est else float('nan'):.2f}")
if rows:
    ratios = sorted(a / e for _, _, _, e, a in rows if e)
    print(f"all calls: median actual/estimate = {ratios[len(ratios)//2]:.2f} (min {ratios[0]:.2f}, max {ratios[-1]:.2f})")
