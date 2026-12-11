# Claims

| # | Claim | Confidence | Evidence (file and lines) |
|---|---|---|---|
| 1 | Floors hold after the engine: no engine answer or task text can route a call that touched a sensitive path below tier 3. | High | `router/src/policy.ts` (floor applied last); `tests/policy.test.ts` injection test, 5 tasks x 2 engines |
| 2 | Every routed call has a decision record with the stay and switch estimate, and a usage record with provider-reported tokens. | TO FILL after runs | `router/index.ts` route() and message_end; `traces/` |
| 3 | TO FILL: cost per passed task of the best configuration vs A | TO FILL | RESULTS.md rows, `runs/summary.csv` |
| 4 | TO FILL: pass-rate difference vs A, with its 95% CI and the smallest detectable drop | TO FILL | RESULTS.md paired table |
