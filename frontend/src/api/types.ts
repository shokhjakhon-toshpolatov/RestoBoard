export type Role = 'manager' | 'kitchen' | 'customer'
export interface User { id: number; name: string; role: Role }
export type Channel = 'dine_in' | 'pickup' | 'delivery'
export type OrderStatus = 'pending' | 'accepted' | 'preparing' | 'ready' | 'out_for_delivery' | 'served' | 'cancelled'

export interface Category { id: number; name: string }
export interface MenuItem {
  id: number; name: string; description: string | null; price: number
  category_id: number | null; image_url: string | null; available_portions: number; active: boolean
}
export interface MenuResponse { categories: Category[]; items: MenuItem[] }

export interface OrderLine { name: string; qty: number; unit_price: number }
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
}
export interface KitchenQueue { pending: Order[]; queue: Order[]; preparing: Order[]; ready: Order[] }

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
  id: number; name: string; unit: string; low_level: number
  on_hand: number; reserved: number; available: number; is_low: boolean
}
export interface Batch { id: number; ingredient_id: number; ingredient_name?: string; received_qty: number; remaining_qty?: number; on_hand?: number; expires_on: string; received_at?: string }
export interface Movement { id: number; ingredient_id: number; ingredient_name?: string; batch_id?: number | null; on_hand_delta: number; reserved_delta: number; reason: string; note?: string | null; order_id?: number | null; created_at: string }
export interface RecipeLine { ingredient_id: number; qty: number }
export interface AdminMenuItem extends MenuItem { recipe?: RecipeLine[] }
export interface DiningTable { table_no: number; label: string; qr_token: string }

export interface TopDish { name: string; qty: number; revenue: number }
export interface Summary { date?: string; revenue: number; orders: number; avg_ticket: number; top_dishes: TopDish[] }
export interface DailySale { day: string; revenue: number; orders: number }

export interface HoursDay { open: string; close: string; closed?: boolean }
export type OpeningHours = Record<string, HoursDay>
export interface CafeSettings {
  name: string; address: string; phone: string
  opening_hours: OpeningHours
  delivery_fee: number; min_delivery_order: number; online_ordering_enabled: boolean
}

export interface AiStatus { enabled: boolean; model: string }
export interface AiConversation { id: number; title: string; preview?: string | null; updated_at?: string }
export interface AiMessage { id: number; role: 'user' | 'assistant'; content: string; created_at?: string }
export interface AiConversationFull { id: number; title: string; messages: AiMessage[] }
export interface AiStreamHandlers {
  onTool?: (e: { name: string; label: string }) => void
  onDelta?: (text: string) => void
  onDone?: (e: { message_id: number; title: string }) => void
  onError?: (detail: string) => void
}
