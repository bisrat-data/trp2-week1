# Policy replay

**Change:** require more engine confidence before following its advice: `no_switch.min_engine_confidence`
0.6 -> 0.75 (file `router/policy-replay.json`, not used by the frozen plugin). The rules engine's "recent failures"
advice has confidence 0.7, so under this change it would be held instead of followed.

**Prediction before replaying:** in the 5 held-out D traces, the one step-up into tier 3 per task (5 decisions)
is held at tier 2 instead (5 changed, all downwards); the D-1 tuning trace does not change (it was already on
tier 3 from call 0). List-price cost of the replayed calls goes down slightly.

**Replay:** `node --experimental-strip-types scripts/replay.ts router/policy-replay.json traces/D`

**Result (run 12 Dec 2026, laptop, traces/D = D-1 tuning trace + held-out D traces):**

```json
{
  "policy_version": "1.2.0-replay-conf075",
  "decisions": 51,
  "changed": 1,
  "stepped_up": 0,
  "stepped_down": 1,
  "rules_fired": { "engine-rules": 20, "hold-low-confidence": 27, "step-up-signal": 4 },
  "recorded_token_cost_usd": 0.1439,
  "same_tokens_at_new_tiers_usd_ESTIMATE": 0.1831
}
```

**Did it match the prediction? Mostly no.**
- I predicted 5 changed decisions (all downward). Only 1 changed (downward). Direction right, size wrong.
- Why: 4 of the 5 step-ups into tier 3 came from the `step-up-signal` rule (repeated tool errors), which is not gated by
  `min_engine_confidence`. Raising the confidence bar only affects decisions that follow engine advice, so it could not
  stop them. My mental model of which rule made those step-ups was wrong.
- I predicted cost would go down slightly. The script's estimate went *up* ($0.1439 -> $0.1831). This is not a real
  increase caused by the change: the estimate re-prices *every* call at the main model of the replayed tier, including
  calls that were really served by a cheaper fallback model (for example nemotron-3.5-lightning). So the two numbers
  are not like for like, and I do not claim any cost effect from this replay.
- Lesson for the policy: if I want to stop the switch into Gemini (FAILURES 7), the confidence bar is the wrong knob;
  the step-up-signal rule itself needs a guard (for example "never step up into a provider that needs its own
  tool-call signatures mid-session").

Caveat: replay keeps the same tokens and the same engine inputs; it cannot know what the agent would have done
next on a different model.
