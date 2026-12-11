# Tuning set (committed before tuning)

Chosen from SWE-rebench windows older than the newest one (Harbor dataset `swe-rebench/swe-rebench-leaderboard`).
The same names are in `tasks/tuning.txt`, which the run script reads.

- swe-rebench/BerriAI__litellm-14715 (oracle check passed: reward 1.0)

Only one tuning task: every task needs a multi-GB Docker image and the free model keys allow few requests per day (KNOWN_GAPS 1 and 6).

## Tuning changes (made before the freeze, on the tuning task only)

| Policy | Change | Why (evidence) |
|---|---|---|
| 1.1.0 -> 1.2.0 | Task-text words only steer the first 3 calls; afterwards a quiet session is advice for tier 2 (confidence 0.65) | Run D-1 on BerriAI__litellm-14715: one "hard" word in the task text kept all 20 calls on tier 3, so the router behaved like configuration A |

Offline check of 1.2.0 on a quiet 10-call session (hard word in the task): with a 3,000-token prefix it moves to
tier 2 at call 3; with a 20,000-token warm prefix it stays on tier 3 because the switch would not pay back
within 4 calls (`no-switch-warm-cache`). Both are intended.
