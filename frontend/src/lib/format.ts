import { currentLang, localeTag, t } from '../i18n'

const NBSP = '\u00A0'
function group(n: number, sep: string): string { return Math.abs(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, sep) }

/** "48 200 so'm" (uz) / "48 200 сум" (ru) / "48,200 UZS" (en). */
export function money(n: number | string | null | undefined): string {
  const v = Math.round(Number(n ?? 0))
  const l = currentLang()
  const s = group(v, l === 'en' ? ',' : NBSP)
  return `${v < 0 ? '-' : ''}${s}${l === 'en' ? ' UZS' : l === 'ru' ? `${NBSP}сум` : `${NBSP}so'm`}`
}
/** Money without the currency, for narrow cells. */
export function qty(n: number | string | null | undefined): string {
  const v = Number(n ?? 0)
  return new Intl.NumberFormat(localeTag(), { maximumFractionDigits: 2 }).format(v)
}
export function time(iso?: string | null): string {
  if (!iso) return ''
  return new Date(iso).toLocaleTimeString(localeTag(), { hour: '2-digit', minute: '2-digit', hour12: false })
}

const UZ_MONTHS = ['yan', 'fev', 'mar', 'apr', 'may', 'iyn', 'iyl', 'avg', 'sen', 'okt', 'noy', 'dek']
/** Day + short month; Intl's uz-UZ data prints "M11", so Uzbek uses its own month names. */
function dayMonth(d: Date, day: '2-digit' | 'numeric' = '2-digit'): string {
  if (currentLang() === 'uz') return `${day === '2-digit' ? String(d.getDate()).padStart(2, '0') : d.getDate()}-${UZ_MONTHS[d.getMonth()]}`
  return d.toLocaleDateString(localeTag(), { day, month: 'short' })
}
export function dateTime(iso?: string | null): string {
  if (!iso) return ''
  const d = new Date(iso)
  return `${dayMonth(d)} ${time(iso)}`
}
/** "14 Nov" style short date from a yyyy-mm-dd string. */
export function shortDate(iso: string): string {
  return dayMonth(new Date(iso + 'T00:00:00'))
}
export function longDate(iso: string): string {
  const d = new Date(iso.length === 10 ? iso + 'T00:00:00' : iso)
  if (currentLang() === 'uz') return `${dayMonth(d, 'numeric')} ${d.getFullYear()}`
  return d.toLocaleDateString(localeTag(), { day: 'numeric', month: 'short', year: 'numeric' })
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
export const statusLabel = (s: string) => t(`common:status.${s}`, { defaultValue: s })
export const STATUS_KEYS = ['pending', 'accepted', 'preparing', 'ready', 'out_for_delivery', 'served', 'cancelled'] as const
export const channelLabel = (c: string) => t(`common:channel.${c}`, { defaultValue: c })
export const poLabel = (s: string) => t(`common:po.${s}`, { defaultValue: s })
export const orderCode = (id: number) => `ORD-${id}`
export function greeting(): string {
  const h = new Date().getHours()
  return t(h < 12 ? 'common:greeting.morning' : h < 18 ? 'common:greeting.afternoon' : 'common:greeting.evening')
}
export function pctChange(cur: number, prev: number): number | null {
  if (!prev) return cur ? null : 0
  return ((cur - prev) / prev) * 100
}
export function compactMoney(n: number): string {
  const a = Math.abs(n)
  const [m, k] = currentLang() === 'ru' ? [' млн', ' тыс'] : currentLang() === 'uz' ? [' mln', ' ming'] : ['M', 'K']
  const f = (x: number) => x.toFixed(1).replace(/\.0$/, '')
  return a >= 1e6 ? `${f(n / 1e6)}${m}` : a >= 1e3 ? `${Math.round(n / 1e3)}${k}` : String(Math.round(n))
}
export const PO_TONE: Record<string, 'grey' | 'blue' | 'amber' | 'green' | 'red'> = { draft: 'grey', sent: 'blue', partially_received: 'amber', received: 'green', cancelled: 'red' }
/** Signed quantity with explicit +. */
export function signed(n: number): string { return `${n > 0 ? '+' : ''}${qty(n)}` }
export function foodCostTone(p: number | null | undefined): 'green' | 'amber' | 'red' | 'grey' { return p == null ? 'grey' : p < 30 ? 'green' : p <= 40 ? 'amber' : 'red' }

/** Duration like "5 min" / "1 h 5 min" in the UI language. */
export function duration(min: number): string {
  const f = (v: number, unit: 'minute' | 'hour') => new Intl.NumberFormat(localeTag(), { style: 'unit', unit, unitDisplay: 'short' }).format(v)
  return min < 60 ? f(min, 'minute') : `${f(Math.floor(min / 60), 'hour')} ${f(min % 60, 'minute')}`
}
export function sinceMin(iso: string | null | undefined, now = Date.now()): string {
  if (!iso) return ''
  const m = Math.max(0, Math.floor((now - new Date(iso).getTime()) / 60000))
  return m < 1 ? t('common:time.justNow') : duration(m)
}
/** "5 minutes ago" / "5 минут назад" / "5 daqiqa oldin". */
export function ago(iso: string | null | undefined, now = Date.now()): string {
  if (!iso) return ''
  const m = Math.max(0, Math.floor((now - new Date(iso).getTime()) / 60000))
  if (m < 1) return t('common:time.justNow')
  const rtf = new Intl.RelativeTimeFormat(localeTag(), { numeric: 'always', style: 'long' })
  return m < 60 ? rtf.format(-m, 'minute') : m < 1440 ? rtf.format(-Math.floor(m / 60), 'hour') : rtf.format(-Math.floor(m / 1440), 'day')
}
/** Month names / weekday initials for the calendar. */
const UZ_MONTHS_LONG = ['Yanvar', 'Fevral', 'Mart', 'Aprel', 'May', 'Iyun', 'Iyul', 'Avgust', 'Sentabr', 'Oktabr', 'Noyabr', 'Dekabr']
/** Month name; Uzbek is spelled out here because browsers often lack it (they print "M06"). */
export function monthName(m: number, y = 2024): string {
  if (currentLang() === 'uz') return UZ_MONTHS_LONG[m]
  const s = new Date(y, m, 1).toLocaleDateString(localeTag(), { month: 'long' })
  return s.charAt(0).toUpperCase() + s.slice(1)
}
/** "Jan", "Янв.", "Yan" (Uzbek spelled out: browsers often lack it). */
export function monthShort(m: number): string {
  if (currentLang() === 'uz') return UZ_MONTHS_LONG[m].slice(0, 3)
  const s = new Date(2024, m, 1).toLocaleDateString(localeTag(), { month: 'short' }).replace(/\.$/, '')
  return s.charAt(0).toUpperCase() + s.slice(1)
}
export function weekdayShort(i: number): string {  // i: 0 = Monday
  return new Date(2024, 0, 1 + i).toLocaleDateString(localeTag(), { weekday: 'short' })
}
/** Table display name: the default stored label "Table N" is shown in the UI language; custom labels stay as typed. */
export function tableName(no: number | null | undefined, label?: string | null): string {
  if (!label || /^table\s*\d+$/i.test(label.trim())) return t('common:tableN', { n: no ?? label?.replace(/\D/g, '') ?? '' })
  return label
}
/** g / ml / piece in the UI language (free-text purchase units are shown as typed). */
export const unitName = (u: string) => t(`common:units.${u}`, { defaultValue: u })
