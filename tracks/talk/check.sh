#!/usr/bin/env bash
# The talk button is done when this says DONE.   tracks/talk/check.sh
set -uo pipefail
cd "$(dirname "$0")/../.."
failed=0
step() { echo; echo "== $1"; shift; "$@" || { failed=1; echo "^^ not yet"; }; }

[ -d ui/node_modules ] || (cd ui && npm ci)
cd ui
step "Types" npm run typecheck
step "Sentences, API client and the rest" npm test
step "The page, on a desktop and a phone" npx playwright test
cd ..

echo
if [ "$failed" = 0 ]; then echo "DONE: the talk button is ready to merge."; else echo "NOT DONE YET: fix the first step marked 'not yet'."; fi
exit "$failed"
