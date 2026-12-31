#!/usr/bin/env bash
# Builds the page and copies it to the server. A failed build publishes nothing.
#   ATLAS_SSH (abhi@abhi-home)   ATLAS_UI_PATH (atlas/ui)
set -euo pipefail
cd "$(dirname "$0")"
npm run build
rsync -az --delete dist/ "${ATLAS_SSH:-abhi@abhi-home}:${ATLAS_UI_PATH:-atlas/ui}/"
