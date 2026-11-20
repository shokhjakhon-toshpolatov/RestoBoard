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


## ADDENDUM 3 — Operations
All paths are under `/api`. Money = UZS numbers, quantities = numbers in the ingredient's BASE unit (g / ml / piece) unless a field says "purchase units". Timestamps ISO-8601. Errors `{detail}` (404 missing, 409 business rule, 422 validation). Schema: `sql/schema.sql`; apply to an existing DB with `sql/migrations/002_ops.sql`.

### 1. Kitchen flexibility + stations
- The kitchen queue stays FIFO (LinkedQueue, `queue` array order = suggested priority) but ANY accepted order may be started.
- `POST /kitchen/orders/{id}/start` → the usual kitchen order object plus `"skipped_ahead": 2` (number of older accepted orders still waiting; 0 = it was the head). UI: when `skipped_ahead > 0` show a confirm/warning before calling. 409 if the order is not `accepted`.
- Categories get `station` (null or lowercase slug e.g. `"hot" | "cold" | "bar"`): `GET/POST/PUT /admin/categories` bodies/results `{id, name, sort_order, station}`; `GET /menu` categories `[{id, name, station}]`.
- Every order item (kitchen, public order, admin order payloads) is now `{menu_id, name, qty, unit_price, station, prep_minutes}`.

### 2. Table tabs (dine-in)
A dine-in order is attached to the table's running session (auto-created by the first order). Session `status`: `open | bill_requested | closed`. A new order on a `bill_requested` tab puts it back to `open`.
Session object: `{id, table_no, status, opened_at, closed_at, waiter_called_at, bill_requested_at}`; `waiter_called_at` null = nobody calling.
Customer (QR token, no login):
- `GET /tables/{qr_token}/session` → `{table_no, label, session: null | {…session, orders:[public order objects incl. cancelled], total, unpaid_total, all_served}}` (`total` excludes cancelled).
- `POST /tables/{qr_token}/request-bill` → same shape (409 if no open tab). Idempotent.
- `POST /tables/{qr_token}/call-waiter` → same shape (creates a tab if none). 404 for unknown token.
Staff (kitchen or manager):
- `GET /admin/table-sessions?status=active|open|bill_requested|closed` (default `active` = open + bill_requested) → `[{…session, label, orders:[…], total, unpaid_total, all_served}]`.
- `POST /admin/table-sessions/{id}/pay {"method":"cash"|"card"}` → closed session with `paid_now`, `payment_method`, orders all `paid:true`. 409 listing order ids if any non-cancelled order is not `served`, or session already closed.
- `POST /admin/table-sessions/{id}/ack-waiter` → session object with `waiter_called_at:null`.
- Flags: `GET /kitchen/queue` and `GET /admin/orders` orders carry `session_id, bill_requested, waiter_called` (false/null for non-dine-in). `GET /kitchen/queue` also returns `"tables": [{table_no, session_id, bill_requested, waiter_called}]` for every running tab (use it to show waiter/bill alerts even with no active order).

### 3. Suppliers, purchase orders, stock counts, units
- Supplier `{id, name, phone, email, notes}`: `GET/POST /admin/suppliers`, `GET/PUT/DELETE /admin/suppliers/{id}` (name unique → 409; delete 409 if it has POs). Manager only.
- Ingredients: body of `POST/PUT /admin/ingredients` gains `purchase_unit` (string|null, e.g. `"kg"`), `purchase_unit_factor` (>0, base units per purchase unit, e.g. 1000), `default_supplier_id` (int|null). Result gains `purchase_unit, purchase_unit_factor, default_supplier_id, default_supplier_name, unit_cost` (current cost per BASE unit or null).
- Batches: `POST /admin/batches` accepts optional `unit_cost` (per base unit); batch objects gain `unit_cost, po_id`.
- Purchase order: `{id, supplier_id, supplier_name, status: draft|sent|partially_received|received|cancelled, created_at, expected_on, note, total_cost, line_count}`; detail adds `lines:[{line_no, ingredient_id, ingredient_name, unit, purchase_unit, purchase_unit_factor, qty_purchase_units, unit_cost_per_purchase_unit, qty_received, line_total}]`.
  - `GET /admin/purchase-orders?status=&supplier_id=` → list (head fields). `GET /admin/purchase-orders/{id}` → detail.
  - `POST /admin/purchase-orders {supplier_id, expected_on?, note?, lines:[{ingredient_id, qty_purchase_units, unit_cost_per_purchase_unit}]}` → detail (draft).
  - `PUT /admin/purchase-orders/{id}` draft only; any of `{supplier_id, expected_on, note, lines}` (lines replace all). `DELETE` draft/cancelled only.
  - `POST …/{id}/send` (draft→sent, needs ≥1 line), `POST …/{id}/cancel` (draft|sent).
  - `POST /admin/purchase-orders/from-suggestions {history_days?:14, lead_days?:3}` (body optional) → `{created:[detail…], skipped_no_supplier:[names], skipped_already_ordered:[names]}`. Suggestion for each LOW-stock ingredient = avg daily consumption over history_days × lead_days − available (base units); if ≤0, refill to 2×low_level; rounded up to whole purchase units; one draft per default supplier; ingredients already on an open PO are skipped.
  - `POST /admin/purchase-orders/{id}/receive {lines:[{line_no, qty_received, expires_on, unit_cost_per_purchase_unit?}]}` → detail. `qty_received` is in PURCHASE units; creates one StockBatch per line: `received_qty = qty × factor`, `unit_cost = cost_per_purchase_unit / factor`, `po_id` set (receipts are batches — no separate ledger row). Allowed in `sent|partially_received`; cumulative > ordered → 409. Status becomes `partially_received` until all lines are complete, then `received`.
- Stock counts: `{id, status: open|applied, created_at, applied_at, created_by_name, lines:[{ingredient_id, ingredient_name, unit, expected_qty, counted_qty, variance, value}], shrink_value, surplus_value, total_variance_value}`.
  - `GET /admin/stock-counts` → `[{id,status,created_at,applied_at,created_by_name,line_count,counted_count}]`; `GET /admin/stock-counts/{id}` → full.
  - `POST /admin/stock-counts {ingredient_ids?:[…]}` → snapshots usable on-hand as `expected_qty` (all ingredients when omitted); `counted_qty` null.
  - `PUT /admin/stock-counts/{id}/lines {lines:[{ingredient_id, counted_qty|null}]}` (open only) → full.
  - `POST /admin/stock-counts/{id}/apply` → full, `status:"applied"`. For each counted line, delta = counted − on-hand at that moment: decreases create `adjust` movements FEFO (earliest-expiring batch first, unreserved stock only → 409 if it would cut into reserved stock), increases go to the newest usable batch. `variance` (negative = shrinkage) and `value` (variance × weighted-avg unit cost) are reported per line; `shrink_value` is the sum of negative values, `surplus_value` of positive ones. Before apply, `variance = counted − expected`.

### 4. Costing & margins
- Ingredient cost = weighted average `unit_cost` of usable batches with stock (fallback: last known batch cost). Dish cost = Σ recipe qty × ingredient cost (unknown costs count 0).
- `GET /admin/menu` items gain `cost`, `margin` (price − cost), `food_cost_pct` (cost/price×100, 1 decimal, null if price 0).
- `GET /reports/margins?days=30` → `{days, since, revenue, cost, profit, food_cost_pct, items:[{id, name, sold, revenue, cost_per_portion, cost, profit, food_cost_pct}]}` (served+paid orders; ordered by profit desc; cost uses CURRENT plate cost).
- `GET /reports/summary` gains `gross_profit` (items revenue − cost of sold portions; delivery fees excluded) and `food_cost_pct`.
- `GET /reports/waste?days=30` → `{days, since, total_value, items:[{ingredient_id, name, unit, qty, value}]}` (value from the batch cost).
- AI Cafe Assistant tools `get_margins {days?, limit?}` and `get_waste {days?}` added.

### 5. Customer menu info
- `menu_items` / `/menu` items / admin menu items gain `allergens` (subset of gluten, dairy, nuts, egg, soy, fish, shellfish, sesame), `dietary` (subset of vegetarian, vegan, spicy, halal), `prep_minutes` (1–240, default 10). `POST/PUT /admin/menu` accept the same three fields.
- Order objects (`POST /orders` result, `GET /orders/{id}`, `/me/orders`, kitchen queue) include `estimated_ready_at`: (accepted_at, or now if not yet accepted) + max `prep_minutes` of its items + (orders ahead × 3 min). Orders ahead = queue position when accepted; whole queue + older pending orders when pending; 0 when preparing. `null` once ready/served/cancelled.
- `GET /me/orders` and `GET /orders/{id}` items include `menu_id` (enough for "order again").
- `POST /orders/{id}/reorder?token=` (guest token or owner/staff login) → `{items:[{menu_id, qty}], unavailable:[{menu_id, name}]}`; `items` is a ready cart containing only currently active dishes with portions left (qty capped to portions available).

## AI key management (migration `003_ai_key.sql`, column `cafe_settings.anthropic_api_key TEXT NULL`)
Key resolution: env `ANTHROPIC_API_KEY`, else the DB value. All endpoints manager-only; the full key is never returned or logged.
- `GET /ai/status` -> `{enabled, model, source: "env"|"app"|null, key_hint: "sk-ant-…ab12"|null}`.
- `PUT /ai/key {api_key}` -> must start with `sk-ant-`; verified with a token-free `models.list(limit=1)` call. 400 `{detail}` if malformed, rejected (401/403) or Anthropic is unreachable. On success stores it and returns the status object.
- `DELETE /ai/key` -> clears the DB key (an env key is unaffected) and returns the status object.
- `POST /ai/conversations/{id}/messages` still returns 503 while no key is configured.
