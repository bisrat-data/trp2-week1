# Memo to Copperline's VP of Engineering

**Recommendation: TO FILL (one sentence, the one the results support).**

- What routing saves: TO FILL (cost per passed task vs pinned, with uncertainty).
- What it costs in failed tasks: TO FILL (pass-rate difference vs pinned, 95% CI; smallest drop we could detect).
- What an engineer sees: the footer shows the routed model; `/route` explains the last decisions in plain words;
  a receipt at the end of each task shows the model mix, cost, cache hit rate and the estimated cost of staying
  on the strong model.
- How to turn it off: type `/route off` (or start Pi with `COPPER_ROUTER_OFF=1`); Pi is pinned to one model.
- Sensitive code (payments, auth, billing) always runs on the strongest model; this held in our injection test.
