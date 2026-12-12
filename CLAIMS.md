# Claims

| # | Claim | Confidence | Evidence (file and lines) |
|---|---|---|---|
| 1 | Floors hold after the engine: no engine answer or task text can route a call that touched a sensitive path below tier 3. | High | `router/src/policy.ts` (floor applied last); `tests/policy.test.ts` injection test, 5 tasks x 2 engines |
| 2 | Every routed call has a decision record, and every answered call has a usage record with provider-reported tokens. | Medium (tuning run: 20 decisions, 20 usage records; held-out D adds 33 calls; not checked line by line for every trial) | `router/index.ts` route() and message_end; `traces/D/` |
| 2b | A model change made by the router takes effect at the next LLM call. | Medium (one run, one switch) | DESIGN.md "Mid-run model change finding"; `traces/D/` decision 2 |
| 3 | On the held-out set the router (D) passed 0/5. Every D trial ended at its first call after a step-up into Gemini (400 missing thought_signature). Switching into Gemini mid-session breaks the session. | High (5 of 5, same error) | RESULTS.md per-task table; FAILURES.md #7; `traces/D/` |
| 4 | No pass-rate comparison against A can be made: all 5 A trials were quota-limited. With 5 tasks the smallest detectable drop is about half of all tasks; I make no "no loss" claim. | High | RESULTS.md "Paired comparison" and "Smallest drop" |
| 5 | The cheapest model alone (B) solved one held-out task (copier-2646) in 57 calls at $0.064 list price; the same tokens at Claude Opus 5.5 list prices would cost about $1.37 (estimate). | Medium (one task) | RESULTS.md B row; `runs/summary.csv` |
| 6 | The router's pre-call cost estimate is usually too low: median real (list) cost was 1.74x the estimate over 44 calls (range 0.16x to 8.75x). The only switch call checked was within 10% (0.90). | Medium for "too low" (44 calls); Low for switch accuracy (1 call) | RESULTS.md "Estimates against reported usage"; `scripts/estimates.py traces/D` |
| 7 | Raising `min_engine_confidence` to 0.75 would not have prevented the switches into Gemini: replay changed 1 of 51 decisions, because the step-ups came from the step-up-signal rule, which that setting does not gate. My prediction (5 changes) was wrong. | High for the replay result (deterministic); it says nothing about what the agent would have done next | REPLAY.md; `router/src/policy.ts` (hold-low-confidence vs step-up-signal) |
