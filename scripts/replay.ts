// Replay a policy change over recorded decision traces.
//   node --experimental-strip-types scripts/replay.ts <new-policy.json> [traces/D]
// For each recorded decision it re-runs the policy with the SAME engine inputs and output,
// and reports how many decisions change tier, and how the token cost of those calls would
// change if the same tokens were billed at the new tier's prices (an estimate: the agent's
// later behaviour on a different model is not known).
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { decide, loadPolicy } from "../router/src/policy.ts";
import { estimateSwitch } from "../router/src/pricing.ts";
import type { RouterState, Tier } from "../router/src/types.ts";

const newPolicy = loadPolicy(process.argv[2]);
const dir = process.argv[3] ?? "traces/D";
const prices = JSON.parse(readFileSync("scripts/prices.json", "utf8"));
const priceOf = (t: Tier) => {
	const m = newPolicy.models[String(t)];
	return prices[`${m.provider}/${m.id}`] ?? { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
};

let decisions = 0,
	changed = 0,
	up = 0,
	down = 0,
	oldCost = 0,
	newCost = 0;
const byRule: Record<string, number> = {};
for (const file of readdirSync(dir).filter((f) => f.endsWith(".jsonl"))) {
	const recs = readFileSync(join(dir, file), "utf8").trim().split("\n").map((l) => JSON.parse(l));
	const usage = new Map(recs.filter((r) => r.type === "usage").map((r) => [r.decision_id, r]));
	for (const r of recs) {
		if (r.type !== "decision" || !r.engine_inputs) continue;
		decisions++;
		const state: RouterState = { tier: r.previous_tier, stepped_up_at_call: null, decisions: r.call_index, off: false };
		const res = decide(newPolicy, state, r.engine_inputs, r.engine_output, (t) =>
			estimateSwitch({ ...r.estimate, current: priceOf(state.tier), candidate: priceOf(t), prefixTokens: r.estimate?.prefix_tokens ?? 0, newTokens: r.estimate?.new_tokens ?? 0, expectedOutput: 300, secondsSinceLastCall: r.estimate?.seconds_since_last_call ?? null, ttlSeconds: r.estimate?.cache_ttl_seconds ?? 300, compactedSinceLastCall: !!r.estimate?.compacted_since_last_call, sameModel: t === state.tier }),
		);
		byRule[res.rule] = (byRule[res.rule] ?? 0) + 1;
		const u = usage.get(r.decision_id);
		if (u) {
			const p = prices[`${u.provider}/${u.model}`];
			const q = priceOf(res.tier);
			if (p) oldCost += ((u.input + u.cacheWrite) * p.input + u.cacheRead * p.cacheRead + u.output * p.output) / 1e6;
			newCost += ((u.input + u.cacheWrite) * q.input + u.cacheRead * q.cacheRead + u.output * q.output) / 1e6;
		}
		if (res.tier !== r.chosen_tier) {
			changed++;
			if (res.tier > r.chosen_tier) up++;
			else down++;
		}
	}
}
console.log(JSON.stringify({ policy_version: newPolicy.version, traces: dir, decisions, changed, stepped_up: up, stepped_down: down, rules_fired: byRule, recorded_token_cost_usd: Number(oldCost.toFixed(4)), same_tokens_at_new_tiers_usd_ESTIMATE: Number(newCost.toFixed(4)) }, null, 2));
