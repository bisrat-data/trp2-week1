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
same decision id names the model the provider actually answered with. FINDING: TO FILL after the first real run
(count of decisions where chosen model = answering model).

## The engineer can see and stop it

`/route` explains the last 5 decisions in plain words; `/route off` pins tier 3 and `/route on` resumes;
`COPPER_ROUTER_OFF=1` starts with routing off. The receipt at task end gives model mix, cost, cache hit rate and
the estimated cost of staying pinned to A's model (labelled as an estimate).
