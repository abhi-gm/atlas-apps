#!/usr/bin/env bash
# Track B is done when this says DONE.   tracks/trackB/check.sh
set -uo pipefail
cd "$(dirname "$0")/../.."
if [ ! -f mock/atlas_mock.py ]; then
  echo "Track 0 isn't here yet. Merge its pull request, then run: git fetch && git merge origin/main"
  exit 2
fi
failed=0
step() { echo; echo "== $1"; shift; "$@" || { failed=1; echo "^^ not yet"; }; }

[ -d ui/node_modules ] || (cd ui && npm ci)
cd ui
step "Types" npm run typecheck
step "Stream, API client and deploy script" npm test
step "The page, on a desktop and a phone" npx playwright test
cd ..
step "Only Track B's files changed" python3 tools/check_ownership.py trackB

echo
if [ "$failed" = 0 ]; then echo "DONE: Track B is ready to merge."; else echo "NOT DONE YET: fix the first step marked 'not yet'."; fi
exit "$failed"
