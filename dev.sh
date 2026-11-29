#!/usr/bin/env bash
# Starts PostgreSQL 18 (port 5434), FastAPI (:8000, auto-reload) and Vite (:5173).
set -e
ROOT="$(cd "$(dirname "$0")" && pwd)"
git -C "$ROOT" config core.hooksPath .githooks 2>/dev/null || true   # AI-attribution filter, see AGENTS.md
PGBIN=/opt/homebrew/opt/postgresql@18/bin
export PGPORT=5434 DATABASE_URL=postgresql://localhost:5434/cafe
"$PGBIN/pg_isready" -h localhost -p 5434 -q || "$PGBIN/pg_ctl" -D /opt/homebrew/var/postgresql@18 -o "-p 5434 -k /tmp" -l /tmp/pg18.log start
(cd "$ROOT/backend" && .venv/bin/uvicorn app.main:app --port 8000 --reload) &
BACK=$!
trap 'kill $BACK 2>/dev/null' EXIT INT TERM
cd "$ROOT/frontend" && npm run dev
