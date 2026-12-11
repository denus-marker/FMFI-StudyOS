#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
[[ -x .venv/bin/python && -f frontend/dist/index.html ]] || { echo "Сначала выполните ./scripts/setup.sh"; exit 1; }
export OPEN_BROWSER="${OPEN_BROWSER:-true}"
cd backend
exec ../.venv/bin/python -m app.run
