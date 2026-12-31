#!/usr/bin/env bash
# Track E is done when this says DONE.   tracks/trackE/check.sh
set -uo pipefail
cd "$(dirname "$0")/../.."
if [ ! -f mock/atlas_mock.py ]; then
  echo "Track 0 isn't here yet. Merge its pull request, then run: git fetch && git merge origin/main"
  exit 2
fi
failed=0
step() { echo; echo "== $1"; shift; "$@" || { failed=1; echo "^^ not yet"; }; }

cd satellite
step "Lint" uv run ruff check .
step "Format" uv run ruff format --check .
step "Wake word models" uv run python -m atlas_satellite.fetch_models
step "Hearing" uv run pytest -q tests/test_hearing.py
step "Conversations" uv run pytest -q tests/test_turns.py
step "Settings, doctor and service" uv run pytest -q tests/test_setup.py
cd ..
step "Only Track E's files changed" python3 tools/check_ownership.py trackE

echo
if [ "$failed" = 0 ]; then echo "DONE: Track E is ready to merge. On the Pi, also run: uv run pytest -m live -s"; else echo "NOT DONE YET: fix the first step marked 'not yet'."; fi
exit "$failed"
