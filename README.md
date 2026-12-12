# TRP2 Week 1: The Routed Harness

A Pi plugin that routes each LLM call to a model tier for Copperline, with a policy a non-engineer can read,
priced switches, a decision record for every call, and a one-command off switch.

| Part | Where |
|---|---|
| Plugin (Pi extension) | `router/` (`index.ts`, `src/`, `policy.json`) |
| Harbor agent adapter | `harbor_agent/routed_pi.py` (Harbor's own `pi` agent + this extension) |
| Policy, in plain words | `POLICY.md` |
| Design (2 pages) | `DESIGN.md` |
| Run outputs / traces | `runs/<config>/`, `traces/<config>/` |
| Results, failures, claims, gaps, memo | `RESULTS.md`, `FAILURES.md`, `CLAIMS.md`, `KNOWN_GAPS.md`, `MEMO.md` |
| Policy replay | `REPLAY.md`, `scripts/replay.ts` |
| Task lists | `TUNING.md`, `HELDOUT.md` |
| Interim (Sim Hours world) and predictions | `interim/`, `PREDICTIONS.md` (Interim, blank) |
| **Scored predictions (Brier 0.224)** | `PREDICTIONS-final.md`, FAILURES.md "Brier score" |

## Pinned versions

- Pi: `@earendil-works/pi-coding-agent` **1.9.0**
- Harbor: **0.28.0** (`uv tool install harbor==0.28.0`), agent adapter: Harbor's built-in `pi` agent, extended in `harbor_agent/routed_pi.py`
- Dataset: `swe-rebench/swe-rebench-leaderboard` (Harbor registry)
- Node 22 for the offline tests

## Install (one command)

```bash
scripts/install.sh
```
Installs Harbor 0.28.0 and Pi 1.9.0, and links `router/` into Pi's global extension folder
(`~/.pi/agent/extensions/copper-router`). Inside Harbor runs, `RoutedPi` copies the same folder into the task container.

## Run any configuration (one command)

```bash
export OPENROUTER_API_KEY=...   # never commit keys
export GEMINI_API_KEY=...
scripts/run_config.sh <A|B|D|E|F> <tasks-file> [attempts]
# example: scripts/run_config.sh D tasks/tuning.txt 1
```

| Config | What runs |
|---|---|
| A | Pi pinned to tier 3 (`google/gemini-4-hydrogen`), via the router with `COPPER_PIN_TIER=3` |
| B | Pi pinned to tier 1 (`openrouter/nvidia/nemotron-3.5-super-vl:free`), `COPPER_PIN_TIER=1` |
| C | Not run (pi-jev-router needs Jev + OpenAI Codex access; see KNOWN_GAPS.md) |
| D | Router, engine 1 `rules` |
| E | Router, engine 2 `score` |
| F | A's model in Harbor's `mini-swe-agent` harness |

After runs: `python3 scripts/collect.py` (writes `runs/summary.csv`, `traces/`), then
`python3 scripts/results.py --set tuning` or `--set heldout`.

## Use it by hand in Pi

```bash
pi --model openrouter/copper-auto    # the router is a virtual model
/route                              # explain the latest decisions in plain words
/route off                          # switch routing off: Pi is pinned to the baseline model
/route on                           # back on
COPPER_ROUTER_OFF=1 pi ...          # or start with routing off
```
A receipt (model mix, cost, cache hit rate, estimated cost if pinned to A) is shown at the end of each task and
written to `.pi/copper-traces/receipt-<session>.json`.

## Tests (offline)

```bash
node --experimental-strip-types --test tests/policy.test.ts
```
Floors hold after the engine, the injection test on five tasks, step-up and step-down, off switch, and the
switch-price example from the brief.

## Credits

- Pi and its `examples/extensions/jev-router.ts` (MIT, Earendil): read for the virtual-model routing API.
  No code copied. **Everything in `router/`, `harbor_agent/`, `scripts/` and `tests/` is my own work**,
  written with an AI coding assistant and checked by me.
- Harbor (`harbor` 0.28.0): `RoutedPi` subclasses Harbor's `Pi` agent and adds only the extension upload.
