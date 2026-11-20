# Design system — derived from design/reference-dashboard.png (user-approved, follow EXACTLY)

The user picked this reference and wants **every screen** to look like it. Previous UI is discarded.

## Overall feel
Light, airy, modern SaaS admin. Very light cool-grey app background, white cards with 1px light border and a very soft shadow, ~12px radius. One saturated blue accent. Generous whitespace, but the content is still data-rich. Real food photos.

## Tokens
- Font: **Plus Jakarta Sans** (Google Fonts) 400/500/600/700. Numbers use `font-variant-numeric: tabular-nums`.
- bg app `#F5F7FB`; surface `#FFFFFF`; surface-subtle `#F8FAFC`; table header `#F1F5FB`
- border `#E6EAF0`; border-strong `#D9DFE8`
- text `#0F172A`; text-secondary `#64748B`; text-muted `#94A3B8`
- primary `#2563EB` (hover `#1D4ED8`); primary-soft `#EAF1FF` (active nav bg, icon tiles); primary-text on soft `#1D4ED8`
- success `#16A34A` / soft `#E8F7EE`; danger `#EF4444` / soft `#FDECEC`; warning `#F59E0B` text `#C2410C` / soft `#FFF4E5` border `#FCD9A8`; info = primary
- radius: cards 12px, buttons/inputs 10px, pills 999px, icon tiles 10px, logo tile 10px
- shadow card: `0 1px 2px rgba(16,24,40,.04), 0 1px 3px rgba(16,24,40,.06)`; popover/tooltip: `0 8px 24px rgba(16,24,40,.12)`
- Type scale: page title 24/700; card title 17/600; KPI value 28/700; greeting 16/600; body 14/500; labels 13/500 secondary; section labels in sidebar 13/500 muted.
- Dark mode: optional; light is the priority.

## Layout shell (all staff screens: manager AND kitchen)
- **Sidebar** 260px, white, right border. Top: blue rounded-square logo tile with white icon + bold cafe name + small circular collapse button (chevron-left) — collapsing to icon-only rail works.
- Under logo: **branch/venue selector card** (bordered, 12px radius) with a small square food photo, tiny label "Cafe" muted and the cafe name bold, chevron-down.
- Nav grouped by section labels: **Overview** (Dashboard, Analytics/Reports), **Operations** (Orders [red count badge = active orders], Menu, Inventory [red badge = low stock count], Batches, Kitchen), **Channels** (Dine-in / QR Tables, Online orders), bottom: Settings, Help & Center, **Logout in red**.
- Nav item: 20px outline Lucide icon + 14/500 label, 40px tall, 10px radius; active = primary-soft bg + primary text + primary icon. Count badges: red circle 20px, white 11px bold number, right-aligned.
- **Top bar** (in content area, white, bottom border, 72px): left "Good morning, {name}!" (time-of-day aware); right: round bordered icon button with bell + red dot, avatar (initials circle if no photo) + name bold + role muted underneath, chevron-down → menu with Logout.
- Content padding 28px; page header row: title left, contextual alert banner/actions right.

## Components (match the reference)
- **Alert banner** (warning): warning-soft bg, warning border, round orange "!" icon, bold orange title ("5 ingredients are low in stock"), muted one-line subtitle, white bordered small button on right ("View inventory").
- **KPI card**: white card; top-left 40px primary-soft icon tile with blue outline icon; label 13 secondary; value 28/700; bottom-right **trend pill** (soft green with ↑ / soft red with ↓, 12/600). Variant for warning KPI: orange icon tile + orange value + small grey "View inventory" chip button top-right.
- **Chart card** "Sales performance": header with title, right side a bordered select ("Monthly/Weekly/Daily") + round refresh icon button. Below: big total (28/700) + green "↑ 12% since last week". Legend with small colored squares "This period / Last period". Smooth **monotone** curves (Recharts), blue line with light-blue gradient area fill, green comparison line, dashed vertical crosshair cursor, white tooltip card with shadow listing both values. Light dashed horizontal grid, muted axis labels, no axis lines.
- **Top selling list**: each row its own bordered rounded row: 48px **circular food photo**, name 15/600, muted "{price} · {n} sold". Full-width bordered "View all" button at the bottom.
- **Data table** in a card: card title left; right toolbar = search input with magnifier icon, bordered "Filter" button with filter icon, bordered "Sort by" button with arrows icon. Header row table-header bg, 13/500 secondary, checkbox column. Rows 56px, 14/500, hairline separators, row hover subtle. Order IDs like `ORD-10062`. Trailing kebab (⋯) menu per row.
- **Status pills**: pill with 1px border + soft bg + colored dot + label. Pending = amber, Completed/Served/Paid = green, In progress/Preparing/Accepted = blue, Ready = teal-ish green, Out for delivery = violet-free → use blue-cyan `#0891B2`, Cancelled = red.
- Buttons: primary = solid blue, white text, 10px radius, 40px; secondary = white + border; ghost; destructive = red text. Inputs 40px, border, 10px radius, focus ring `0 0 0 3px #DBE7FF`.
- Drawers/modals: white, 16px radius modals / right-side drawer 480px, header with title + close icon button.
- Empty states: centered muted icon in a soft tile + one line + action button. Skeleton loaders in surface-subtle.

## Kitchen screen
Same shell (sidebar can default collapsed). Columns New / Queue / Preparing / Ready as light-grey lanes with header (title + count pill). Tickets = white cards in the same style: `ORD-xxxx` bold, channel pill (Table 7 / Pickup 14:30 / Delivery), elapsed timer pill (neutral → amber >10m → red >20m), item list with qty bold, note in warning-soft box, full-width primary action button + secondary icon buttons.

## Customer pages (/order QR and /online)
Same visual language, mobile-first, no sidebar: white top header with logo tile + cafe name (+ table pill "Table 7" or Pickup/Delivery segmented toggle), search input, horizontally scrolling category chips (active = solid blue pill), dish cards with **real food photo** (rounded 12px, 4:3 or square on left in list), name 16/600, 2-line muted description, price bold, round blue "+" button / qty stepper. "Sold out" = greyed photo + grey pill. Sticky bottom cart bar = solid blue rounded bar "3 items · 84 000 so'm  View cart →". Checkout and tracker use the same cards; tracker = vertical stepper with blue completed steps and check icons.

## Login & entry
Centered white card on app bg, logo tile on top, inputs + full-width primary button. Entry page: simple cards linking to Online ordering, Table demo, Staff login — same card style.

## Imagery
Every dish needs a real photo. Download free-licence food photos (Unsplash `images.unsplash.com/photo-...?w=400&q=70` or Pexels) into `frontend/public/img/dishes/` and set `menu_items.image_url` to `/img/dishes/<file>.jpg` via the seed. Generated bulk dishes may reuse photos by category. Placeholder: soft grey tile with utensils icon.

## Money
UZS: `48 200 so'm` (space thousands). KPI values without suffix are fine when the label says so'm.

---
# ADDENDUM 2 — second references (user-approved)
Files: design/reference-chart.png, design/reference-ai-chat.png. The shell/tokens above (reference-dashboard.png) stay the base. From these new references adopt:

## Charts (reference-chart.png)
- Comparison charts = **two overlapping smooth area series** (monotone), each with a soft vertical gradient fill (~35% → 0% opacity), 2px stroke, and **small hollow circle markers** (white fill, colored stroke) on every data point. Series colors: Previous period `#7C83F7` (periwinkle), This period `#F47C7C` (coral). Dashed light grid both directions, muted axis numbers, legend top-right as "Previous Year ●  This Year ●" (label then dot).
- Use this style for Sales performance on the dashboard and on Reports (sales, orders by channel).
- **KPI mini bar sparkline**: KPI cards may show a small 7–10 bar blue (`#2563EB`) rounded-bar sparkline bottom-right (last 7–10 days), with the trend % + tiny trend arrow under the value (green up / red down). KPI title row = outline icon + label.

## AI Assistant page (reference-ai-chat.png) — new feature "Cafe Assistant"
Manager-only route /manage/assistant, sidebar item under Overview with a sparkle-free icon (use Lucide `bot` or `message-square-text`).
Layout = 3 columns inside the shell: main chat card (flex) + right "Chat history (n)" card 320px.
- Empty state: big centered title "Welcome to Cafe Assistant" (32/700), muted subtitle "Ask about sales, stock, expiring batches and orders.", 2×2 grid of **prompt cards** (bordered 12px, colored 32px icon tile — blue chart "Sales report", red "Low stock check", pink calendar "Expiring this week", green "Top dishes analysis" — and a "+" on the right); clicking sends that prompt.
- Above the composer: suggestion chips (pill, bordered): "Show me today's sales", "What should I reorder?", "Which dishes are sold out?".
- Composer: rounded 14px box with a **subtle multi-color gradient border** (blue→pink→green, 1.5px) — the ONLY gradient allowed in the app; textarea "Ask anything…", send icon button top-right, bottom row: "Attach" chip (disabled/tooltip "soon") and char counter "20/3,000" right.
- Messages: user = right-aligned soft-blue bubble; assistant = left, no bubble, plain text with markdown rendering (tables, lists, bold), small bot avatar tile; streaming text with caret; tool-activity line "Checking stock levels…" muted with spinner.
- Right panel: title "Chat history (7)" + trash icon (clear all, confirm modal); search input; "New chat" card with "+"; list of conversation cards (title truncated 1 line 14/600, preview 12 muted 1 line), active one has primary border; hover shows delete.
- If AI is disabled (no API key) show a clean inline notice card explaining ANTHROPIC_API_KEY must be set.

## AI API contract (/api/ai, manager only)
- GET /ai/status → {enabled: bool, model: string}
- GET /ai/conversations?q= → [{id,title,preview,updated_at}]
- POST /ai/conversations → {id,title}
- GET /ai/conversations/{id} → {id,title,messages:[{id,role:"user"|"assistant",content,created_at}]}
- DELETE /ai/conversations/{id}; DELETE /ai/conversations (all of current user's)
- POST /ai/conversations/{id}/messages {content} → **SSE** (text/event-stream) events: `tool` {name,label} (e.g. label "Checking stock levels"), `delta` {text}, `done` {message_id,title}, `error` {detail}. Title auto-set from first user message.

---
# ADDENDUM 3 — EateryIQ "premium" restyle (supersedes tokens above)
Font DM Sans (400/500 only, no bold). App bg #EEF1F8; sidebar + top bar are separate floating white panels (radius 20, 16px gaps). Text #2B2F3A. Active nav = solid #3B82F6 pill, white text. KPI cards = #F6F8FD fills (no border/shadow) grouped in one white panel, outline icon + label, trend as plain text, 3px blue bar sparkline. Top bar = section title 30/500 + muted greeting + bell; user card at the bottom of the sidebar. Borders/shadows removed in favour of fills. Kitchen has a beep + toast on new orders (header toggle).
