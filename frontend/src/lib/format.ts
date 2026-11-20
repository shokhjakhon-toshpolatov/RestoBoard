const NBSP = ' '
export function money(n: number | string | null | undefined): string {
  const v = Math.round(Number(n ?? 0))
  const s = Math.abs(v).toString().replace(/\B(?=(\d{3})+(?!\d))/g, NBSP)
  return `${v < 0 ? '-' : ''}${s} so'm`
}
export function qty(n: number | string | null | undefined): string {
  const v = Number(n ?? 0)
  return Number.isInteger(v) ? String(v) : v.toFixed(2).replace(/0+$/, '').replace(/\.$/, '')
}
export function time(iso?: string | null): string {
  if (!iso) return ''
  return new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
}
export function dateTime(iso?: string | null): string {
  if (!iso) return ''
  const d = new Date(iso)
  return `${d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short' })} ${time(iso)}`
}
export function isoDay(d: Date): string {
  const z = new Date(d.getTime() - d.getTimezoneOffset() * 60000)
  return z.toISOString().slice(0, 10)
}
export function elapsedMin(iso: string, now: number): number {
  return Math.max(0, Math.floor((now - new Date(iso).getTime()) / 60000))
}
export function mmss(iso: string, now: number): string {
  const s = Math.max(0, Math.floor((now - new Date(iso).getTime()) / 1000))
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`
}
export const CHANNEL_LABEL = { dine_in: 'Dine-in', pickup: 'Pickup', delivery: 'Delivery' } as const
export const STATUS_LABEL: Record<string, string> = {
  pending: 'Pending', accepted: 'Queued', preparing: 'Preparing', ready: 'Ready',
  out_for_delivery: 'Out for delivery', served: 'Completed', cancelled: 'Cancelled',
}
export const orderCode = (id: number) => `ORD-${id}`
export function greeting(): string {
  const h = new Date().getHours()
  return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening'
}
export function pctChange(cur: number, prev: number): number | null {
  if (!prev) return cur ? null : 0
  return ((cur - prev) / prev) * 100
}
export function compactMoney(n: number): string {
  const a = Math.abs(n)
  return a >= 1e6 ? `${(n / 1e6).toFixed(1).replace(/\.0$/, '')}M` : a >= 1e3 ? `${Math.round(n / 1e3)}K` : String(Math.round(n))
}
export const PO_LABEL: Record<string, string> = { draft: 'Draft', sent: 'Sent', partially_received: 'Partly received', received: 'Received', cancelled: 'Cancelled' }
export const PO_TONE: Record<string, 'grey' | 'blue' | 'amber' | 'green' | 'red'> = { draft: 'grey', sent: 'blue', partially_received: 'amber', received: 'green', cancelled: 'red' }
/** Signed quantity with explicit +. */
export function signed(n: number): string { return `${n > 0 ? '+' : ''}${qty(n)}` }
export function foodCostTone(p: number | null | undefined): 'green' | 'amber' | 'red' | 'grey' { return p == null ? 'grey' : p < 30 ? 'green' : p <= 40 ? 'amber' : 'red' }
export function sinceMin(iso: string | null | undefined, now = Date.now()): string {
  if (!iso) return ''
  const m = Math.max(0, Math.floor((now - new Date(iso).getTime()) / 60000))
  return m < 1 ? 'just now' : m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`
}
