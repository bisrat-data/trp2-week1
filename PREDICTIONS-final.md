# Predictions for the A retry (written BEFORE the result; see git commit time)

Run: config A (pinned gemini-4-hydrogen, free quota), task copier-org__copier-2646, 12 Dec 2026 afternoon EAT.
Basis: the first A try stopped at 15 calls (Google 429); B needed 57 calls to pass copier.

| # | Event | Probability |
|---|---|---|
| 1 | The trial passes (reward 1) | 0.15 |
| 2 | The trial ends because of a Google quota error (429) | 0.70 |
| 3 | The trial makes more than 15 LLM calls | 0.40 |

Brier score is computed in RESULTS.md after the run, from runs/summary.csv and the trial's error.

## Outcome (added after the trial)

Attempts 1 and 2 failed in setup with 0 LLM calls (FAILURES.md 11); attempt 1 also ended about 27 s before this
file was pushed. Attempt 3 (job A-20261212T123810Z, started 15:38 EAT, after the commit) ran and is scored:

| # | Probability | Outcome | (p - outcome)^2 |
|---|---|---|---|
| 1 passes | 0.15 | 0 (reward 0) | 0.0225 |
| 2 ends by 429 | 0.70 | 0 (no 429; ended after Hydrogen 503 -> Flash fallback) | 0.4900 |
| 3 more than 15 calls | 0.40 | 0 (14 calls) | 0.1600 |
| **Brier** | | | **0.224** |
