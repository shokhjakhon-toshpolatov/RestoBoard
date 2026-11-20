import type { OpeningHours } from '../api'

const KEYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat']
const FULL = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday']
export const DAY_KEYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']
export const DAY_NAMES: Record<string, string> = { mon: 'Monday', tue: 'Tuesday', wed: 'Wednesday', thu: 'Thursday', fri: 'Friday', sat: 'Saturday', sun: 'Sunday' }

export function hoursFor(h: OpeningHours | undefined, d: Date) {
  if (!h) return null
  const i = d.getDay()
  const v = h[KEYS[i]] ?? h[FULL[i]] ?? h[String(i)]
  if (!v || v.closed || !v.open || !v.close) return null
  return v
}
export function todayLabel(h: OpeningHours | undefined): string {
  const v = hoursFor(h, new Date())
  return v ? `Open today ${v.open} to ${v.close}` : 'Closed today'
}
export function toMin(s: string): number { const [a, b] = s.split(':').map(Number); return a * 60 + (b || 0) }

export function timeSlots(h: OpeningHours | undefined, leadMin: number): string[] {
  const now = new Date()
  const v = hoursFor(h, now)
  const open = v ? toMin(v.open) : 8 * 60
  const close = v ? toMin(v.close) : 22 * 60
  const start = Math.max(open, Math.ceil((now.getHours() * 60 + now.getMinutes() + leadMin) / 15) * 15)
  const out: string[] = []
  for (let m = start; m <= close - 15 && out.length < 16; m += 15) out.push(`${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`)
  return out
}
export function slotToIso(slot: string): string {
  const d = new Date(); const [h, m] = slot.split(':').map(Number); d.setHours(h, m, 0, 0); return d.toISOString()
}
