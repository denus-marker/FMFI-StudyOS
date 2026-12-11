#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
PYTHON_BIN="${PYTHON_BIN:-python3.12}"
command -v "$PYTHON_BIN" >/dev/null || { echo "Установите Python 3.12 (brew install python@3.12)."; exit 1; }
"$PYTHON_BIN" -c 'import sys; sys.exit(sys.version_info < (3, 12))' || { echo "Нужен Python 3.12 или новее; проверенная версия — 3.12."; exit 1; }
command -v npm >/dev/null || { echo "Установите Node.js 22.12+ LTS."; exit 1; }
node -e 'const [major,minor]=process.versions.node.split(".").map(Number); if (major<22 || (major===22 && minor<12)) process.exit(1)' || { echo "Нужен Node.js 22.12+ LTS."; exit 1; }
[[ -d .venv ]] || "$PYTHON_BIN" -m venv .venv
[[ -x .venv/bin/python ]] || { echo "Повреждена .venv. Переименуйте её и повторите setup.sh."; exit 1; }
.venv/bin/python -c 'import sys; sys.exit(sys.version_info < (3, 12))' || { echo "В .venv устаревший Python. Переименуйте .venv и повторите setup.sh с Python 3.12."; exit 1; }
.venv/bin/python -m pip install -r backend/requirements.lock
(cd frontend && npm ci && npm run build)
(cd backend && ../.venv/bin/python -m alembic upgrade head)
echo "Готово. Запуск: ./scripts/start.sh"
