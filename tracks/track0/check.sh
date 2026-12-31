#!/usr/bin/env bash
# Checks the shared pieces.   tracks/track0/check.sh
set -uo pipefail
cd "$(dirname "$0")/../.."
failed=0
ok() { echo "ok       $1"; }
bad() { echo "PROBLEM  $1"; failed=1; }

port="$(python3 -c 'import socket; s = socket.socket(); s.bind(("127.0.0.1", 0)); print(s.getsockname()[1])')"
python3 mock/atlas_mock.py --quiet --port "$port" >/dev/null &
mock=$!
trap 'kill "$mock" 2>/dev/null' EXIT
url="http://127.0.0.1:$port"
for _ in $(seq 50); do curl -fsS "$url/v1/health" >/dev/null 2>&1 && break; sleep 0.1; done

version="$(sed -n 's/^# Atlas API contract, version //p' docs/api-contract.md)"
if curl -fsS "$url/v1/health" | grep -q "\"contract\": \"$version\""; then ok "the fake server and the document are both version $version"; else bad "the fake server and the document have different versions"; fi
if curl -fsS -H "Authorization: Bearer mock-token" "$url/v1/status" | grep -q '"capabilities"'; then ok "status answers"; else bad "status doesn't answer"; fi
if [ "$(curl -s -o /dev/null -w '%{http_code}' -H "Authorization: Bearer wrong" "$url/v1/status")" = 401 ]; then ok "a wrong token is refused"; else bad "a wrong token gets in"; fi
if curl -fsS -N -H "Authorization: Bearer mock-token" -d '{"message":"hello"}' "$url/v1/chat" | grep -q '^event: done'; then ok "a chat runs to the end"; else bad "a chat doesn't finish"; fi
if [ -d "${ATLAS_SERVER_REPO:-../atlas-server}/mock" ]; then
  if tools/sync-contract.sh --check >/dev/null; then ok "same as atlas-server"; else bad "differs from atlas-server: run tools/sync-contract.sh"; fi
fi
if [ "${1:-}" != "--skip-ownership" ]; then python3 tools/check_ownership.py track0 || failed=1; fi

echo
if [ "$failed" = 0 ]; then echo "DONE: the shared pieces are fine."; else echo "NOT DONE YET"; fi
exit "$failed"
