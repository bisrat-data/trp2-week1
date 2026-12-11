// Shared types for the Copperline router. Plain TypeScript, no runtime dependencies.

export type Tier = 1 | 2 | 3;

export interface ModelRef {
	provider: string;
	id: string;
	effort: string;
	/** Free models report $0. price_ref names the paid catalog entry whose list price we use for estimates. */
	price_ref?: { provider: string; id: string };
}

export interface Policy {
	version: string;
	models: Record<string, ModelRef>;
	baseline_tier: Tier;
	start_tier: Tier;
	cost_ceiling_usd_per_task: number;
	latency_target_ms_per_call: number;
	floors: { rule: string; path_patterns: string[]; min_tier: Tier }[];
	step_up: {
		failed_commands_in_last_6_calls: number;
		failing_test_runs_in_last_6_calls: number;
		edits_to_same_file: number;
		calls_without_progress: number;
	};
	step_down: { clean_calls_after_step_up: number };
	no_switch: { min_engine_confidence: number; max_payback_calls: number; expected_remaining_calls: number };
	cache_ttl_seconds: Record<string, number>;
	direct_requests_tier: Tier;
	/** What to do when a provider keeps refusing (429 rate limit, 413 too large, 503 overloaded). */
	provider_fallback?: {
		error_pattern: string;
		failures_before_fallback: number;
		models: Record<string, ModelRef>;
	};
}

/** Features read from the session itself. Engines only ever see these. */
export interface Features {
	call_index: number;
	reason: string;
	prefix_tokens: number;
	task_text_chars: number;
	hard_words: number;
	easy_words: number;
	failed_commands_recent: number;
	failing_tests_recent: number;
	max_edits_same_file: number;
	calls_without_progress: number;
	clean_calls_streak: number;
	sensitive_paths: string[];
	task_cost_so_far_usd: number;
}

export interface EngineAnswer {
	engine: string;
	tier: Tier;
	confidence: number;
	why: string;
}

/** Every engine implements this one interface, so engines swap with no policy change. */
export interface Engine {
	name: string;
	suggest(features: Features): EngineAnswer;
}

export interface Price {
	input: number; // USD per 1M tokens
	output: number;
	cacheRead: number;
	cacheWrite: number;
}

export interface SwitchEstimate {
	prefix_tokens: number;
	new_tokens: number;
	cache_warm: boolean;
	seconds_since_last_call: number | null;
	cache_ttl_seconds: number;
	compacted_since_last_call: boolean;
	stay_next_call_usd: number;
	switch_next_call_usd: number;
	stay_per_later_call_usd: number;
	switch_per_later_call_usd: number;
	payback_calls: number | null;
	note: string;
}

export interface RouterState {
	tier: Tier;
	stepped_up_at_call: number | null;
	decisions: number;
	off: boolean;
	/** When routing is off: the tier to pin to (default: baseline). Used for configurations A and B. */
	pin_tier?: Tier;
}

export interface PolicyResult {
	tier: Tier;
	rule: string;
	explanation: string;
}
