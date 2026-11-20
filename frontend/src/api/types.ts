export type Role = 'manager' | 'kitchen' | 'customer'
export interface User { id: number; name: string; role: Role; locale?: 'uz' | 'ru' | 'en' | null }
export type Channel = 'dine_in' | 'pickup' | 'delivery'
export type OrderStatus = 'pending' | 'accepted' | 'preparing' | 'ready' | 'out_for_delivery' | 'served' | 'cancelled'

/** {uz: {name, description}, ru: {...}} overrides; English lives in the base fields. */
export type Translations = Partial<Record<'uz' | 'ru', Partial<Record<'name' | 'description', string>>>>
export type Station = 'hot' | 'cold' | 'bar'
export interface Category { id: number; name: string; name_en?: string; translations?: Translations; station?: string | null; sort_order?: number }
export interface MenuItem {
  id: number; name: string; description: string | null; price: number
  category_id: number | null; image_url: string | null; available_portions: number; active: boolean
  allergens?: string[]; dietary?: string[]; prep_minutes?: number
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
  items: OrderLine[]
  total: number
  paid?: boolean
  paid_at?: string | null
  payment_method?: 'cash' | 'card' | 'online_mock' | null
  note?: string | null
  customer_name?: string | null
  customer_phone?: string | null
  delivery_address?: string | null
  pickup_at?: string | null
  delivery_fee?: number
  estimated_ready_at?: string | null
  session_id?: number | null
  bill_requested?: boolean
  waiter_called?: string | null | boolean
}
export interface KitchenTable { table_no: number; session_id: number; bill_requested: boolean; waiter_called: string | boolean | null }
export interface KitchenQueue { pending: Order[]; queue: Order[]; preparing: Order[]; ready: Order[]; tables?: KitchenTable[] }
export type SessionStatus = 'open' | 'bill_requested' | 'closed'
export interface TableSession {
  id: number; table_no: number; status: SessionStatus; opened_at: string; closed_at: string | null
  waiter_called_at: string | null; bill_requested_at: string | null; label?: string
  orders: Order[]; total: number; unpaid_total: number; all_served: boolean; paid_now?: number; payment_method?: string | null
}
export interface MyTab { table_no: number; label: string; session: TableSession | null }

export interface PlaceOrderBody {
  channel: Channel
  table_no?: number
  customer_name?: string
  customer_phone?: string
  delivery_address?: string
  pickup_at?: string | null
  items: { menu_id: number; qty: number }[]
  note: string
}
export interface PlaceOrderResult { order_id: number; guest_token: string; status: OrderStatus; total: number; channel?: Channel; delivery_fee?: number }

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
export interface DailySale { day: string; revenue: number; orders: number }

export interface HoursDay { open: string; close: string; closed?: boolean }
export type OpeningHours = Record<string, HoursDay>
export interface CafeSettings {
  name: string; address: string; phone: string
  opening_hours: OpeningHours
  delivery_fee: number; min_delivery_order: number; online_ordering_enabled: boolean
}

export interface AiStatus { enabled: boolean; model: string; source: 'env' | 'app' | null; key_hint: string | null }
export interface AiConversation { id: number; title: string; preview?: string | null; updated_at?: string }
export interface AiMessage { id: number; role: 'user' | 'assistant'; content: string; created_at?: string }
export interface AiConversationFull { id: number; title: string; messages: AiMessage[] }
export interface AiStreamHandlers {
  onTool?: (e: { name: string; label: string }) => void
  onDelta?: (text: string) => void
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
export interface WasteReport { days: number; since: string; total_value: number; items: { ingredient_id: number; name: string; unit: string; qty: number; value: number }[] }
export interface Reorder { items: { menu_id: number; qty: number }[]; unavailable: { menu_id: number; name: string }[] }
