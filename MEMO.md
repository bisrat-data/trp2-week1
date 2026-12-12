# Memo to Copperline's VP of Engineering

**Recommendation: do not turn this router on yet. Keep engineers on one model per session until the router never
switches into Gemini mid-session, then test again on at least 20 tasks with paid or higher-quota keys.**

- **What routing saves:** not shown. My router passed 0 of 5 held-out tasks, and the strong-model baseline could
  not be measured because the free quota stopped it. One data point: the cheapest model alone solved 1 of 5 tasks at
  $0.064 at list prices (the same tokens on Claude Opus 5.5 would be about $1.37, an estimate).
- **What it costs in failed tasks:** on these 5 tasks, everything. Each routed task stopped when the router moved
  up to Gemini: Gemini refuses to continue a conversation whose earlier steps were made by another model. With 5
  tasks, any drop smaller than about half the tasks would be invisible, so even a fixed router needs a bigger test.
- **What an engineer sees:** the footer shows the routed model; `/route` explains the last decisions in plain
  words; a receipt at the end of each task shows the model mix, cost, cache hit rate and the estimated cost of
  staying on the strong model.
- **How to turn it off:** type `/route off` (or start Pi with `COPPER_ROUTER_OFF=1`); Pi is pinned to one model.
- **Sensitive code** (payments, auth, billing) always runs on the strongest model; this held in the injection test.
