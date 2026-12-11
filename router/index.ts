/**
 * Copperline router: a Pi extension that routes each LLM call to a model tier.
 *
 * - Registers the virtual model `openrouter/copper-auto`. Pi calls `route()` before EVERY LLM request,
 *   so a decision takes effect at the next call.
 * - Engine (COPPER_ENGINE=rules|score) gives advice; the policy (policy.json) decides; floors are applied last.
 * - Every switch is priced (stay vs switch) before it happens; the provider's reported usage is logged after.
 * - /route explains the latest decisions; /route off pins Pi to the baseline model; /route on resumes routing.
 * - A receipt is written at the end of each task.
 *
 * Usage: pi -e ./router --model openrouter/copper-auto
 */
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { join } from "node:path";
import { writeFileSync, mkdirSync } from "node:fs";
import { pickEngine } from "./src/engines.ts";
import { decide, loadPolicy } from "./src/policy.ts";
import { approxTokens, estimateSwitch } from "./src/pricing.ts";
import { computeFeatures } from "./src/signals.ts";
import { TraceWriter } from "./src/trace.ts";
import type { Price, RouterState, Tier } from "./src/types.ts";

export const ROUTER_VERSION = "1.0.0";

interface CallRecord {
	decision_id: string;
	provider: string;
	model: string;
	input: number;
	cacheRead: number;
	cacheWrite: number;
	output: number;
	/** USD at list price (price_ref for free models). */
	cost: number;
	/** USD the provider/Pi reported ($0 on free models). */
	reported_cost: number;
	latency_ms: number;
}

export default function (pi: ExtensionAPI) {
	const policy = loadPolicy();
	const engine = pickEngine(process.env.COPPER_ENGINE);
	// COPPER_PIN_TIER=1|3 pins one model (configurations A and B); COPPER_ROUTER_OFF=1 pins the baseline.
	const pinTier = process.env.COPPER_PIN_TIER ? (Number(process.env.COPPER_PIN_TIER) as Tier) : undefined;
	let offFlag = process.env.COPPER_ROUTER_OFF === "1" || pinTier !== undefined;

	// Per-session memory (re-created on session_start).
	let trace: TraceWriter | null = null;
	let traceDir = "";
	let sessionId = "unknown";
	let callIndex = 0;
	let lastCallEndMs: number | null = null;
	let compactedSinceLastCall = false;
	let lastPrefixTokens = 0;
	let lastModelKey: string | null = null;
	let costSoFar = 0;
	let basePrice: Price | null = null;
	let pending: { id: string; sentAt: number; estimateChosen: number | null } | null = null;
	const recent: { id: string; text: string }[] = [];
	const calls: CallRecord[] = [];

	// Provider fallback (tutors' advice: on repeated 429/413/503, switch provider and log it).
	const fb = policy.provider_fallback;
	const fbPattern = fb ? new RegExp(fb.error_pattern, "i") : null;
	const failStreak = new Map<string, number>();
	const onFallback = new Set<string>(); // tiers whose primary model kept failing this session
	const tierRef = (t: Tier) => (onFallback.has(String(t)) && fb?.models[String(t)]) || policy.models[String(t)];
	const allRefs = () => [...Object.values(policy.models), ...Object.values(fb?.models ?? {})];
	const tierOfModel = (provider: string, id: string): Tier | null => {
		for (const [k, r] of Object.entries(policy.models)) if (r.provider === provider && r.id === id) return Number(k) as Tier;
		for (const [k, r] of Object.entries(fb?.models ?? {})) if (r.provider === provider && r.id === id) return Number(k) as Tier;
		return null;
	};
	/** List price for a physical model; free models use their price_ref (a paid catalog entry). */
	const listPrice = (ctx: any, provider: string, id: string): Price | null => {
		const ref = allRefs().find((r) => r.provider === provider && r.id === id);
		const pr = ref?.price_ref ?? { provider, id };
		const c = ctx?.modelRegistry?.find(pr.provider, pr.id)?.cost;
		return c ? { input: c.input, output: c.output, cacheRead: c.cacheRead, cacheWrite: c.cacheWrite } : null;
	};
	const priceOf = (ctx: any, t: Tier): Price => {
		const ref = tierRef(t);
		const pr = ref.price_ref ?? ref;
		const m = ctx.modelRegistry.find(pr.provider, pr.id);
		const c = m?.cost ?? { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
		return { input: c.input, output: c.output, cacheRead: c.cacheRead, cacheWrite: c.cacheWrite };
	};
	const ttlFor = (provider: string) => policy.cache_ttl_seconds[provider] ?? policy.cache_ttl_seconds.default ?? 300;

	pi.on("session_start", async (_event, ctx) => {
		sessionId = ctx.sessionManager.getSessionId?.() ?? String(Date.now());
		traceDir = process.env.COPPER_TRACE_DIR ?? join(ctx.cwd, ".pi", "copper-traces");
		trace = new TraceWriter(traceDir, sessionId);
		basePrice = priceOf(ctx, policy.baseline_tier);
		callIndex = 0;
		lastCallEndMs = null;
		compactedSinceLastCall = false;
		lastPrefixTokens = 0;
		lastModelKey = null;
		costSoFar = 0;
		calls.length = 0;
		recent.length = 0;
		trace.write({
			type: "plugin_loaded",
			router_version: ROUTER_VERSION,
			policy_version: policy.version,
			engine: engine.name,
			routing_off: offFlag,
			pin_tier: pinTier ?? null,
			session_id: sessionId,
		});
	});

	pi.registerVirtualModel<RouterState>({
		provider: "openrouter",
		id: "copper-auto",
		name: "Copperline router",
		thinkingLevels: ["medium"],
		contextWindow: 262_144,
		maxTokens: 8192,
		async route(request, ctx) {
			const t0 = Date.now();
			const state: RouterState = { ...(request.state ?? { tier: pinTier ?? policy.start_tier, stepped_up_at_call: null, decisions: 0, off: offFlag }) };
			state.off = offFlag;
			state.pin_tier = pinTier;
			const reason = request.reason;

			// Provider refused again and again (429/413/503): move this tier to its fallback model.
			if (reason === "retry" && request.failed && fb && fbPattern) {
				const fm = request.failed.model;
				const key = `${fm.provider}/${fm.id}`;
				const err = String((request.failed.message as any)?.errorMessage ?? "");
				if (fbPattern.test(err)) {
					const n = (failStreak.get(key) ?? 0) + 1;
					failStreak.set(key, n);
					const t = tierOfModel(fm.provider, fm.id);
					const alt = t ? fb.models[String(t)] : undefined;
					const altModel = alt ? ctx.modelRegistry.find(alt.provider, alt.id) : undefined;
					if (t && alt && altModel && n >= fb.failures_before_fallback && `${alt.provider}/${alt.id}` !== key) {
						onFallback.add(String(t));
						trace?.write({
							type: "decision",
							decision_id: `${sessionId}:${callIndex}`,
							call_index: callIndex,
							reason,
							rule: "provider-fallback",
							failed_model: key,
							error: err.slice(0, 300),
							failures_in_a_row: n,
							chosen_tier: t,
							chosen_model: `${alt.provider}/${alt.id}`,
							switched: true,
							explanation: `${key} failed ${n} times in a row (${err.slice(0, 80)}); tier ${t} now uses ${alt.provider}/${alt.id} for the rest of this session.`,
						});
						recent.push({ id: `${sessionId}:${callIndex}`, text: `Call ${callIndex}: provider fallback to ${alt.id} after ${n} failures of ${fm.id}.` });
						pending = { id: `${sessionId}:${callIndex}`, sentAt: Date.now(), estimateChosen: null };
						callIndex++;
						return { model: altModel, thinkingLevel: alt.effort as any, state: request.state };
					}
				}
			}

			// Retries stay on the model that failed: keeps cache and thinking signatures valid.
			if (reason === "retry" && request.failed) {
				trace?.write({ type: "decision", decision_id: `${sessionId}:${callIndex}`, reason, rule: "retry-same-model", chosen_model: `${request.failed.model.provider}/${request.failed.model.id}` });
				pending = { id: `${sessionId}:${callIndex}`, sentAt: Date.now(), estimateChosen: null };
				callIndex++;
				return { model: request.failed.model, thinkingLevel: request.failed.thinkingLevel ?? "medium" };
			}

			// Tokens not yet billed: everything after the last assistant message.
			const msgs = request.messages as any[];
			const lastAssistant = msgs.map((m) => m.role).lastIndexOf("assistant");
			const freshChars = JSON.stringify(msgs.slice(lastAssistant + 1)).length;
			const newTokens = approxTokens(freshChars);
			const prefixTokens = lastPrefixTokens;

			const features = computeFeatures(msgs, {
				reason,
				callIndex,
				patterns: policy.floors.flatMap((f) => f.path_patterns),
				costSoFar,
				prefixTokens,
			});
			const advice = engine.suggest(features);
			const currentRef = tierRef(state.tier);
			const secondsSince = lastCallEndMs === null ? null : (Date.now() - lastCallEndMs) / 1000;
			const estimateFor = (t: Tier) =>
				estimateSwitch({
					current: priceOf(ctx, state.tier),
					candidate: priceOf(ctx, t),
					prefixTokens,
					newTokens,
					expectedOutput: calls.length ? Math.round(calls.reduce((a, c) => a + c.output, 0) / calls.length) : 500,
					secondsSinceLastCall: secondsSince,
					ttlSeconds: ttlFor(currentRef.provider),
					compactedSinceLastCall,
					sameModel: tierRef(t).provider === currentRef.provider && tierRef(t).id === currentRef.id,
				});
			const result = decide(policy, state, features, advice, estimateFor);
			// Always log both options against the current model, even when not switching.
			const estimate = result.estimate ?? estimateFor(result.tier === state.tier ? (state.tier === 3 ? 2 : 3) as Tier : result.tier);

			const ref = tierRef(result.tier);
			const model = ctx.modelRegistry.find(ref.provider, ref.id);
			if (!model) throw new Error(`copper-auto: model ${ref.provider}/${ref.id} is not in Pi's catalog`);
			const switched = lastModelKey !== null && lastModelKey !== `${ref.provider}/${ref.id}`;
			const id = `${sessionId}:${callIndex}`;
			const newState: RouterState = {
				tier: result.tier,
				stepped_up_at_call: result.rule === "step-up-signal" ? callIndex : result.tier === 1 ? null : state.stepped_up_at_call,
				decisions: state.decisions + 1,
				off: offFlag,
				pin_tier: pinTier,
			};
			const decideMs = Date.now() - t0;
			trace?.write({
				type: "decision",
				decision_id: id,
				call_index: callIndex,
				reason,
				engine: engine.name,
				engine_inputs: features,
				engine_output: advice,
				previous_tier: state.tier,
				previous_model: lastModelKey,
				chosen_tier: result.tier,
				chosen_model: `${ref.provider}/${ref.id}`,
				effort: ref.effort,
				switched,
				rule: result.rule,
				explanation: result.explanation,
				estimate,
				policy_version: policy.version,
				decide_ms: decideMs,
			});
			recent.push({ id, text: `Call ${callIndex}: ${ref.id} (tier ${result.tier}). ${result.explanation}` });
			if (recent.length > 20) recent.shift();
			const chosenEstimate = switched ? estimate.switch_next_call_usd : estimate.stay_next_call_usd;
			pending = { id, sentAt: Date.now(), estimateChosen: chosenEstimate };
			callIndex++;
			return { model, thinkingLevel: ref.effort as any, state: newState };
		},
	});

	pi.on("message_end", async (event, ctx) => {
		const m: any = event.message;
		if (m.role !== "assistant" || !m.usage) return;
		const u = m.usage;
		const now = Date.now();
		if (m.stopReason !== "error") failStreak.set(`${m.provider}/${m.model}`, 0);
		const lp = listPrice(ctx, m.provider, m.model);
		const rec: CallRecord = {
			decision_id: pending?.id ?? `${sessionId}:unrouted`,
			provider: m.provider,
			model: m.model,
			input: u.input ?? 0,
			cacheRead: u.cacheRead ?? 0,
			cacheWrite: u.cacheWrite ?? 0,
			output: u.output ?? 0,
			// Free models report $0, so the router counts every call at list price (price_ref); reported cost is kept too.
			cost: lp ? ((u.input ?? 0) * lp.input + (u.cacheRead ?? 0) * lp.cacheRead + (u.cacheWrite ?? 0) * (lp.cacheWrite || lp.input) + (u.output ?? 0) * lp.output) / 1_000_000 : (u.cost?.total ?? 0),
			reported_cost: u.cost?.total ?? 0,
			latency_ms: pending ? now - pending.sentAt : 0,
		};
		calls.push(rec);
		costSoFar += rec.cost;
		lastPrefixTokens = rec.input + rec.cacheRead + rec.cacheWrite + rec.output;
		lastCallEndMs = now;
		lastModelKey = `${m.provider}/${m.model}`;
		compactedSinceLastCall = false;
		trace?.write({
			type: "usage",
			...rec,
			stop_reason: m.stopReason,
			estimated_usd: pending?.estimateChosen ?? null,
			list_price_usd: rec.cost,
			reported_usd: rec.reported_cost,
			cache_hit_rate: rec.input + rec.cacheRead + rec.cacheWrite > 0 ? rec.cacheRead / (rec.input + rec.cacheRead + rec.cacheWrite) : 0,
		});
		pending = null;
	});

	pi.on("session_compact", async (event: any) => {
		// A compaction rewrites the prefix: treat it as a cache reset (cold cache, cheap moment to switch).
		compactedSinceLastCall = true;
		lastPrefixTokens = 0;
		trace?.write({ type: "compaction", reason: event.reason, note: "cache reset" });
	});

	function receipt() {
		const base = policy.models[String(policy.baseline_tier)];
		const mix: Record<string, number> = {};
		let cost = 0,
			reported = 0,
			read = 0,
			totalIn = 0,
			pinnedEstimate = 0;
		const pModel = basePrice;
		for (const c of calls) {
			mix[`${c.provider}/${c.model}`] = (mix[`${c.provider}/${c.model}`] ?? 0) + 1;
			cost += c.cost;
			reported += c.reported_cost;
			read += c.cacheRead;
			totalIn += c.input + c.cacheRead + c.cacheWrite;
			if (pModel) {
				pinnedEstimate += ((c.input + c.cacheWrite) * pModel.input + c.cacheRead * pModel.cacheRead + c.output * pModel.output) / 1_000_000;
			}
		}
		return {
			type: "receipt",
			session_id: sessionId,
			calls: calls.length,
			model_mix: mix,
			cost_usd: Number(cost.toFixed(6)),
			cost_label: "list price (free models priced at their paid catalog entry)",
			reported_cost_usd: Number(reported.toFixed(6)),
			cache_hit_rate: totalIn ? Number((read / totalIn).toFixed(3)) : 0,
			estimated_cost_if_pinned_to_A_usd: Number(pinnedEstimate.toFixed(6)),
			estimate_label: `ESTIMATE: same tokens repriced at ${base.provider}/${base.id} list prices; real pinned runs would differ`,
			routing_off: offFlag,
		};
	}

	pi.on("agent_settled", async (_event, ctx) => {
		const r = receipt();
		trace?.write(r);
		try {
			mkdirSync(traceDir, { recursive: true });
			writeFileSync(join(traceDir, `receipt-${sessionId}.json`), JSON.stringify(r, null, 2));
		} catch {}
		const line = `[copper-router] ${r.calls} calls, cost $${r.cost_usd}, cache hit ${(r.cache_hit_rate * 100).toFixed(0)}%, pinned-A estimate $${r.estimated_cost_if_pinned_to_A_usd} (estimate)`;
		if (ctx.hasUI) ctx.ui.notify(line, "info");
		else process.stderr.write(`${line}\n`);
	});

	pi.registerCommand("route", {
		description: "Explain recent routing decisions. '/route off' pins the baseline model; '/route on' resumes routing.",
		handler: async (args, ctx) => {
			const arg = String(args ?? "").trim();
			if (arg === "off") {
				offFlag = true;
				const base = policy.models[String(policy.baseline_tier)];
				const m = ctx.modelRegistry.find(base.provider, base.id);
				if (m) await pi.setModel(m);
				trace?.write({ type: "routing_off", pinned_model: `${base.provider}/${base.id}` });
				ctx.ui.notify(`Routing is OFF. Pi is pinned to ${base.provider}/${base.id}.`, "info");
				return;
			}
			if (arg === "on") {
				offFlag = false;
				const v = ctx.modelRegistry.find("openrouter", "copper-auto");
				if (v) await pi.setModel(v);
				trace?.write({ type: "routing_on" });
				ctx.ui.notify("Routing is ON (openrouter/copper-auto).", "info");
				return;
			}
			const lines = recent.slice(-5).map((r) => `- ${r.text}`);
			const r = receipt();
			ctx.ui.notify(
				[`Copperline router v${ROUTER_VERSION}, policy v${policy.version}, engine ${engine.name}${offFlag ? " (OFF)" : ""}`, ...(lines.length ? lines : ["No decisions yet."]), `So far: ${r.calls} calls, $${r.cost_usd}, cache hit ${(r.cache_hit_rate * 100).toFixed(0)}%.`, `Trace file: ${trace?.file ?? "none"}`].join("\n"),
				"info",
			);
		},
	});
}
