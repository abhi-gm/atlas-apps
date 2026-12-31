#!/usr/bin/env bash
# The contract and the fake server are written in atlas-server and copied here.
#
#   tools/sync-contract.sh           copy the newest ones from ../atlas-server
#   tools/sync-contract.sh --check   only say whether they're the same
set -euo pipefail
cd "$(dirname "$0")/.."
SERVER="${ATLAS_SERVER_REPO:-../atlas-server}"
[ -d "$SERVER/mock" ] || { echo "No atlas-server at $SERVER. Set ATLAS_SERVER_REPO to its folder."; exit 2; }
different=0
for file in docs/api-contract.md mock/atlas_mock.py tools/check_ownership.py; do
  if cmp -s "$SERVER/$file" "$file"; then echo "same     $file"; continue; fi
  different=1
  if [ "${1:-}" = "--check" ]; then echo "DIFFERS  $file"; else cp "$SERVER/$file" "$file"; echo "copied   $file"; fi
done
if [ "${1:-}" = "--check" ]; then exit "$different"; fi
