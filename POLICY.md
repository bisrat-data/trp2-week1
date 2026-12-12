# Copperline routing policy, version 1.2.0

The policy file is `router/policy.json`. This page says what each line means. The decision engine only gives
**advice**; this policy decides. Tier 1 is the cheapest model, tier 3 the strongest.

## Allowed models

| Tier | Model | Price per 1M tokens (input / cached input / output) | Used for |
|---|---|---|---|
| 1 | NVIDIA Nemotron 3.5 Super VL, via OpenRouter (`nvidia/nemotron-3.5-super-vl:free`) | $0.15 / $0.02 / $0.47 | small tasks, side requests (summaries) |
| 2 | NVIDIA Nemotron 3 Ultra, via OpenRouter (`nvidia/nemotron-3-ultra-550b-a55b:free`) | $0.60 / $0.12 / $2.40 | where every task starts |
| 3 | Google Gemini 4 Hydrogen (`gemini-4-hydrogen`, Google AI Studio key) | $1.50 / $0.075 / $7.50 | hard work, failures, sensitive code. Also the baseline (configuration A) |

Prices are list prices from Pi 1.9.0's model catalog. The two NVIDIA models run on OpenRouter's free (`:free`)
versions, which cost us $0; the router prices them at the paid OpenRouter entry for the same model
(`price_ref` in policy.json), so costs stay comparable. Tier 3 costs 10 times tier 1 per input token and
16 times per output token. Tier 3 against tier 2 is only 2.5 times on input (3.1 times on output).
No other model can be chosen, except the fallbacks below.

## Provider fallback (free keys)

Free keys get refused often: 429 (rate limit), 413 (request too large) and 503 (overloaded). Pi retries a failed
request on the same model first. If the same model fails **2 times in a row** with one of these errors, that tier
moves to a fallback model for the rest of the session, and the switch is logged as a `provider-fallback`
decision with the error text.

| Tier | Fallback | List price (input / output) |
|---|---|---|
| 1 | Nemotron 3.5 Lightning, OpenRouter `:free` | $0.06 / $0.16 |
| 2 | Nemotron 3.5 Super VL, OpenRouter `:free` | $0.15 / $0.47 |
| 3 | Google Gemini 3.8 Flash | $0.75 / $3.75 |

A run that used a fallback is not a clean run of its configuration; RESULTS.md says how many runs did.

## The rules, in the order they are applied

1. **Off switch.** If routing is off (`/route off` or `COPPER_ROUTER_OFF=1`), every call uses tier 3. Nothing else applies.
2. **Side requests** (such as compaction summaries) use tier 1, unless a floor applies.
3. **Engine advice.** The engine suggests a tier and how sure it is. Words in the task text (such as "refactor"
   or "typo") only count for the first 3 calls, while the agent reads and plans. After that, only what happens in the
   session counts, and a session with no trouble signals is advice to use the middle tier.
4. **Hold when unsure.** If the engine is less than 60% sure, keep the current tier.
5. **Step up** one tier when, in the last 6 tool calls, there is 1 failing test run, or 2 failed commands;
   or when one file has been edited 4 times; or after 6 calls without progress.
6. **Step down** one tier after 4 clean calls in a row since a step-up.
7. **Cost ceiling.** When a task has cost **$0.50**, drop to tier 1 (floors still apply).
8. **Do not switch to save money when it does not pay.** A cheaper model cannot read the current model's cache.
   If the cache is warm and the switch would take more than 4 calls to pay back, stay.
   Step-ups for quality are not blocked by this rule, but their price is still recorded.
9. **Floor (applied last, nothing can go below it).** If the agent has read, edited or run a command on a path
   containing `payments/`, `payment`, `auth/`, `billing/`, `crypto` or `security`, use **tier 3**.
   Only paths the agent actually touches count. Words in the task text cannot lower a floor.

## Targets

- **Latency target:** 30 seconds per LLM call. **This is a reporting target, not a routing rule:** `decide()` has
  no latency step, so a slow model is never switched away from for being slow. The value is in policy.json only so
  the receipt and RESULTS.md can compare observed call times against it (median 1-3.7 s on the held-out runs, all
  under target). Enforcing it would need a new rule (for example: after 2 calls over target on one model, prefer
  the other provider of the same tier); not built, because the plugin is frozen (KNOWN_GAPS 19).
- **Cache lifetime assumed:** 300 seconds for OpenRouter and Google (their documentation does not publish a fixed
  lifetime for implicit caching; see KNOWN_GAPS.md).

## How to change it

Edit `router/policy.json`, raise the `version`, and replay the change over past traces first
(`scripts/replay.ts`, see REPLAY.md). Never change the policy after the held-out draw.
