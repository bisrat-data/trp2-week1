# Known gaps

Disclosed before grading. Each gap says what is missing and what it means for my results.

1. **Few runs.** I had one 8 GB laptop and free-tier API keys only (no paid keys this month). The brief expects
   about 20 tuning tasks with A and the best configuration run 3 times each. My actual counts are in RESULTS.md.
   With so few paired tasks, the smallest pass-rate drop I could detect is large (stated in RESULTS.md),
   so I make no "no loss" claim.
2. **Configuration C not run.** pi-jev-router needs Jev (TypeSafe) and an OpenAI Codex login, which I do not have.
3. **No sub-task routing level.** Only routing between LLM calls within a session is built. Sub-tasks handed to a
   fresh context with a written spec are not implemented (brief requirement 4).
4. **Neither engine uses an LLM.** Engine 2 (`score`) is a hand-set logistic score, not trained on my traces.
5. **Cache lifetime is assumed.** OpenRouter and Google cache implicitly and do not publish a fixed lifetime;
   I assume 300 seconds. The cache-warm flag in each estimate can be wrong; the reported cached tokens in the
   usage records show what really happened.
6. **Free tiers.** Requests may be rate-limited (errors and retries count in wall-clock time), and free
   OpenRouter models allow only about 50 requests a day, which limits how many tasks I could run. Free models
   may log prompts for training. Costs are list prices (the free Nemotron models are priced at their paid
   OpenRouter entry); I paid $0. Runs where the provider fallback fired are counted in RESULTS.md.
   NVIDIA's own free API was not used: account phone verification did not work for me.
11. **Tier 3 vs tier 2 price gap is under 3 times on input** (2.5x input, 3.1x output). Tier 3 vs tier 1 is
    10x / 16x. These were the best free models available to me.
12. **Configuration F's model name** (`gemini/gemini-4-hydrogen` in mini-swe-agent) depends on LiteLLM knowing
    that model; not checked before the runs.
7. **Repriced costs are estimates.** "Repriced at Claude Opus 5.5" bills the same tokens at that model's list
   prices. A real Opus run would use a different number of tokens.
8. **Configuration A runs through the router with routing pinned** (`COPPER_PIN_TIER=3`), not plain Pi, so all
   configurations log usage the same way. The plugin still loads and adds a few milliseconds per call.
9. **Effort is fixed per tier** (`low` or `medium`). I did not test whether changing effort keeps the cache.
10. **Floors check paths the agent touches**, not the final diff. A change to a sensitive file made only
    through a command that does not name the path would not trigger the floor.
13. **Harbor's Docker check was patched on my laptop.** Harbor 0.28.0 gives up if `docker info` takes more than
    10 seconds; on my 8 GB laptop it takes about 16 seconds, so Harbor wrongly said Docker was off. I raised that
    wait (two `timeout=10` values in `harbor/environments/docker/docker.py`) to 60 seconds. Nothing about how tasks
    run or are scored changed. `scripts/install.sh` applies the same patch.
14. **No Brier score.** My PREDICTIONS.md (Interim) was committed with its probabilities left as "TO FILL", so
    there is nothing to score (FAILURES.md). A new prediction for an A retry
    was committed on 12 Dec 15:10:30 EAT (PREDICTIONS-final.md) and scored after the trial: Brier 0.224 on 3
    forecasts, one trial (RESULTS.md). Too small to judge calibration.
15. **The last fallback stops instead of stepping down.** When tier 3's fallback (Gemini 3.8 Flash) also hits its
    quota, the run ends (FAILURES.md #3). Seen before the freeze, not fixed.
16. **Switching into Gemini mid-session breaks the session** (FAILURES.md #7): all 5 held-out D trials ended this
    way. Found after the freeze, not fixed. The A retry (FAILURES #12) suggests the provider fallback Hydrogen ->
    Flash breaks the same way, so the tier-3 fallback is unsafe too. Fix for next time: on a mid-session model change
    into a Gemini model, drop or re-send tool history without foreign signatures, or never fall back across models
    mid-session (retry the same model instead).
17. **No clean baseline.** 4 of 5 held-out A trials were quota-limited and the fifth (copier retry) ended at the Hydrogen -> Flash fallback; 4 of 5 B trials were quota-limited (RESULTS.md). One
    attempt per task, no repeats.
18. **Cost estimate is often too low.** The pre-call estimate guesses output as the session's average so far (500
    tokens at the start). Against reported usage the median call cost 1.74x its estimate (range 0.16x to 8.75x, 44
    calls; RESULTS "Estimates against reported usage"). Only 1 switch call could be checked (ratio 0.90). Not fixed
    because the plugin is frozen.
19. **Latency target is reported, not enforced.** POLICY.md sets 30 s per LLM call. The router never uses latency
    in a decision. Observed median call time: ~1 s on Nemotron (B), ~3-3.7 s where Gemini was used (A, D); see
    RESULTS "Required figures per configuration".
