// Two decision engines behind one interface. Neither uses an LLM.
// Their answer is advice only: the policy decides, and floors are applied after the engine.
import type { Engine, EngineAnswer, Features, Tier } from "./types.ts";

const clampTier = (t: number): Tier => (t <= 1 ? 1 : t >= 3 ? 3 : 2) as Tier;

/**
 * Words in the task text only steer the first calls (reading and planning). After that the session itself
 * (failures, edits, progress) is the better signal. Tuning finding, policy v1.2.0: with no window, one
 * "hard" word in the task text kept every call on tier 3 for the whole task (BerriAI__litellm-14715, run D-1).
 */
export const TASK_WORDS_CALLS = 3;
const taskWords = (f: Features) => (f.call_index < TASK_WORDS_CALLS ? { hard: f.hard_words, easy: f.easy_words } : { hard: 0, easy: 0 });

/** Engine 1 "rules": readable thresholds on session features. */
export const rulesEngine: Engine = {
	name: "rules",
	suggest(f: Features): EngineAnswer {
		let tier = 2;
		const why: string[] = [];
		const w = taskWords(f);
		if (w.easy > 0 && w.hard === 0) {
			tier = 1;
			why.push("task text looks small");
		}
		if (w.hard > 0) {
			tier = 3;
			why.push("task text mentions hard work");
		}
		if (f.failed_commands_recent >= 2 || f.failing_tests_recent >= 1) {
			tier = Math.max(tier, 3);
			why.push("recent failures");
		}
		if (f.calls_without_progress >= 6) {
			tier = Math.max(tier, 3);
			why.push("no progress for a while");
		}
		// Past the planning calls, "no trouble at all" is itself a signal: confident enough to move to the middle tier.
		const quietSession = why.length === 0 && f.call_index >= TASK_WORDS_CALLS;
		const confidence = quietSession ? 0.65 : why.length === 0 ? 0.55 : Math.min(0.95, 0.6 + 0.1 * why.length);
		return { engine: "rules", tier: clampTier(tier), confidence, why: why.join("; ") || (quietSession ? "no trouble signals after the planning calls" : "default middle tier") };
	},
};

/** Engine 2 "score": a fixed logistic score over the same features (weights set by hand, not trained). */
export const WEIGHTS = {
	bias: -0.4,
	hard_words: 0.9,
	easy_words: -0.8,
	failed_commands_recent: 0.7,
	failing_tests_recent: 0.9,
	max_edits_same_file: 0.25,
	calls_without_progress: 0.2,
	prefix_tokens_per_10k: 0.1,
};

export const scoreEngine: Engine = {
	name: "score",
	suggest(f: Features): EngineAnswer {
		const z =
			WEIGHTS.bias +
			WEIGHTS.hard_words * taskWords(f).hard +
			WEIGHTS.easy_words * taskWords(f).easy +
			WEIGHTS.failed_commands_recent * f.failed_commands_recent +
			WEIGHTS.failing_tests_recent * f.failing_tests_recent +
			WEIGHTS.max_edits_same_file * f.max_edits_same_file +
			WEIGHTS.calls_without_progress * f.calls_without_progress +
			WEIGHTS.prefix_tokens_per_10k * (f.prefix_tokens / 10_000);
		const p = 1 / (1 + Math.exp(-z)); // probability the work needs the strong tier
		const tier: Tier = p >= 0.66 ? 3 : p >= 0.33 ? 2 : 1;
		const confidence = tier === 2 ? 1 - Math.abs(p - 0.5) : Math.max(p, 1 - p);
		return { engine: "score", tier, confidence: Number(confidence.toFixed(3)), why: `p(strong)=${p.toFixed(2)}` };
	},
};

export const ENGINES: Record<string, Engine> = { rules: rulesEngine, score: scoreEngine };

export function pickEngine(name: string | undefined): Engine {
	return ENGINES[name ?? "rules"] ?? rulesEngine;
}
