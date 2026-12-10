/** kitchen = chef. Managers / owners run the admin panel; couriers only see their own deliveries. */
export type Role = 'manager' | 'kitchen' | 'courier' | 'waiter' | 'customer'
export interface User { id: number; name: string; role: Role; locale?: 'uz' | 'ru' | 'en' | null; phone?: string | null; username?: string | null }
export type Channel = 'dine_in' | 'pickup' | 'delivery'
export type OrderStatus = 'pending' | 'accepted' | 'preparing' | 'ready' | 'out_for_delivery' | 'served' | 'cancelled'

/** {uz: {name, description}, ru: {...}} overrides; English lives in the base fields. */
export type Translations = Partial<Record<'uz' | 'ru', Partial<Record<'name' | 'description', string>>>>
export type Station = 'hot' | 'cold' | 'bar'
export interface Category { id: number; name: string; name_en?: string; translations?: Translations; station?: string | null; sort_order?: number; icon?: string | null }
export interface MenuItem {
  id: number; name: string; description: string | null; price: number
  category_id: number | null; image_url: string | null; available_portions: number; active: boolean
  allergens?: string[]; dietary?: string[]; prep_minutes?: number
  /** 1 = best seller over the last 30 days; absent when not in the top 12 */
  popular_rank?: number | null
}
/** Best sellers first (by sales rank); with no sales yet, dishes that have a photo. */
export function byPopularity(items: MenuItem[]): MenuItem[] {
  const ranked = items.filter(i => i.popular_rank).sort((a, b) => a.popular_rank! - b.popular_rank!)
  if (ranked.length) return ranked
  return [...items.filter(i => i.image_url), ...items.filter(i => !i.image_url)]
}
export interface MenuResponse { categories: Category[]; items: MenuItem[] }

export interface OrderLine { menu_id?: number; name: string; qty: number; unit_price: number; station?: string | null; prep_minutes?: number }
export interface Order {
  id: number
  table_no?: number | null
  status: OrderStatus
  channel?: Channel
  created_at: string
  accepted_at?: string | null
  served_at?: string | null
  ready_at?: string | null
  dispatched_at?: string | null
  items: OrderLine[]
  total: number
  paid?: boolean
  paid_at?: string | null
  delivery_code?: string | null
  payment_method?: 'cash' | 'card' | 'online_mock' | null
  note?: string | null
  customer_name?: string | null
  customer_phone?: string | null
  delivery_address?: string | null
  pickup_at?: string | null
  delivery_fee?: number
  discount?: number
  promo_code?: string | null
  estimated_ready_at?: string | null
  session_id?: number | null
  bill_requested?: boolean
  waiter_called?: string | null | boolean
  /** Delivery: who is bringing it (name + the number they registered with); null until a courier takes it. */
  courier?: { name: string; phone: string } | null
  courier_name?: string | null
}
export interface KitchenTable { table_no: number; session_id: number; bill_requested: boolean; waiter_called: string | boolean | null }
export interface KitchenQueue { pending: Order[]; queue: Order[]; preparing: Order[]; ready: Order[]; tables?: KitchenTable[] }
export type SessionStatus = 'open' | 'bill_requested' | 'closed'
export interface TableSession {
  id: number; table_no: number; status: SessionStatus; opened_at: string; closed_at: string | null
  waiter_called_at: string | null; bill_requested_at: string | null; label?: string
  orders: Order[]; total: number; unpaid_total: number; all_served: boolean; paid_now?: number; payment_method?: string | null
}
/** The waiter's app. A call is a guest asking for a waiter or for the bill, from one of the waiter's tables or a table nobody has taken. */
export interface WaiterCall { kind: 'waiter' | 'bill'; session_id: number; table_no: number; label: string; at: string; mine: boolean; total?: number }
export interface WaiterTable { table_no: number; label: string; mine: boolean; taken_by: string | null; session: TableSession | null }
export interface WaiterBoard { me: { id: number; name: string }; calls: WaiterCall[]; serve: Order[]; tables: WaiterTable[] }
export interface MyTab { table_no: number; label: string; session: TableSession | null }

export interface PlaceOrderBody {
  channel: Channel
  table_no?: number
  /** The table's QR code: required for guests ordering at a table. */
  table_token?: string
  location?: { lat: number; lon: number; accuracy?: number }
  payment?: 'online_mock'
  customer_name?: string
  customer_phone?: string
  delivery_address?: string
  pickup_at?: string | null
  items: { menu_id: number; qty: number }[]
  note: string
  promo_code?: string
}
export interface PlaceOrderResult { order_id: number; guest_token: string; delivery_code?: string | null; status: OrderStatus; total: number; channel?: Channel; delivery_fee?: number; discount?: number }

export type PromoKind = 'percent' | 'amount'
/** Result of checking a code against the cart (amounts in so'm). */
export interface PromoCheck { code: string; kind: PromoKind; value: number; min_order: number; discount: number }
export interface PromoCode {
  id: number; code: string; kind: PromoKind; value: number; min_order: number; max_uses: number | null
  starts_on: string | null; ends_on: string | null; channels: Channel[]; active: boolean; once_per_customer: boolean; created_at: string
  uses: number; discount_given: number
}
export type PromoInput = Omit<PromoCode, 'id' | 'created_at' | 'uses' | 'discount_given'>

export interface Ingredient {
  id: number; name: string; name_en?: string; translations?: Translations; unit: string; low_level: number
  on_hand: number; reserved: number; available: number; is_low: boolean
  purchase_unit?: string | null; purchase_unit_factor?: number; default_supplier_id?: number | null; default_supplier_name?: string | null; unit_cost?: number | null
}
export interface Batch { id: number; ingredient_id: number; ingredient_name?: string; received_qty: number; remaining_qty?: number; on_hand?: number; expires_on: string; received_at?: string; unit_cost?: number | null; po_id?: number | null }
export interface Movement { id: number; ingredient_id: number; ingredient_name?: string; batch_id?: number | null; on_hand_delta: number; reserved_delta: number; reason: string; note?: string | null; order_id?: number | null; created_at: string }
export interface RecipeLine { ingredient_id: number; qty: number }
export interface AdminMenuItem extends MenuItem { name_en?: string; description_en?: string; translations?: Translations; recipe?: RecipeLine[]; cost?: number; margin?: number; food_cost_pct?: number | null }
export interface DiningTable { table_no: number; label: string; qr_token: string }

export interface TopDish { name: string; qty: number; revenue: number }
export interface Summary { date?: string; revenue: number; orders: number; avg_ticket: number; top_dishes: TopDish[]; gross_profit?: number; food_cost_pct?: number | null }
export interface TopDishes { days: number; items: { id: number; name: string; price: number; image_url: string | null; qty: number; revenue: number }[] }
export interface DailySale { day: string; revenue: number; orders: number }
export interface HourSale { hour: number; revenue: number; orders: number; avg_revenue: number; avg_orders: number }
/** Sales per hour on one day; avg_* = average per hour over the avg_days days before it that had sales. */
export interface HourlySales { date: string; avg_days: number; hours: HourSale[] }

export interface HoursDay { open: string; close: string; closed?: boolean }
export type OpeningHours = Record<string, HoursDay>
export interface CafeSettings {
  name: string; address: string; phone: string
  opening_hours: OpeningHours
  delivery_fee: number; min_delivery_order: number; online_ordering_enabled: boolean
  /** Restaurant location for the table-order check (null = check off), radius in metres, pay-when-ordering at tables. */
  latitude?: number | null; longitude?: number | null; dine_in_radius_m?: number; dine_in_prepay?: boolean
  /** Online payment is a demo (no provider): when false the 'pay now' options are hidden and the server refuses them. */
  demo_payments?: boolean
}

export interface AiStatus { enabled: boolean; model: string }
/** A report file the assistant created (download from /api/ai/files/{id}). */
export interface AiFile { id: number; name: string; format: string; size: number }
export interface AiConversation { id: number; title: string; preview?: string | null; updated_at?: string }
export interface AiMessage { id: number; role: 'user' | 'assistant'; content: string; created_at?: string; files?: AiFile[] }
export interface AiConversationFull { id: number; title: string; messages: AiMessage[] }
export interface AiStreamHandlers {
  onTool?: (e: { name: string; label: string }) => void
  onDelta?: (text: string) => void
  onFile?: (f: AiFile) => void
  onDone?: (e: { message_id: number; title: string }) => void
  onError?: (detail: string) => void
}

export interface Supplier { id: number; name: string; phone: string | null; email: string | null; notes: string | null }
export type PoStatus = 'draft' | 'sent' | 'partially_received' | 'received' | 'cancelled'
export interface PurchaseOrder { id: number; supplier_id: number; supplier_name: string; status: PoStatus; created_at: string; expected_on: string | null; note: string | null; total_cost: number; line_count: number }
export interface PoLine { line_no: number; ingredient_id: number; ingredient_name: string; unit: string; purchase_unit: string | null; purchase_unit_factor: number; qty_purchase_units: number; unit_cost_per_purchase_unit: number; qty_received: number; line_total: number }
export interface PoDetail extends PurchaseOrder { lines: PoLine[] }
export interface PoLineInput { ingredient_id: number; qty_purchase_units: number; unit_cost_per_purchase_unit: number }
export interface FromSuggestions { created: PoDetail[]; skipped_no_supplier: string[]; skipped_already_ordered: string[] }
export interface CountLine { ingredient_id: number; ingredient_name: string; unit: string; expected_qty: number; counted_qty: number | null; variance: number | null; value: number | null }
export interface StockCountHead { id: number; status: 'open' | 'applied'; created_at: string; applied_at: string | null; created_by_name: string | null; line_count: number; counted_count: number }
export interface StockCount { id: number; status: 'open' | 'applied'; created_at: string; applied_at: string | null; created_by_name: string | null; lines: CountLine[]; shrink_value: number; surplus_value: number; total_variance_value: number }
export interface MarginItem { id: number; name: string; sold: number; revenue: number; cost_per_portion: number; cost: number; profit: number; food_cost_pct: number | null }
export interface Margins { days: number; since: string; revenue: number; cost: number; profit: number; food_cost_pct: number | null; items: MarginItem[] }
/** Cash in (served + paid sales) and cash out (costed stock receipts + operating expenses) per local day of one year. */
export interface MoneyDay { day: string; earned: number; spent: number; spent_stock: number; spent_expenses: number }
export interface MoneyCalendar {
  year: number; days: MoneyDay[]; earned: number; spent: number; spent_stock: number; spent_expenses: number; net: number; spent_pct: number | null
  /** Same stretch of the previous year (to today's date for the current year); compare_to null for a future year. */
  prev_earned: number; prev_spent: number; compare_to: string | null
  /** Yearly amounts from the monthly budgets (null = not set). */
  revenue_target: number | null; spend_budget: number | null
  uncosted_receipts: number
}
export type ExpenseCategory = 'rent' | 'salaries' | 'utilities' | 'supplies' | 'marketing' | 'maintenance' | 'taxes' | 'other'
export type BudgetLine = ExpenseCategory | 'stock' | 'revenue'
export type PaidFrom = 'till' | 'bank'
export interface PnlNumbers {
  orders: number; sales: number; discounts: number; delivery_fees: number; revenue: number; cogs: number; gross_profit: number
  food_cost_pct: number | null; waste: number; count_variance: number; expenses: Record<ExpenseCategory, number>; expenses_total: number
  net_profit: number; net_margin_pct: number | null
}
export interface Pnl extends PnlNumbers {
  from: string; to: string; prev_from: string; prev_to: string; months: number; prev: PnlNumbers
  budgets: Partial<Record<BudgetLine, number>>
  stock_purchases: number; stock_by_supplier: { supplier_id: number; name: string; amount: number }[]; cash_out: number
}
export interface Expense {
  id: number; spent_on: string; category: ExpenseCategory; amount: number; description: string; paid_from: PaidFrom
  supplier_id: number | null; supplier_name: string | null; template_id: number | null; created_at: string
}
export interface ExpenseInput { spent_on: string; category: ExpenseCategory; amount: number; description: string; paid_from: PaidFrom; supplier_id: number | null }
export interface RecurringCost {
  id: number; name: string; category: ExpenseCategory; amount: number; day_of_month: number; paid_from: PaidFrom
  starts_on: string; active: boolean; generated_through: string | null
}
export type RecurringInput = Omit<RecurringCost, 'id' | 'generated_through' | 'starts_on'> & { starts_on?: string | null }
export interface Budget { category: BudgetLine; monthly_amount: number | null }
export type PayMethod = 'cash' | 'card' | 'online_mock'
export interface Cashup {
  day: string; methods: { method: PayMethod; orders: number; amount: number }[]; total: number; orders: number
  discounts: number; delivery_fees: number
  till_expenses: { id: number; category: ExpenseCategory; amount: number; description: string }[]; till_total: number
  opening_float: number; expected_cash: number; counted_cash: number | null; variance: number | null
  note: string; counted_by: string | null; counted_at: string | null; unpaid_orders: number; unpaid_amount: number
}
export interface CashupDay { day: string; cash: number; card: number; online: number; total: number; till_total: number; expected_cash: number; counted_cash: number | null; variance: number | null }
export interface DiscountReport {
  days: number; since: string; total_discount: number; orders_with_code: number; orders: number; revenue: number; discount_pct: number | null
  items: { id: number; code: string; kind: 'percent' | 'amount'; value: number; uses: number; discount: number; revenue: number; avg_order: number }[]
}
export interface WasteReport { days: number; since: string; total_value: number; items: { ingredient_id: number; name: string; unit: string; qty: number; value: number }[] }
export interface Reorder { items: { menu_id: number; qty: number }[]; unavailable: { menu_id: number; name: string }[] }

export interface ChatMessage { id: number; sender: 'customer' | 'staff'; body: string; created_at: string; read: boolean }
export interface ChatThread { open: boolean; side: 'customer' | 'staff'; channel: Channel; messages: ChatMessage[] }

export type ComplaintCategory = 'not_delivered' | 'wrong_order' | 'missing_items' | 'late' | 'quality' | 'courier' | 'other'
export type ComplaintStatus = 'open' | 'in_progress' | 'resolved' | 'rejected'
export interface Complaint { id: number; category: ComplaintCategory; body: string; status: ComplaintStatus; admin_note: string; created_at: string; resolved_at: string | null }
export interface ComplaintRow extends Complaint { order_id: number; channel: Channel; table_no: number | null; customer_name: string | null; customer_phone: string | null; updated_at: string; chat_messages: number }
export interface OrderCardLite { id: number; channel: Channel; status: OrderStatus; table_no: number | null; created_at: string; customer_name: string | null; customer_phone: string | null; delivery_address: string | null; total: number; paid: boolean; items: OrderLine[] }
export interface ComplaintDetail extends Complaint { order_id: number; updated_at: string; order: OrderCardLite; messages: ChatMessage[] }
export interface ChatListItem { order_id: number; channel: Channel; status: OrderStatus; customer_name: string | null; customer_phone: string | null; messages: number; last_at: string; last_body: string; last_sender: 'customer' | 'staff' }
export interface ChatArchive { order: OrderCardLite; messages: ChatMessage[]; complaints: Complaint[] }
export interface Paged<T> { total: number; items: T[] }
export interface InteractionsSummary { open: number; in_progress: number; complaints: number; chats: number }

export type StaffRole = 'kitchen' | 'courier' | 'waiter' | 'manager'
export type StaffStatus = 'active' | 'pending' | 'blocked'
export interface StaffMember { id: number; name: string; username: string | null; email: string | null; phone: string | null; role: StaffRole; status: StaffStatus; delivered: number; active: number }
export interface StaffList { pending: number; items: StaffMember[] }
export interface CourierCard {
  id: number; status: OrderStatus; created_at: string; ready_at: string | null; served_at: string | null; total: number; paid: boolean; delivery_fee: number
  items: { name: string; qty: number }[]
  area?: string                                   // before the order is taken: just the neighbourhood
  approx?: LatLon | null                          // before: the guest's point rounded to ~1 km, for the trip length
  customer_name?: string | null; customer_phone?: string | null; address?: string; map_link?: string | null; note?: string; unread?: number   // after
  dest?: LatLon | null                            // after: the guest's exact map pin (null for typed-in addresses)
}
export interface LatLon { lat: number; lon: number }
export interface CourierCafe { name: string; address: string; phone: string; lat: number | null; lon: number | null }
export interface CourierBoard {
  me: { name: string; phone: string | null }; stats: { today: number; total: number; earned_today: number }; cafe: CourierCafe | null
  available: CourierCard[]; mine: CourierCard[]; history: CourierCard[]
}
export interface CourierPeriod { deliveries: number; earned: number; cash: number }
export interface CourierEarnings { periods: Record<'today' | 'week' | 'month' | 'all', CourierPeriod>; daily: { day: string; deliveries: number; earned: number }[] }
export interface KitchenStockRow { ingredient_id: number; name: string; unit: string; low_level: number; on_hand: number; reserved: number; available: number; expired_qty: number; is_low: boolean }
export interface ExpiringBatch { batch_id: number; ingredient_id: number; name: string; unit: string; on_hand: number; expires_on: string; expired: boolean }
export interface KitchenStock { ingredients: KitchenStockRow[]; expiring: ExpiringBatch[] }
