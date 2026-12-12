# Failures

Every failure of my plugin seen this week, every failure of the setup around it, and every incident from
PREDICTIONS.md that happened in my runs. Run folders are `runs/<config>/<job>/` on my laptop (not committed,
because Harbor stores the run settings there, including API keys); the router traces are committed in `traces/`.

| # | When / run | What happened | Evidence | Plugin or setup? | Matches interim incident |
|---|---|---|---|---|---|
| 1 | 11 Dec, run D-1, policy 1.1.0 | One "hard" word in the task text kept **all 20 calls on tier 3**: the rules engine read the task text on every call, so the router behaved like configuration A. | trace D-1: every decision `engine-rules`, "task text mentions hard work" | Plugin (policy) | none |
| 2 | 11 Dec, run D-1 | Gemini 4 Hydrogen answered 503 "high demand" twice; the router moved tier 3 to Gemini 3.8 Flash (`provider-fallback`) and logged why. This is the fallback working, but it means "tier 3" in this run was Flash. | trace D-1, decision 2 | Provider | none |
| 3 | 11 Dec, run D-1 | Gemini 3.8 Flash returned 429 "You exceeded your current quota" at call 19. The tier-3 fallback had no further fallback, so the agent stopped and the task failed (reward 0). | `pi.txt` errorMessage (429), trace D-1 last usage record `error` | Plugin gap + free quota | none |
| 4 | 10-11 Dec, setup | Harbor said "Docker daemon is not running": `docker info` takes 16 s on my laptop, Harbor waits 10 s. Patched to 60 s (KNOWN_GAPS 13). | terminal output | Setup | none |
| 5 | 11 Dec, oracle | First oracle run: `EnvironmentStartTimeoutError` after 41 min while downloading the task image. Second run with a 4x build time limit passed (reward 1.0, 7 min). | `runs/smoke/oracle-smoke2`, `oracle-smoke3` | Setup | none |
| 6 | 11 Dec, run D-0 | `AgentSetupTimeoutError`: installing Pi inside the task container took longer than Harbor allows. Fixed with `--agent-setup-timeout-multiplier 4`. | `runs/D/D-20261211T150428Z` | Setup | none |

| 7 | 12 Dec, held-out D, **all 5 tasks** | After 5-7 calls on Nemotron the router stepped up to tier 3 (`google/gemini-4-hydrogen`). Gemini refused the first call with **400 "Function call is missing a thought_signature"**: the earlier tool calls were made by Nemotron and carry no Gemini signature, so Gemini will not continue that conversation. The agent ended; reward 0 on all 5. | `traces/D/` (each held-out trace ends with the step-up decision and an `error` usage record); `pi.txt` errorMessage | **Plugin (design)**: switching *into* Gemini mid-session cannot work with Pi 1.9.0 | none |
| 8 | 11-12 Dec, held-out A | Gemini 4 Hydrogen free quota: 429 "You exceeded your current quota" after 15 calls on the first task and 1-2 calls on the others. No Flash fallback fired (the provider returned the quota error without a retry). | `pi.txt` errorMessage (429); A traces | Free quota (+ fallback only acts on retries) | none |
| 9 | 12 Dec, held-out B | OpenRouter free daily limit after 55 calls on copier (which still passed) and at call 2 on the other 4 tasks; the tier-1 fallback (Lightning) shares the same account limit, so it could not help. | B traces, `provider-fallback` records | Free quota | none |
| 10 | 11 Dec, held-out D job 1 | 3 trials failed before Pi started: `curl` of the nvm installer failed inside the container. Run again once; second run worked. | `runs/D/D-20261211T195747Z/*/result.json` exception message | Setup | none |
| 11 | 12 Dec afternoon, A retry on copier (2 jobs) | Both trials failed before Pi started, 0 LLM calls: job 1 `npm error ECONNRESET` while installing Pi; job 2 `git clone` of nvm cut off (`curl 92 HTTP/2 stream ... CANCEL`). Laptop network, not Gemini. Stopped after two tries. | `runs/A/A-20261212T115302Z/*/exception.txt`, `runs/A/A-20261212T121559Z/*/exception.txt` | Setup | none |
| 12 | 12 Dec 15:38 EAT, A retry 3 on copier | Ran 14 calls on Gemini 4 Hydrogen; then Hydrogen 503 x2 -> provider fallback to Gemini 3.8 Flash -> session ended, reward 0. Logs contain `thought_signature` errors (12 mentions) and the trace ends after the Flash call. Most likely the same signature problem as #7, now **between two Gemini models**: Flash does not accept tool calls signed by Hydrogen. One trial, so Medium confidence. | trace `runs/A/A-20261212T123810Z/*/agent/copper/decisions-*.jsonl` (rules retry-same-model, provider-fallback); `grep thought_signature` | Plugin (fallback design) + provider | floor/cache incidents: none; same class as #7 |


## What I changed because of them

- #1: policy 1.2.0 (before the freeze): task-text words only steer the first 3 calls (TUNING.md).
- #7: not changed (seen after the freeze). The fix: never step up **into** a Gemini tier in the middle of a session.
  Either keep every tier on providers that accept each other's history (OpenAI-style APIs), start on Gemini when a
  task may need it, or give Gemini a fresh context with a written summary (the sub-task level I did not build).
  This is the clearest thing I learned this week: a switch can lose more than the cache; it can lose the session.
- #3: not changed before the freeze. A better design gives the last fallback a step down to tier 2
  (a different provider) instead of stopping. Disclosed here, not fixed, because the freeze came first.

## Brier score

**Scored predictions (PREDICTIONS-final.md, Brier 0.224).** Three probabilities were committed on 12 Dec 2026
15:10:30 EAT (commit 47dd7a5), before the A retry trial started at 15:38 EAT, and scored afterwards:

| Forecast | p | Outcome | (p - o)^2 | Linked failure |
|---|---|---|---|---|
| A retry passes copier | 0.15 | 0 | 0.0225 | #12 (did not pass) |
| A retry ends by Google quota 429 | 0.70 | 0 | 0.4900 | #12: ended by Hydrogen 503 -> Flash fallback -> thought_signature, not quota. Biggest miss: I had not considered the fallback breaking the session |
| A retry makes more than 15 calls | 0.40 | 0 | 0.1600 | #12 (14 calls) |
| **Brier** | | | **0.224** | |

Failures #1-#11 and the held-out D/B results have **no prior prediction** (see below), so they cannot be linked to
one; I list them as unpredicted rather than write predictions after the fact.

### The Interim PREDICTIONS.md

**Not computable.** PREDICTIONS.md was committed with the Interim on 9 December but its probabilities were left
as "TO FILL", and the file must not be edited after that date. So that file has no predictions to score (the scored ones are above). What happened
to the three incidents, for the record:
- *Cache hit 0%*: happened in some trials (D fusesoc 0.0 over 5 calls; A pyinfra 0.0 over 2 calls), but those are
  very short sessions; long sessions cached well (B copier 0.91 over 57 calls). Not the interim incident's cause.
- *The floor that did not hold*: did not happen; no held-out run touched a floor path, and the offline injection
  test holds.
- *Estimates that drift*: see RESULTS.md "Estimates against reported usage".
