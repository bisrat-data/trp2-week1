// Prices every switch before it happens: stay vs switch, from prefix size, cache state and prices.
import type { Price, SwitchEstimate } from "./types.ts";

const M = 1_000_000;

/** Cost of one call. If the cache is warm, the prefix is billed at the cache-read price. */
export function callCost(price: Price, prefix: number, fresh: number, expectedOutput: number, warm: boolean): number {
	// Providers without a cache-write price (Mistral, Google implicit caching) bill the write at the input price.
	const write = price.cacheWrite > 0 ? price.cacheWrite : price.input;
	const prefixCost = warm ? prefix * price.cacheRead : prefix * write;
	return (prefixCost + fresh * price.input + expectedOutput * price.output) / M;
}

export function estimateSwitch(args: {
	current: Price;
	candidate: Price;
	prefixTokens: number;
	newTokens: number;
	expectedOutput: number;
	secondsSinceLastCall: number | null;
	ttlSeconds: number;
	compactedSinceLastCall: boolean;
	sameModel: boolean;
}): SwitchEstimate {
	const warm =
		args.secondsSinceLastCall !== null && args.secondsSinceLastCall < args.ttlSeconds && !args.compactedSinceLastCall;
	const stayNext = callCost(args.current, args.prefixTokens, args.newTokens, args.expectedOutput, warm);
	// A new model cannot read the old model's cache: the whole prefix is written again.
	const switchNext = args.sameModel ? stayNext : callCost(args.candidate, args.prefixTokens, args.newTokens, args.expectedOutput, false);
	// Later calls: both sides warm, prefix grows by about newTokens + output per call.
	const grown = args.prefixTokens + args.newTokens + args.expectedOutput;
	const stayLater = callCost(args.current, grown, args.newTokens, args.expectedOutput, true);
	const switchLater = callCost(args.candidate, grown, args.newTokens, args.expectedOutput, true);
	const extra = switchNext - stayNext;
	const savingPerCall = stayLater - switchLater;
	let payback: number | null = null;
	if (extra <= 0) payback = 0;
	else if (savingPerCall > 0) payback = extra / savingPerCall;
	const note = !warm
		? "cache is cold (first call, idle past TTL, or compaction): a cheap moment to switch"
		: extra <= 0
			? "switching is not dearer on the next call"
			: payback === null
				? "switching never pays back: the target is not cheaper per call"
				: `switching costs ${(extra * 100).toFixed(4)} cents more now and pays back after ${payback.toFixed(1)} calls`;
	return {
		prefix_tokens: args.prefixTokens,
		new_tokens: args.newTokens,
		cache_warm: warm,
		seconds_since_last_call: args.secondsSinceLastCall,
		cache_ttl_seconds: args.ttlSeconds,
		compacted_since_last_call: args.compactedSinceLastCall,
		stay_next_call_usd: round(stayNext),
		switch_next_call_usd: round(switchNext),
		stay_per_later_call_usd: round(stayLater),
		switch_per_later_call_usd: round(switchLater),
		payback_calls: payback === null ? null : Number(payback.toFixed(2)),
		note,
	};
}

function round(x: number): number {
	return Number(x.toFixed(8));
}

/** Rough token count for text not yet billed (tool results since the last call). */
export function approxTokens(chars: number): number {
	return Math.ceil(chars / 4);
}
