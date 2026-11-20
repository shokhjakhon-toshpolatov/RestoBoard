import { api, translateError } from './client'
import { currentLang, t as tr } from '../i18n'
import type * as T from './types'

export * from './types'
export { ApiError, translateError } from './client'

/** Remember (per browser) that a login happened, so logged-out visitors never fire a failing /auth/me. */
export const hasSessionHint = () => { try { return localStorage.getItem('has-session') === '1' } catch { return false } }
export const setSessionHint = (on: boolean) => { try { if (on) localStorage.setItem('has-session', '1'); else localStorage.removeItem('has-session') } catch { /* ignore */ } }

export const Auth = {
  login: (email: string, password: string) => api.post<{ user: T.User }>('/auth/login', { email, password }).then(r => { setSessionHint(true); return r }),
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
}
export const Kitchen = {
  queue: () => api.get<T.KitchenQueue>('/kitchen/queue'),
  act: (id: number, action: 'accept' | 'start' | 'ready' | 'dispatch' | 'served' | 'cancel') =>
    api.post<unknown>(`/kitchen/orders/${id}/${action}`),
}
export const Admin = {
  orders: (q?: { channel?: string; status?: string; limit?: number }) => api.get<T.Order[]>('/admin/orders', q),
  pay: (id: number, method: 'cash' | 'card') => api.post<unknown>(`/admin/orders/${id}/pay`, { method }),
  menu: () => api.get<T.AdminMenuItem[]>('/admin/menu'),
  saveMenu: (id: number | null, b: Partial<T.AdminMenuItem>) => id ? api.put<T.AdminMenuItem>(`/admin/menu/${id}`, b) : api.post<T.AdminMenuItem>('/admin/menu', b),
  deleteMenu: (id: number) => api.del<unknown>(`/admin/menu/${id}`),
  recipe: (id: number) => api.get<T.RecipeLine[]>(`/admin/menu/${id}/recipe`),
  saveRecipe: (id: number, lines: T.RecipeLine[]) => api.put<unknown>(`/admin/menu/${id}/recipe`, lines),
  categories: () => api.get<T.Category[]>('/admin/categories'),
  saveCategory: (id: number, b: { name: string; sort_order?: number; station?: string | null; translations?: T.Translations }) => api.put<T.Category>(`/admin/categories/${id}`, b),
  ingredients: () => api.get<T.Ingredient[]>('/admin/ingredients'),
  saveIngredient: (id: number | null, b: Partial<T.Ingredient>) => id ? api.put<T.Ingredient>(`/admin/ingredients/${id}`, b) : api.post<T.Ingredient>('/admin/ingredients', b),
  batches: (expiringDays?: number) => api.get<T.Batch[]>('/admin/batches', { expiring_days: expiringDays }),
  receive: (b: { ingredient_id: number; received_qty: number; expires_on: string }) => api.post<T.Batch>('/admin/batches', b),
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
  createTable: (b: { table_no: number; label: string }) => api.post<T.DiningTable>('/admin/tables', b),
  saveSettings: (b: T.CafeSettings) => api.put<T.CafeSettings>('/admin/settings', b),
}
export const Reports = {
  summary: (date?: string, until_now?: boolean) => api.get<T.Summary>('/reports/summary', { date, until_now }),
  daily: (from: string, to: string) => api.get<T.DailySale[]>('/reports/daily_sales', { from, to }),
  lowStock: () => api.get<T.Ingredient[]>('/reports/low_stock'),
  margins: (days: number) => api.get<T.Margins>('/reports/margins', { days }),
  waste: (days: number) => api.get<T.WasteReport>('/reports/waste', { days }),
  expiring: (days = 3) => api.get<T.Batch[]>('/reports/expiring', { days }),
}

export const Ai = {
  status: () => api.get<T.AiStatus>('/ai/status'),
  setKey: (api_key: string) => api.put<T.AiStatus>('/ai/key', { api_key }),
  removeKey: () => api.del<T.AiStatus>('/ai/key'),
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
