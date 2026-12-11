// The policy decides. It reads policy.json (explained in POLICY.md) and the engine's advice.
// Order matters: engine advice -> confidence hold -> step-up / step-down -> cost ceiling -> no-switch -> FLOOR (last, so nothing can go below it).
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { EngineAnswer, Features, Policy, PolicyResult, RouterState, SwitchEstimate, Tier } from "./types.ts";

export function loadPolicy(path?: string): Policy {
	const here = dirname(fileURLToPath(import.meta.url));
	const p = path ?? process.env.COPPER_POLICY ?? join(here, "..", "policy.json");
	return JSON.parse(readFileSync(p, "utf8")) as Policy;
}

export function floorTier(policy: Policy, f: Features): { tier: Tier; rule: string | null } {
	let tier: Tier = 1;
	let rule: string | null = null;
	for (const fl of policy.floors) {
		const hit = f.sensitive_paths.some((s) => fl.path_patterns.map((x) => x.toLowerCase()).includes(s.toLowerCase()));
		if (hit && fl.min_tier > tier) {
			tier = fl.min_tier;
			rule = fl.rule;
		}
	}
	return { tier, rule };
}

/**
 * Decide the tier for the next call.
 * `estimate` is the stay/switch price for moving to the candidate tier; it is computed before this call.
 */
export function decide(
	policy: Policy,
	state: RouterState,
	f: Features,
	advice: EngineAnswer,
	estimateFor: (tier: Tier) => SwitchEstimate,
): PolicyResult & { estimate: SwitchEstimate | null; candidate: Tier } {
	const current = state.tier;
	if (state.off) {
		const pinned = state.pin_tier ?? policy.baseline_tier;
		return { tier: pinned, rule: "routing-off", explanation: `Routing is switched off: pinned to tier ${pinned}.`, estimate: null, candidate: pinned };
	}
	if (f.reason === "direct") {
		const fl = floorTier(policy, f);
		const t = Math.max(policy.direct_requests_tier, fl.tier) as Tier;
		return { tier: t, rule: fl.rule && fl.tier > policy.direct_requests_tier ? fl.rule : "direct-cheap", explanation: "Side request (such as a compaction summary): cheapest allowed tier.", estimate: null, candidate: t };
	}

	let tier: Tier = advice.tier;
	let rule = `engine-${advice.engine}`;
	let explanation = `The ${advice.engine} engine suggested tier ${advice.tier} (${advice.why}).`;

	if (advice.confidence < policy.no_switch.min_engine_confidence && f.call_index > 0) {
		tier = current;
		rule = "hold-low-confidence";
		explanation = `The engine was unsure (confidence ${advice.confidence}), so I kept tier ${current}.`;
	}

	const su = policy.step_up;
	const stepUpReason =
		f.failing_tests_recent >= su.failing_test_runs_in_last_6_calls
			? "failing tests"
			: f.failed_commands_recent >= su.failed_commands_in_last_6_calls
				? "failed commands"
				: f.max_edits_same_file >= su.edits_to_same_file
					? "the same file edited again and again"
					: f.calls_without_progress >= su.calls_without_progress
						? "no progress"
						: null;
	if (stepUpReason && current < 3 && tier <= current) {
		tier = (current + 1) as Tier;
		rule = "step-up-signal";
		explanation = `Stepped up to tier ${tier} because of ${stepUpReason}.`;
	} else if (
		state.stepped_up_at_call !== null &&
		f.clean_calls_streak >= policy.step_down.clean_calls_after_step_up &&
		!stepUpReason &&
		current > 1 &&
		tier >= current
	) {
		tier = (current - 1) as Tier;
		rule = "step-down-recovered";
		explanation = `Stepped down to tier ${tier}: ${f.clean_calls_streak} clean calls since the step-up.`;
	}

	if (f.task_cost_so_far_usd >= policy.cost_ceiling_usd_per_task && tier > 1) {
		tier = 1;
		rule = "cost-ceiling";
		explanation = `Task cost reached the ceiling (USD ${policy.cost_ceiling_usd_per_task}): cheapest tier.`;
	}

	let estimate: SwitchEstimate | null = null;
	if (tier !== current && f.call_index > 0) {
		estimate = estimateFor(tier);
		const stepDown = tier < current;
		// Only cost-motivated moves (down) must pay back; step-ups are for quality and are logged with their price.
		if (stepDown && estimate.cache_warm && (estimate.payback_calls === null || estimate.payback_calls > policy.no_switch.max_payback_calls)) {
			explanation = `Wanted tier ${tier}, but stayed on tier ${current}: ${estimate.note}.`;
			tier = current;
			rule = "no-switch-warm-cache";
		}
	}

	// FLOOR: applied last, after the engine and every other rule. Nothing can push below it.
	const fl = floorTier(policy, f);
	if (fl.rule && tier < fl.tier) {
		explanation = `Raised to tier ${fl.tier} by ${fl.rule} (sensitive path: ${f.sensitive_paths.join(", ")}). ${explanation}`;
		tier = fl.tier;
		rule = fl.rule;
		if (tier !== current && f.call_index > 0 && !estimate) estimate = estimateFor(tier);
	}
	return { tier, rule, explanation, estimate, candidate: tier };
}
