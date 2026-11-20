# Cafe Order & Stock Management — Build Spec

Source: DSA + Database proposals (docx in repo root). Course project (CAU Tashkent), 2 students.
Stack: Python 3.12+ / FastAPI, PostgreSQL 18 (local Homebrew `psql` available). Frontend: **React 18 + Vite + TypeScript** (react-router, TanStack Query, lucide-react; plain CSS modules or a single tokens.css — no Tailwind/shadcn default look, no UI kits that impose their own style). Dev: Vite on :5173 proxies /api → :8000. Prod: `npm run build` → frontend/dist, which FastAPI serves at "/" with SPA fallback to index.html for non-/api paths.

## Layout
```
backend/
  app/main.py            FastAPI app; serves /api/* and static frontend from ../frontend
  app/db.py              psycopg 3 pool, DATABASE_URL env (default postgresql://localhost/cafe)
  app/auth.py            bcrypt/argon2 password hash, JWT in httpOnly cookie, role deps
  app/routers/*.py       menu, orders, kitchen, stock, reports, auth
  app/dsa/heap.py        own MinHeap keyed (expires_on, batch_id)   — NO heapq
  app/dsa/queue.py       own LinkedQueue (enqueue/dequeue/peek/len/iter) — NO deque
  app/dsa/trie.py        own Trie: insert(name, id), prefix(p) -> ids, case-insensitive, remove
  app/services/stock.py  reserve / release / consume / waste using heap for FEFO batch selection
  sql/schema.sql         tables, constraints, indexes, views (stock_balance, daily_sales, available_portions)
  sql/seed.py            fixed seed: 100 dishes, 200 ingredients, 1000 batches, 10000 orders (+ realistic demo menu at top)
  bench/benchmark.py     heap vs linear scan, 1k/5k/10k batches, 5 seeds, median, plots to bench/out/*.png (matplotlib)
  tests/                 pytest: DSA units vs sorted()/startswith(), FIFO, edge cases; API integration incl. concurrent last-portion test
  requirements.txt
frontend/
  index.html             landing / role chooser
  order/                 customer: /order/?table=7 (QR target)
  kitchen/               kitchen board
  manage/                manager: dashboard, menu+recipes, ingredients, batches, waste, reports, tables/QR codes
  assets/css, assets/js, assets/img
README.md                how to run (createdb cafe; psql -f schema; python seed; uvicorn)
```

## Schema (improve on proposal where sensible)
Keep proposal's tables, plus: `categories` (menu grouping), `menu_items.description`, `menu_items.category_id`, `menu_items.image_url` (nullable), `dining_tables(table_no PK, label, qr_token U)`, `orders.note`, `orders.accepted_at/served_at`, `orders.guest_token` (customers order anonymously via QR — don't force customer login; `orders.user_id` nullable). Payment: `orders.paid` + `paid_at`, `payment_method CHECK IN (cash, card)`.
StockMovements ledger as in proposal (on_hand_delta, reserved_delta, reason). Balance = received_qty + SUM(on_hand_delta); reserved = SUM(reserved_delta). Enforce 0 <= reserved <= on_hand inside a transaction with `SELECT ... FOR UPDATE` on the ingredient's batches. Expired batches unusable.

## Order lifecycle
pending (customer placed) → accepted (kitchen; RESERVES stock FEFO via heap; fails with 409 if insufficient) → preparing (CONSUMES reserved) → ready → served → (paid). Cancel allowed from pending/accepted (accepted releases reservation). Kitchen queue = LinkedQueue of accepted order IDs, rebuilt from DB at startup, kept in sync.

## API contract (JSON, prefix /api) — both agents must follow exactly
Auth: `POST /auth/login {email,password}` → sets cookie, returns `{user:{id,name,role}}`; `POST /auth/logout`; `GET /auth/me`.
Public/customer:
- `GET /menu?q=prefix` → `{categories:[{id,name}], items:[{id,name,description,price,category_id,image_url,available_portions,active}]}` (q uses Trie)
- `GET /tables/{qr_token}` → `{table_no,label}`
- `POST /orders {table_no, items:[{menu_id,qty}], note}` → `{order_id, guest_token, status, total}`
- `GET /orders/{id}?token=guest_token` → `{id,table_no,status,created_at,accepted_at,items:[{name,qty,unit_price}],total,paid}`
- `POST /orders/{id}/cancel?token=` (only pending)
Kitchen (role kitchen|manager):
- `GET /kitchen/queue` → `{pending:[order...], queue:[order... FIFO], preparing:[...], ready:[...]}`
- `POST /kitchen/orders/{id}/accept` | `/start` (dequeues head; must be head of queue) | `/ready` | `/served` | `/cancel`
- `GET /kitchen/events` SSE stream (or clients poll /kitchen/queue every 3s — SSE optional)
Manager:
- CRUD `/admin/menu`, `/admin/menu/{id}/recipe` (PUT list of {ingredient_id,qty}), `/admin/categories`
- CRUD `/admin/ingredients`; `GET /admin/ingredients` returns on_hand, reserved, available, low_level, is_low
- `GET/POST /admin/batches` (ingredient_id, received_qty, expires_on); `GET /admin/batches?expiring_days=3`
- `POST /admin/waste {batch_id, qty, note}`; `POST /admin/adjust`
- `GET /admin/movements?ingredient_id=&limit=`
- `POST /admin/orders/{id}/pay {method}`
- Reports: `GET /reports/summary?date=` (revenue, orders, avg ticket, top dishes), `/reports/daily_sales?from=&to=`, `/reports/low_stock`, `/reports/expiring?days=3`
- `GET /admin/tables`, `POST /admin/tables` (generates qr_token; frontend renders QR via a CDN lib)
Errors: `{detail: "message"}` with proper status codes.
Seed users: manager@cafe.local / manager123, kitchen@cafe.local / kitchen123.

## ADDENDUM — Online ordering (pickup & delivery)
Besides QR dine-in, customers can order online from outside the cafe.
- Schema: `orders.channel CHECK IN (dine_in, pickup, delivery)`; `table_no` nullable (required only for dine_in — CHECK). New nullable columns: `customer_name`, `customer_phone`, `delivery_address`, `pickup_at TIMESTAMPTZ` (scheduled time, null = ASAP), `delivery_fee NUMERIC(12,2) DEFAULT 0`. Online orders: name+phone required; delivery requires address. Optional customer accounts: role `customer` may register/login and see order history, but guest checkout must work.
- Settings table `cafe_settings` (single row): name, address, phone, opening hours JSON, delivery_fee, min_delivery_order, online_ordering_enabled.
- Lifecycle adds statuses: after `ready` → `out_for_delivery` (delivery only) → `served` (= completed/picked up/delivered). Status CHECK updated accordingly.
- Payment for online: `pay_on_pickup` (cash/card) — real online payment remains an extension; add `payment_method` value `online_mock` with a mock "pay now" step.
API additions:
- `POST /orders` accepts `{channel, table_no?, customer_name?, customer_phone?, delivery_address?, pickup_at?, items, note}`; returns also `channel`, `delivery_fee`, `total`.
- `GET /orders/{id}` returns channel, customer fields, pickup_at, delivery_fee.
- `GET /settings` (public), `PUT /admin/settings`.
- `POST /auth/register {name,email,password}` (role customer); `GET /me/orders`.
- Kitchen `POST /kitchen/orders/{id}/dispatch` (ready → out_for_delivery); `/served` works from ready or out_for_delivery.
- `GET /kitchen/queue` orders include `channel`, `customer_name`, `pickup_at`.
Frontend: `/online/` = public online ordering site (cafe header with hours/address, pickup/delivery toggle, same menu component as /order/, checkout form with name/phone/address/time slot, order tracking page, optional login/register + "My orders"). Kitchen tickets show a channel tag (Table 7 / Pickup 14:30 / Delivery). Manager Orders page filters by channel; Settings page for cafe info, hours, delivery fee, toggle online ordering. index.html links to Online ordering.

## Design direction — READ THIS, it's the main complaint
The user explicitly hates "AI-looking" design. Banned: purple/indigo→pink gradients, glassmorphism, glowing blobs, emoji as icons, gradient text, every card with a big soft drop-shadow and 16px+ radius, "✨", hero sections with generic taglines, centered-everything layouts, Inter-on-white-with-one-violet-accent default look.
Reference what real product teams ship (study via web-fetch: refero.design, mobbin.com, godly.website, saaspo.com, land-book.com, siteinspire.com; and real products): **Linear, Vercel dashboard, Stripe Dashboard, Square/Toast POS, Shopify Polaris admin, Attio, Height**. For the customer menu: real restaurant ordering pages (e.g. Sunday app, Toast online ordering, Uber Eats store page, Wolt venue page) and printed-menu typography.
Concrete rules:
- Manager/kitchen: dense, calm, information-first. Neutral warm-grey palette, ONE restrained accent (e.g. deep green or burnt orange — not violet), status colors muted. 13–14px base UI text, tabular numerals for money/qty, 1px hairline borders instead of shadows, radius 6–8px max, left sidebar nav, tables with real column alignment, keyboard shortcuts in kitchen view. Light + dark mode via CSS variables.
- Kitchen board: Kanban-ish columns (New / Queue / Preparing / Ready), large legible tickets readable from 2m, elapsed-time timers that turn amber/red, ticket looks like a kitchen ticket (monospace order number, item qty bold).
- Customer menu (mobile-first): feels like a nice cafe's own menu, not a SaaS. Editorial serif for dish names (e.g. Fraunces / Newsreader / Instrument Serif via Google Fonts) + clean sans for UI, sticky category tabs, search with instant prefix results, bottom sticky cart bar, unavailable dishes greyed with "Sold out", order status tracker page with clear step progression.
- Use a real icon set (Lucide via CDN) — no emoji.
- Copy: plain and specific ("Table 7", "3 items · 84 000 so'm"). Currency UZS (so'm), formatted with spaces.
