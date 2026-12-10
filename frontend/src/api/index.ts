import { api, translateError } from './client'
import { currentLang, t as tr } from '../i18n'
import type * as T from './types'

export * from './types'
export { ApiError, translateError } from './client'

/** Remember (per browser) that a login happened, so logged-out visitors never fire a failing /auth/me. */
export const hasSessionHint = () => { try { return localStorage.getItem('has-session') === '1' } catch { return false } }
export const setSessionHint = (on: boolean) => { try { if (on) localStorage.setItem('has-session', '1'); else localStorage.removeItem('has-session') } catch { /* ignore */ } }

export const Auth = {
  login: (login: string, password: string, remember = false) => api.post<{ user: T.User }>('/auth/login', { login, password, remember }).then(r => { setSessionHint(true); return r }),
  registerWaiter: (b: { name: string; phone?: string; username: string; password: string }) => api.post<{ status: 'pending' }>('/auth/register-waiter', { ...b, locale: currentLang() }),
  registerCourier: (b: { name: string; phone: string; username: string; password: string }) => api.post<{ status: 'pending' }>('/auth/register-courier', { ...b, locale: currentLang() }),
  register: (name: string, email: string, password: string) => api.post<{ user: T.User }>('/auth/register', { name, email, password, locale: currentLang() }).then(r => { setSessionHint(true); return r }),
  logout: () => api.post<unknown>('/auth/logout').finally(() => setSessionHint(false)),
  setLocale: (locale: string) => api.put<{ user: T.User }>('/auth/locale', { locale }),
  me: () => api.get<{ user: T.User }>('/auth/me'),
  myOrders: () => api.get<T.Order[]>('/me/orders'),
  reorder: (id: number, token?: string) => api.post<T.Reorder>(`/orders/${id}/reorder`, {}, { token }),
}
export const Public = {
  menu: (q?: string) => api.get<T.MenuResponse>('/menu', { q }),
  table: (token: string) => api.get<{ table_no: number; label: string }>(`/tables/${encodeURIComponent(token)}`),
  settings: () => api.get<T.CafeSettings>('/settings'),
  placeOrder: (b: T.PlaceOrderBody) => api.post<T.PlaceOrderResult>('/orders', b),
  order: (id: number, token: string) => api.get<T.Order>(`/orders/${id}`, { token }),
  tab: (token: string) => api.get<T.MyTab>(`/tables/${encodeURIComponent(token)}/session`),
  requestBill: (token: string) => api.post<T.MyTab>(`/tables/${encodeURIComponent(token)}/request-bill`),
  callWaiter: (token: string) => api.post<T.MyTab>(`/tables/${encodeURIComponent(token)}/call-waiter`),
  cancel: (id: number, token: string) => api.post<unknown>(`/orders/${id}/cancel`, {}, { token }),
  payMock: (id: number, token: string) => api.post<unknown>(`/orders/${id}/pay_mock`, {}, { token }),
  checkPromo: (b: { code: string; channel: T.Channel; items: { menu_id: number; qty: number }[] }) => api.post<T.PromoCheck>('/promo/check', b),
}
/** Order chat. The guest passes the order token; staff (kitchen / manager) are recognised by their login cookie. */
export const Chat = {
  list: (id: number, token?: string) => api.get<T.ChatThread>(`/orders/${id}/messages`, { token }),
  unread: (id: number, token?: string) => api.get<{ unread: number }>(`/orders/${id}/messages/unread`, { token }),
  send: (id: number, body: string, token?: string) => api.post<T.ChatMessage>(`/orders/${id}/messages`, { body }, { token }),
  staffUnread: () => api.get<Record<string, number>>('/chats/unread'),
}
/** Guest complaints about an order (order token). */
export const Complaints = {
  mine: (id: number, token?: string) => api.get<T.Complaint[]>(`/orders/${id}/complaints`, { token }),
  file: (id: number, b: { category: T.ComplaintCategory; body: string }, token?: string) => api.post<T.Complaint>(`/orders/${id}/complaints`, b, { token }),
}
/** Owner-only: complaints inbox + archive of order chats. */
export const Interactions = {
  summary: () => api.get<T.InteractionsSummary>('/admin/interactions/summary'),
  complaints: (q: { status?: string; q?: string; sort?: 'asc' | 'desc'; limit?: number; offset?: number }) => api.get<T.Paged<T.ComplaintRow>>('/admin/interactions/complaints', q),
  complaint: (id: number) => api.get<T.ComplaintDetail>(`/admin/interactions/complaints/${id}`),
  update: (id: number, b: { status?: T.ComplaintStatus; admin_note?: string }) => api.patch<T.Complaint>(`/admin/interactions/complaints/${id}`, b),
  chats: (q: { q?: string; sort?: 'asc' | 'desc'; limit?: number; offset?: number }) => api.get<T.Paged<T.ChatListItem>>('/admin/interactions/chats', q),
  chat: (orderId: number) => api.get<T.ChatArchive>(`/admin/interactions/chats/${orderId}`),
}
/** Courier app: the courier's own board and the delivery steps. */
export const Waiter = {
  board: () => api.get<T.WaiterBoard>('/waiter/board'),
  take: (table: number) => api.post<unknown>(`/waiter/tables/${table}/take`),
  release: (table: number) => api.post<unknown>(`/waiter/tables/${table}/release`),
  ack: (session: number) => api.post<unknown>(`/waiter/calls/${session}/ack`),
  pay: (session: number, method: 'cash' | 'card') => api.post<T.TableSession>(`/waiter/sessions/${session}/pay`, { method }),
  served: (order: number) => api.post<unknown>(`/waiter/orders/${order}/served`),
}
export const Courier = {
  board: () => api.get<T.CourierBoard>('/courier/orders'),
  earnings: (days: number) => api.get<T.CourierEarnings>('/courier/earnings', { days }),
  claim: (id: number) => api.post<unknown>(`/courier/orders/${id}/claim`),
  release: (id: number) => api.post<unknown>(`/courier/orders/${id}/release`),
  pickup: (id: number) => api.post<unknown>(`/courier/orders/${id}/pickup`),
  deliver: (id: number, code = '') => api.post<unknown>(`/courier/orders/${id}/deliver`, { code }),
  setPhone: (phone: string) => api.put<{ phone: string }>('/courier/me', { phone }),
}
/** Owner-only: staff accounts (chefs, couriers, managers). */
export const Staff = {
  list: (q: { role?: string; status?: string; q?: string }) => api.get<T.StaffList>('/admin/staff', q),
  pending: () => api.get<{ pending: number }>('/admin/staff/pending'),
  create: (b: { name: string; username: string; phone?: string; role: T.StaffRole; password: string }) => api.post<T.StaffMember>('/admin/staff', b),
  update: (id: number, b: { name?: string; phone?: string; role?: T.StaffRole; status?: T.StaffStatus; password?: string }) => api.patch<T.StaffMember>(`/admin/staff/${id}`, b),
}
export const Kitchen = {
  queue: () => api.get<T.KitchenQueue>('/kitchen/queue'),
  stock: () => api.get<T.KitchenStock>('/kitchen/stock'),
  act: (id: number, action: 'accept' | 'start' | 'ready' | 'dispatch' | 'served' | 'cancel') =>
    api.post<unknown>(`/kitchen/orders/${id}/${action}`),
}
export const Admin = {
  promos: () => api.get<T.PromoCode[]>('/admin/promos'),
  savePromo: (id: number | null, b: T.PromoInput) => id ? api.put<T.PromoCode>(`/admin/promos/${id}`, b) : api.post<T.PromoCode>('/admin/promos', b),
  deletePromo: (id: number) => api.del<unknown>(`/admin/promos/${id}`),
  orders: (q?: { channel?: string; status?: string; date_from?: string; date_to?: string; limit?: number }) => api.get<T.Order[]>('/admin/orders', q),
  pay: (id: number, method: 'cash' | 'card') => api.post<unknown>(`/admin/orders/${id}/pay`, { method }),
  menu: () => api.get<T.AdminMenuItem[]>('/admin/menu'),
  saveMenu: (id: number | null, b: Partial<T.AdminMenuItem>) => id ? api.put<T.AdminMenuItem>(`/admin/menu/${id}`, b) : api.post<T.AdminMenuItem>('/admin/menu', b),
  deleteMenu: (id: number) => api.del<unknown>(`/admin/menu/${id}`),
  setMenuActive: (id: number, active: boolean) => api.patch<{ id: number; active: boolean }>(`/admin/menu/${id}/active`, { active }),
  uploadImage: (file: File) => api.upload<{ url: string }>('/admin/upload-image', file),
  recipe: (id: number) => api.get<T.RecipeLine[]>(`/admin/menu/${id}/recipe`),
  saveRecipe: (id: number, lines: T.RecipeLine[]) => api.put<unknown>(`/admin/menu/${id}/recipe`, lines),
  categories: () => api.get<T.Category[]>('/admin/categories'),
  createCategory: (b: { name: string; sort_order?: number; station?: string | null; icon?: string | null; translations?: T.Translations }) => api.post<T.Category>('/admin/categories', b),
  deleteCategory: (id: number) => api.del<unknown>(`/admin/categories/${id}`),
  saveCategory: (id: number, b: { name: string; sort_order?: number; station?: string | null; icon?: string | null; translations?: T.Translations }) => api.put<T.Category>(`/admin/categories/${id}`, b),
  ingredients: () => api.get<T.Ingredient[]>('/admin/ingredients'),
  deleteIngredient: (id: number) => api.del<unknown>(`/admin/ingredients/${id}`),
  saveIngredient: (id: number | null, b: Partial<T.Ingredient>) => id ? api.put<T.Ingredient>(`/admin/ingredients/${id}`, b) : api.post<T.Ingredient>('/admin/ingredients', b),
  batches: (expiringDays?: number) => api.get<T.Batch[]>('/admin/batches', { expiring_days: expiringDays }),
  receive: (b: { ingredient_id: number; received_qty: number; expires_on: string; unit_cost?: number | null }) => api.post<T.Batch>('/admin/batches', b),
  waste: (b: { batch_id: number; qty: number; note: string }) => api.post<unknown>('/admin/waste', b),
  movements: (ingredientId?: number, limit = 200) => api.get<T.Movement[]>('/admin/movements', { ingredient_id: ingredientId, limit }),
  tables: () => api.get<T.DiningTable[]>('/admin/tables'),
  sessions: (status = 'active') => api.get<T.TableSession[]>('/admin/table-sessions', { status }),
  paySession: (id: number, method: 'cash' | 'card') => api.post<T.TableSession>(`/admin/table-sessions/${id}/pay`, { method }),
  ackWaiter: (id: number) => api.post<T.TableSession>(`/admin/table-sessions/${id}/ack-waiter`),
  suppliers: () => api.get<T.Supplier[]>('/admin/suppliers'),
  saveSupplier: (id: number | null, b: Omit<T.Supplier, 'id'>) => id ? api.put<T.Supplier>(`/admin/suppliers/${id}`, b) : api.post<T.Supplier>('/admin/suppliers', b),
  deleteSupplier: (id: number) => api.del<unknown>(`/admin/suppliers/${id}`),
  pos: (status?: string) => api.get<T.PurchaseOrder[]>('/admin/purchase-orders', { status }),
  po: (id: number) => api.get<T.PoDetail>(`/admin/purchase-orders/${id}`),
  createPo: (b: { supplier_id: number; expected_on?: string | null; note?: string; lines: T.PoLineInput[] }) => api.post<T.PoDetail>('/admin/purchase-orders', b),
  savePo: (id: number, b: { supplier_id?: number; expected_on?: string | null; note?: string; lines?: T.PoLineInput[] }) => api.put<T.PoDetail>(`/admin/purchase-orders/${id}`, b),
  deletePo: (id: number) => api.del<unknown>(`/admin/purchase-orders/${id}`),
  poAction: (id: number, a: 'send' | 'cancel') => api.post<T.PoDetail>(`/admin/purchase-orders/${id}/${a}`),
  poFromSuggestions: () => api.post<T.FromSuggestions>('/admin/purchase-orders/from-suggestions'),
  poReceive: (id: number, lines: { line_no: number; qty_received: number; expires_on: string }[]) => api.post<T.PoDetail>(`/admin/purchase-orders/${id}/receive`, { lines }),
  counts: () => api.get<T.StockCountHead[]>('/admin/stock-counts'),
  count: (id: number) => api.get<T.StockCount>(`/admin/stock-counts/${id}`),
  startCount: () => api.post<T.StockCount>('/admin/stock-counts'),
  saveCountLines: (id: number, lines: { ingredient_id: number; counted_qty: number | null }[]) => api.put<T.StockCount>(`/admin/stock-counts/${id}/lines`, { lines }),
  applyCount: (id: number) => api.post<T.StockCount>(`/admin/stock-counts/${id}/apply`),
  updateTable: (no: number, b: { label: string }) => api.put<T.DiningTable>(`/admin/tables/${no}`, b),
  deleteTable: (no: number) => api.del<unknown>(`/admin/tables/${no}`),
  rotateTableQr: (no: number) => api.post<T.DiningTable>(`/admin/tables/${no}/rotate-qr`),
  createTable: (b: { table_no: number; label: string }) => api.post<T.DiningTable>('/admin/tables', b),
  saveSettings: (b: T.CafeSettings) => api.put<T.CafeSettings>('/admin/settings', b),
}
export const Reports = {
  summary: (date?: string, until_now?: boolean) => api.get<T.Summary>('/reports/summary', { date, until_now }),
  topDishes: (days = 7, limit = 5) => api.get<T.TopDishes>('/reports/top_dishes', { days, limit }),
  daily: (from: string, to: string) => api.get<T.DailySale[]>('/reports/daily_sales', { from, to }),
  hourly: (date: string) => api.get<T.HourlySales>('/reports/hourly_sales', { date }),
  lowStock: () => api.get<T.Ingredient[]>('/reports/low_stock'),
  margins: (days: number) => api.get<T.Margins>('/reports/margins', { days }),
  waste: (days: number) => api.get<T.WasteReport>('/reports/waste', { days }),
  discounts: (days: number) => api.get<T.DiscountReport>('/reports/discounts', { days }),
  expiring: (days = 3) => api.get<T.Batch[]>('/reports/expiring', { days }),
}

export const Finance = {
  pnl: (from: string, to: string, prev?: [string, string]) => api.get<T.Pnl>('/finance/pnl', { from, to, prev_from: prev?.[0], prev_to: prev?.[1] }),
  calendar: (year: number) => api.get<T.MoneyCalendar>('/finance/calendar', { year }),
  cashup: (date: string) => api.get<T.Cashup>('/finance/cashup', { date }),
  cashupHistory: (days = 30) => api.get<T.CashupDay[]>('/finance/cashup/history', { days }),
  closeDay: (day: string, b: { opening_float: number; counted_cash: number; note: string }) => api.put<T.Cashup>(`/finance/cashup/${day}`, b),
  reopenDay: (day: string) => api.del<unknown>(`/finance/cashup/${day}`),
  expenses: (q: { from?: string; to?: string; category?: string }) => api.get<T.Expense[]>('/finance/expenses', q),
  saveExpense: (id: number | null, b: T.ExpenseInput) => id ? api.put<T.Expense>(`/finance/expenses/${id}`, b) : api.post<T.Expense>('/finance/expenses', b),
  deleteExpense: (id: number) => api.del<unknown>(`/finance/expenses/${id}`),
  recurring: () => api.get<T.RecurringCost[]>('/finance/recurring'),
  saveRecurring: (id: number | null, b: T.RecurringInput) => id ? api.put<T.RecurringCost>(`/finance/recurring/${id}`, b) : api.post<T.RecurringCost>('/finance/recurring', b),
  deleteRecurring: (id: number) => api.del<unknown>(`/finance/recurring/${id}`),
  budgets: () => api.get<T.Budget[]>('/finance/budgets'),
  saveBudgets: (lines: T.Budget[]) => api.put<T.Budget[]>('/finance/budgets', { lines }),
}

export const Ai = {
  status: () => api.get<T.AiStatus>('/ai/status'),
  list: (q?: string) => api.get<T.AiConversation[]>('/ai/conversations', { q }),
  create: () => api.post<{ id: number; title: string }>('/ai/conversations'),
  get: (id: number) => api.get<T.AiConversationFull>(`/ai/conversations/${id}`),
  remove: (id: number) => api.del<unknown>(`/ai/conversations/${id}`),
  clear: () => api.del<unknown>('/ai/conversations'),
  /** POST a message and consume the SSE reply (fetch + ReadableStream). */
  async send(id: number, content: string, h: T.AiStreamHandlers, signal?: AbortSignal): Promise<void> {
    let res: Response
    try {
      res = await fetch(`/api/ai/conversations/${id}/messages`, {
        method: 'POST', credentials: 'same-origin', signal,
        headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream', 'Accept-Language': currentLang() }, body: JSON.stringify({ content, locale: currentLang() }),
      })
    } catch { h.onError?.(tr('errors:network')); return }
    if (!res.ok || !res.body) {
      let msg = res.statusText || 'Request failed'
      try { const j = await res.json(); msg = translateError(j?.code, j?.params, typeof j?.detail === 'string' ? j.detail : msg) } catch { /* ignore */ }
      h.onError?.(msg); return
    }
    const reader = res.body.getReader(); const dec = new TextDecoder(); let buf = ''
    const dispatch = (block: string) => {
      let ev = 'message'; const data: string[] = []
      for (const line of block.split('\n')) {
        if (line.startsWith('event:')) ev = line.slice(6).trim()
        else if (line.startsWith('data:')) data.push(line.slice(5).replace(/^ /, ''))
      }
      if (!data.length) return
      let j: Record<string, unknown> = {}
      try { j = JSON.parse(data.join('\n')) } catch { return }
      if (ev === 'tool') h.onTool?.(j as { name: string; label: string })
      else if (ev === 'delta') h.onDelta?.(String(j.text ?? ''))
      else if (ev === 'file') h.onFile?.(j as unknown as T.AiFile)
      else if (ev === 'done') h.onDone?.(j as unknown as { message_id: number; title: string })
      else if (ev === 'error') h.onError?.(translateError(j.code as string | undefined, undefined, String(j.detail ?? tr('errors:generic'))))
    }
    try {
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        buf += dec.decode(value, { stream: true }).replace(/\r\n/g, '\n')
        let i: number
        while ((i = buf.indexOf('\n\n')) >= 0) { dispatch(buf.slice(0, i)); buf = buf.slice(i + 2) }
      }
      if (buf.trim()) dispatch(buf)
    } catch (e) { if ((e as Error).name !== 'AbortError') h.onError?.(tr('errors:interrupted')) }
  },
}
