#!/usr/bin/env bash
# One command to run any configuration (A to F) through Harbor on a list of tasks.
#   scripts/run_config.sh <A|B|D|E|F> <tasks-file> [attempts]
# tasks-file: one SWE-rebench task name per line (see TUNING.md / HELDOUT.md).
# Needs OPENROUTER_API_KEY and GEMINI_API_KEY in your shell (never commit them).
# Free tiers are small (OpenRouter :free about 50 requests/day), so run few tasks at a time.
set -euo pipefail
CONFIG="$1"; TASKS="$2"; ATTEMPTS="${3:-1}"
cd "$(dirname "$0")/.."
export PYTHONPATH="$PWD${PYTHONPATH:+:$PYTHONPATH}"
DATASET="swe-rebench/swe-rebench-leaderboard"
PI_VERSION="1.9.0"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
OUT="runs/$CONFIG"
mkdir -p "$OUT"
INCLUDE=()
while read -r t; do [[ -z "$t" || "$t" == \#* ]] && continue; INCLUDE+=(-i "$t"); done < "$TASKS"
COMMON=(-d "$DATASET" "${INCLUDE[@]}" -k "$ATTEMPTS" -n 1 --environment-build-timeout-multiplier 4 --agent-setup-timeout-multiplier 4 --agent-timeout-multiplier 2 -o "$OUT" --job-name "${CONFIG}-${STAMP}")
ROUTED=(-a harbor_agent.routed_pi:RoutedPi -m openrouter/copper-auto --ak "version=$PI_VERSION"
        --ae "GEMINI_API_KEY=${GEMINI_API_KEY:?set GEMINI_API_KEY}"
        --ae "OPENROUTER_API_KEY=${OPENROUTER_API_KEY:?set OPENROUTER_API_KEY}" --ae "COPPER_TRACE_DIR=/logs/agent/copper"
        --ae "PI_OFFLINE=1")
case "$CONFIG" in
  A) harbor run "${COMMON[@]}" "${ROUTED[@]}" --ae COPPER_PIN_TIER=3 ;;   # pinned strongest model
  B) harbor run "${COMMON[@]}" "${ROUTED[@]}" --ae COPPER_PIN_TIER=1 ;;   # pinned cheapest model
  D) harbor run "${COMMON[@]}" "${ROUTED[@]}" --ae COPPER_ENGINE=rules ;; # router, engine 1
  E) harbor run "${COMMON[@]}" "${ROUTED[@]}" --ae COPPER_ENGINE=score ;; # router, engine 2
  F) harbor run "${COMMON[@]}" -a mini-swe-agent -m gemini/gemini-4-hydrogen --ae "GEMINI_API_KEY=${GEMINI_API_KEY:?set GEMINI_API_KEY}" ;; # A's model, other harness
  C) echo "C (pi-jev-router) is not run: Jev needs TypeSafe + OpenAI Codex access we do not have. See KNOWN_GAPS.md"; exit 1 ;;
  *) echo "unknown config $CONFIG"; exit 1 ;;
esac
python3 scripts/collect.py
