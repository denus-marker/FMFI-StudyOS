#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
[[ -x .venv/bin/python && -d frontend/node_modules ]] || { echo "Сначала выполните ./scripts/setup.sh"; exit 1; }
# Process-level tests must serve the current build, including on a clean checkout.
(cd frontend && npm run build)
(cd backend && ../.venv/bin/ruff check . ../scripts/dev.py && ../.venv/bin/python -m pytest)
(cd frontend && npm test && npm run test:e2e)
