#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
[[ -x .venv/bin/python && -d frontend/node_modules ]] || { echo "Сначала выполните ./scripts/setup.sh"; exit 1; }
exec .venv/bin/python scripts/dev.py
