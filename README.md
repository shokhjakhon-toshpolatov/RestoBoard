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
Other env vars: `JWT_SECRET`, `APP_ENV`, `DEMO_PAYMENTS`, `COOKIE_SECURE`, `CORS_ORIGINS`, `SEED_PASSWORD`, `DB_POOL_MAX` (see *Security / production* below).

Demo sign-ins (password `Demo1234!` for every account): `owner`, `manager`, `cook1`-`cook4`, `waiter1`, `waiter2`, `courier1`-`courier5`. Waiting for approval: `waiter3`, `courier6`, `courier7`; blocked: `courier8`. Shop customer: `customer` (or `customer@cafe.local`).
QR tokens are in the `dining_tables` table / manager "Tables" page (e.g. table 1: `SELECT qr_token FROM dining_tables`).

## AI Cafe Assistant (optional)
Managers get a chat assistant (`/api/ai/*`) that answers questions about the business (sales, menu, stock, expiry, orders, finance,
team, complaints) and creates report files. It runs on **OpenRouter** (default model `qwen/qwen3.8-flash`). The key is configured
only on the server; there is no key screen in the app.

```bash
cd backend
cp .env.example .env          # .env is git-ignored
# set OPENROUTER_API_KEY=sk-or-...   (optional: AI_MODEL, AI_BASE_URL), then restart the backend
```
Without a key `/api/ai/status` returns `enabled: false` and message endpoints return 503.
Existing databases: `psql -d cafe -f backend/sql/migrations/012_ai_openrouter.sql`.

**Reports.** PDF, Excel (with charts), HTML and CSV in three design templates (`modern`, `classic`, `minimal`). Standard reports
(business overview, sales, menu performance, stock, profit and loss, operations; EN / RU / UZ) take every figure straight from the
database. Files are stored in `ai_files` and can be downloaded only by the manager who asked.

**Prompt injection.** No prompt makes a language model immune, so the protection is layered:
1. Capability limits: tools are fixed read-only queries; no network, no SQL from the model, no changes to business data. The only
   thing it can create is a report file in its own store (at most 4 per reply).
2. Text typed by other people (names, complaints) is cleaned before the model sees it: invisible characters removed, text that
   reads like instructions withheld, phone numbers and e-mails redacted from complaints; each tool result is fenced as data.
3. Output limits: links, images and HTML are stripped from replies (server and UI), HTML reports allow no scripts or external
   resources, spreadsheet cells can never be formulas.

Business data used to answer a question is sent to OpenRouter and the model provider. Staff phone numbers and e-mails are not.

## Run: production-style (one process on :8000)

```bash
cd frontend && npm install && npm run build      # -> frontend/dist
cd ../backend && .venv/bin/uvicorn app.main:app --port 8000
```
Open http://localhost:8000/ - FastAPI serves `/api/*` and `frontend/dist` (unknown non-API paths fall back to `index.html`).
If `frontend/dist` does not exist yet, the API still works and other paths return 404.

## Security / production

Set these in `backend/.env` (git-ignored) on a public server:

| Variable | Production value | Why |
|---|---|---|
| `APP_ENV` | `production` | Turns on the checks below, hides `/docs`, sends HSTS |
| `JWT_SECRET` | 48+ random chars (`python -c "import secrets;print(secrets.token_urlsafe(48))"`) | The app refuses to start without it. In development one is generated into `backend/.env` |
| `DEMO_PAYMENTS` | leave unset (off) | "Pay online" is a demo with no provider: when on, it marks orders paid without charging. Off in production by default |
| `COOKIE_SECURE` | on by default in production | Login cookie only over HTTPS. Serve the site over HTTPS |
| `CORS_ORIGINS` | usually empty (same origin) | Comma-separated extra origins allowed to call the API. A browser POST / PUT / PATCH / DELETE from any other origin is refused (CSRF guard) |
| `SEED_PASSWORD` | a strong password | Seeding refuses the demo password (`Demo1234!`) in production |

Existing databases: `psql -d cafe -f backend/sql/migrations/014_security.sql`, then `015_waiters.sql` (waiter role and table assignment) and `016_usernames.sql` (staff sign in with a username).
Behind a reverse proxy run uvicorn with `--proxy-headers --forwarded-allow-ips=<proxy ip>` so rate limits see real client IPs.
Rate limits are kept in memory per process; with several workers, add the same limits in the proxy.
The reverse proxy must pass the original `Host` (or `X-Forwarded-Host`): the CSRF guard compares it with the browser's `Origin`.

Sign-in (`/login`): a browser-session cookie that ends when the browser closes (token valid 12 h), or 7 days with "Keep me signed in". 8 wrong passwords lock an account for 15 minutes; the page shows a countdown. Staff who forget a password get a new one from a manager (Staff page), which signs them out everywhere.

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
