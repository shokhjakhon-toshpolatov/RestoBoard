# Cafe Order & Stock Management

QR dine-in + online (pickup/delivery) ordering, kitchen queue, FEFO stock with reservations, reports.
FastAPI + PostgreSQL 18 backend (`backend/`), React + Vite frontend (`frontend/`). See `SPEC.md` for the API contract.

## One-time setup

```bash
# PostgreSQL 18 (Homebrew)
brew services start postgresql@18            # or: pg_ctl -D /opt/homebrew/var/postgresql@18 start
export PATH="/opt/homebrew/opt/postgresql@18/bin:$PATH"
createdb cafe && createdb cafe_test

# Backend
cd backend
uv venv .venv --python 3.12
uv pip install -p .venv/bin/python -r requirements.txt
psql -d cafe -f sql/schema.sql
.venv/bin/python sql/seed.py              # 100 dishes / 200 ingredients / 1000 batches / 10000 orders (fixed seed)
.venv/bin/python sql/seed.py --small      # demo data only: 38 dishes, 61 ingredients, 30 days of orders
```

The database is chosen by `DATABASE_URL` (default `postgresql://localhost/cafe`). If your PostgreSQL does not listen on
5432, set e.g. `export PGPORT=5434` (libpq honours it) or `export DATABASE_URL=postgresql://localhost:5434/cafe`.
Other env vars: `JWT_SECRET` (set in production), `DB_POOL_MAX`.

Seed logins: `manager@cafe.local / manager123`, `kitchen@cafe.local / kitchen123`, `customer@cafe.local / customer123`.
QR tokens are in the `dining_tables` table / manager "Tables" page (e.g. table 1: `SELECT qr_token FROM dining_tables`).

## AI Cafe Assistant (optional)
Managers get a chat assistant (`/api/ai/*`) that answers questions about sales, stock, expiry and orders using read-only
tools over the cafe database. It uses the Claude API; without a key `/api/ai/status` returns `enabled: false` and message
endpoints return 503.

Easiest: open **Assistant** and press *Connect* (or Settings > AI assistant) and paste a key from
console.anthropic.com/settings/keys. It is verified with a free `models.list` call and stored server-side in
`cafe_settings.anthropic_api_key` (never returned in full; the API shows only `sk-ant-…ab12`). The `ANTHROPIC_API_KEY`
env var, if set, takes precedence. Existing DBs: `psql -d cafe -f backend/sql/migrations/003_ai_key.sql`.

```bash
cd backend
cp .env.example .env        # .env is git-ignored; paste your key after ANTHROPIC_API_KEY=
# or: export ANTHROPIC_API_KEY=sk-ant-...
```
`AI_MODEL` overrides the model (default `claude-sonnet-5-5`). On an existing database, create the chat tables with just the
AI block of `schema.sql` (re-running the whole file would wipe data): copy the section after "AI assistant chat history" into `psql -d cafe`.

## Run: production-style (one process on :8000)

```bash
cd frontend && npm install && npm run build      # -> frontend/dist
cd ../backend && .venv/bin/uvicorn app.main:app --port 8000
```
Open http://localhost:8000/ - FastAPI serves `/api/*` and `frontend/dist` (unknown non-API paths fall back to `index.html`).
If `frontend/dist` does not exist yet, the API still works and other paths return 404.

## Run: development (hot reload)

```bash
cd backend && .venv/bin/uvicorn app.main:app --reload --port 8000      # terminal 1
cd frontend && npm run dev                                             # terminal 2 -> http://localhost:5173 (proxies /api)
```
CORS allows `http://localhost:5173` with credentials.

## Tests and benchmark

```bash
cd backend
.venv/bin/python -m pytest -q            # uses database cafe_test (schema re-applied, data wiped each test)
.venv/bin/python bench/benchmark.py      # -> backend/bench/out/*.png, results_raw.csv, results_median.csv
.venv/bin/python bench/benchmark.py --quick
```
`TEST_DATABASE_URL` overrides the test database. Never point it at `cafe`: tests truncate all tables.

## Layout

```
backend/app/dsa/      MinHeap, LinkedQueue, Trie, FEFO allocation (own implementations, no heapq/deque/bisect)
backend/app/services/ stock.py (reserve/consume/release/waste/adjust, row locks), orders.py (lifecycle)
backend/app/routers/  auth, menu (+admin menu/tables/settings), orders, kitchen, stock, reports
backend/sql/          schema.sql, seed.py
backend/bench/        benchmark.py
backend/tests/        pytest suite
```
