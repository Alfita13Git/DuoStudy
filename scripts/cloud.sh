#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."

case "$@" in
  setup)
    python3.12 -m venv backend/.venv
    backend/.venv/bin/python -m pip install -r backend/requirements.lock
    npm --prefix frontend ci
    ;;
  check)
    (cd backend && .venv/bin/python -m pytest -q -s)
    npm --prefix frontend run build
    node scripts/roadmap/build.mjs
    ;;
  *)
    echo "Uso: bash scripts/cloud.sh {setup|check}" >&2
    exit 2
    ;;
esac
