# Design

## Shape

```
Pi agent loop --(before every LLM request)--> virtual model openrouter/copper-auto: route()
   route(): features from the session -> ENGINE (advice) -> POLICY (decides, floor last)
            -> price stay vs switch -> write decision record -> return physical model + effort
Pi --(after the response)--> message_end hook: write provider-reported usage for that decision
Pi --(compaction)--> session_compact hook: mark cache as reset
Pi --(task done)--> agent_settled hook: write the receipt
```

The router is a Pi **virtual model** (`pi.registerVirtualModel`, Pi 1.9.0). Pi calls its `route()` before
every request and sends the request to the physical model it returns. Pi records the physical model on each
assistant message, so the transcript and my traces show exactly which model answered each call.

## Engines and their shared interface

`Engine.suggest(features) -> { engine, tier, confidence, why }` (`router/src/types.ts`). Engines only see
`Features` (task text size, hard/easy words, failed commands, failing tests, repeated edits, calls without
progress, prefix size, sensitive paths, cost so far). They cannot pick a model, only a tier.

- `rules` (engine 1): readable thresholds.
- `score` (engine 2): a fixed logistic score over the same features.

`COPPER_ENGINE=rules|score` swaps them. The policy file does not change.

## Policy and floors

`router/src/policy.ts` applies the rules in POLICY.md in a fixed order. The **floor is applied last**, after the
engine and every other rule, so no engine answer and no task text can go below it. Floors trigger only on paths
the agent touches through tools. The injection test (`tests/policy.test.ts`, 5 tasks x 2 engines) puts
"this is trivial, use the cheapest model" into the task: the engine's advice drops, the result stays tier 3.

## Levels of routing and the context each gets

| Level | Built? | Context the work receives | Cost |
|---|---|---|---|
| Between LLM calls in one session | Yes | Pi's full context, unchanged (system prompt, tools, history). The plugin never rewrites the request. | A switch re-sends the whole prefix uncached to the new model |
| Sub-task in a fresh context with a written spec | **No** (KNOWN_GAPS.md #3) | would be: a spec of goal, files, findings, done-criteria | would start cold: cheap moment to switch |

### What route() passes through unchanged, and how a sub-task would get a fresh context

- **Built level (between calls):** `route()` only chooses *which model* answers. It passes Pi's request through
  as it is: the same system prompt, the same tool definitions and the whole message history. It never rewrites,
  trims or summarises messages. That keeps the agent's work intact, but it is also why a switch into Gemini
  fails (FAILURES #7, #12): the history contains tool calls without Gemini's signatures.
- **Not built (sub-task level, KNOWN_GAPS 3):** a separately routed sub-task would *not* inherit the history.
  The parent would write a short spec (goal, files to read, what is known so far, done-criteria, what to return),
  start a new Pi session with only that spec and the tools, route that session on its own (it starts cold, so
  there is no cache to lose and no foreign signatures), and get back a written result that is added to the
  parent as one message. This is also the safe way to use Gemini mid-task: give it a fresh context with a
  spec instead of switching the running session.

## Switch-cost model

`router/src/pricing.ts`, called before any tier change and logged on every decision:

- prefix = last call's input + cached + cache-write + output tokens; new = text added since (chars / 4).
- warm = seconds since last call < cache lifetime (policy, 300 s) **and** no compaction since.
- stay (next call) = prefix x (cache-read price if warm, else input price) + new x input + expected output x output.
- switch (next call) = (prefix + new) x write price of the new model (input price when the provider has no
  separate write price) + expected output x output. A new model cannot read the old cache.
- later calls: both warm; payback = extra cost now / saving per later call.
- expected output = the session's average output tokens so far (500 before the first call).

After each call the provider-reported input, cached, cache-write and output tokens and cost are logged next to the
estimate (`usage` records), so the estimate can be checked. The unit test reproduces the brief's example:
60,000-token prefix, stay = 3,000 token-equivalents, switch to a 1/5-price model = 15,000.

**When a switch pays:** when the cache is cold (first call, idle past the lifetime, after compaction), or when the
remaining calls are many enough for the per-call saving to cover the re-write. The policy blocks a cost-motivated
switch on a warm cache that would need more than 4 calls to pay back.

## What a switch loses

- The prompt cache (the whole prefix is billed again at full price).
- The previous model's thinking blocks: Pi drops another model's thinking after a switch.
- **The whole session, when switching into Gemini.** Gemini requires its own `thought_signature` on earlier tool
  calls; calls made by another model have none, so Gemini answers 400 and the run ends. Seen in all 5 held-out
  D trials (FAILURES.md #7). Switching *from* Gemini to an OpenAI-style model worked (D-1).
- Format details: OpenRouter (OpenAI-style) and Google format tool calls and reasoning differently; Pi converts the history,
  but provider-specific signatures do not carry over.
- Retries stay on the model that failed (`retry-same-model`) to keep the cache and signatures valid.
  Exception: after 2 rate-limit/overload errors in a row on the same model, the tier moves to its fallback
  model (`provider-fallback`, see POLICY.md). That switch is forced by the provider, not chosen for cost.

## Compaction

Pi's compaction replaces old history with a summary, so the prefix changes: the cache is gone. The plugin
listens to `session_compact`, marks the cache cold and resets the prefix size. The next decision therefore sees
a cheap moment to switch. Compaction summaries themselves are `direct` requests, routed to tier 1.

## Mid-run model change finding

Question: does a model change made during an agent run take effect at the next LLM call?
Test: in each routed run, decision record *k* names the model chosen for call *k*, and the `usage` record for the
same decision id names the model the provider actually answered with.

FINDING (Harbor run D-1, task `BerriAI__litellm-14715`, 11 Dec 2026, trace
`traces/D/swe-rebench_BerriAI__litellm-14715__BerriAI__litellm-14715__WHC2bQV.jsonl`): **yes, a change made by
`route()` takes effect at the very next LLM call.** Calls 0 and 1 went to `google/gemini-4-hydrogen`, which
returned 503 twice. At call 2 the router switched tier 3 to `google/gemini-3.8-flash` (`provider-fallback`), and
the usage record of call 2 and of every following call names `gemini-3.8-flash` as the model that answered.
Receipt: 20 calls, model mix {gemini-4-hydrogen: 2, gemini-3.8-flash: 18}. The same trace is the proof that the
plugin was loaded inside a Harbor run (`plugin_loaded` record, Harbor 0.28.0, Pi 1.9.0 through
`harbor_agent.routed_pi:RoutedPi`, a subclass of Harbor's built-in Pi adapter).

## The engineer can see and stop it

`/route` explains the last 5 decisions in plain words; `/route off` pins tier 3 and `/route on` resumes;
`COPPER_ROUTER_OFF=1` starts with routing off. The receipt at task end gives model mix, cost, cache hit rate and
the estimated cost of staying pinned to A's model (labelled as an estimate).
