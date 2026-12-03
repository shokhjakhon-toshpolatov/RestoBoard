import { useQuery } from '@tanstack/react-query'
import { Reports } from '../../api'
import type { DailySale } from '../../api'
import type { Point } from '../../components/charts/SalesChart'
import { isoDay, longDate, monthName, monthShort, shortDate, weekdayShort } from '../../lib/format'
import { t } from '../../i18n'

export type Range = 'daily' | 'weekly' | 'monthly'
/** n = how many periods are drawn: days, Monday–Sunday weeks, calendar months. */
export const RANGES: Record<Range, { n: number }> = { daily: { n: 14 }, weekly: { n: 8 }, monthly: { n: 6 } }
export const rangeLabel = (r: Range) => t(`dashboard:range.${r}`)
const short = shortDate

const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n)
/** Start of the period containing `d`, shifted by `k` periods. */
function periodStart(r: Range, d: Date, k = 0): Date {
  if (r === 'daily') return addDays(d, k)
  if (r === 'weekly') { const mon = addDays(d, -((d.getDay() + 6) % 7)); return addDays(mon, 7 * k) }
  return new Date(d.getFullYear(), d.getMonth() + k, 1)
}

/**
 * Sales per calendar period. The last point is the current period (today / this week / this month so far).
 * "Previous" at each point = the matching period just before the shown range (same length, aligned to calendar).
 * Headline: current period so far vs the same elapsed days of the period before it (today vs yesterday,
 * this week vs the same days last week, this month vs the same days last month).
 */
export function useSalesSeries(range: Range, metric: 'revenue' | 'orders' = 'revenue') {
  const { n } = RANGES[range]
  const today = new Date(); today.setHours(0, 0, 0, 0)
  const first = periodStart(range, today, -(2 * n - 1))
  const from = isoDay(first), to = isoDay(today)
  const q = useQuery({ queryKey: ['daily', from, to], queryFn: () => Reports.daily(from, to), staleTime: 30_000 })
  let points: Point[] | undefined, total = 0, prevTotal = 0
  if (q.data) {
    // the API only returns days that had sales: look days up by date, never by position
    const byDay = new Map(q.data.map((r: DailySale) => [r.day.slice(0, 10), Number(r[metric])]))
    const sum = (a: Date, b: Date) => { let v = 0; for (let d = a; d <= b; d = addDays(d, 1)) v += byDay.get(isoDay(d)) ?? 0; return v }
    const label = (a: Date) => range === 'monthly' ? monthName(a.getMonth(), a.getFullYear()) : short(isoDay(a))
    const rangeText = (a: Date, b: Date) => range === 'daily' ? short(isoDay(a)) : range === 'monthly' ? `${monthName(a.getMonth(), a.getFullYear())} ${a.getFullYear()}` : `${short(isoDay(a))} – ${short(isoDay(b))}`
    points = []
    for (let i = -(n - 1); i <= 0; i++) {
      const cs = periodStart(range, today, i), ce = i === 0 ? today : addDays(periodStart(range, today, i + 1), -1)
      const ps = periodStart(range, today, i - n), pe = addDays(periodStart(range, today, i - n + 1), -1)
      const now = i === 0 && range !== 'daily'
      points.push({
        label: label(cs), cur: sum(cs, ce), prev: sum(ps, pe),
        curLabel: rangeText(cs, ce) + (now ? ` (${t('dashboard:sales.soFar')})` : ''), prevLabel: rangeText(ps, pe),
      })
    }
    // headline: like-for-like, so a half-finished week/month is not compared with a whole one
    const cs = periodStart(range, today, 0)
    const ps = periodStart(range, today, -1)
    const elapsed = Math.round((today.getTime() - cs.getTime()) / 86400000)
    const pEnd = addDays(ps, elapsed), pCap = addDays(cs, -1)
    total = sum(cs, today)
    prevTotal = sum(ps, pEnd < pCap ? pEnd : pCap)
  }
  return { q, points, total, prevTotal }
}

// ------------------------------------------------------------------------------------------------
// Dashboard "Sales performance": one period at a time, stepped back with `offset` (0 = current).
//   daily   -> that day's sales per hour (bars) + the average per hour over the 4 weeks before it (line)
//   weekly  -> the weeks of that month, one line each, Monday to Sunday
//   monthly -> that year's months as bars

export interface HourPoint { hour: number; label: string; cur: number; orders: number; avg: number; peak: boolean }
export interface WeekLine { key: string; n: number; range: string; total: number; dates: string[] }
export type WeekPoint = { label: string } & Record<string, number | string | null>
export interface MonthPoint { month: number; label: string; long: string; cur: number | null; now: boolean }

export type PeriodView =
  | { kind: 'daily'; points: HourPoint[]; peak?: HourPoint; usualPeak?: HourPoint; avgDays: number }
  | { kind: 'weekly'; points: WeekPoint[]; lines: WeekLine[] }
  | { kind: 'monthly'; points: MonthPoint[] }

export const hourLabel = (h: number) => `${String(h).padStart(2, '0')}:00`
const minDate = (a: Date, b: Date) => (a < b ? a : b)

/**
 * Weeks of a month, Monday to Sunday. A week belongs to the month that holds its Thursday (the ISO rule),
 * so every month gets 4 or 5 whole weeks and no week is drawn in two months.
 */
export function monthWeeks(y: number, m: number): Date[] {
  const first = new Date(y, m, 1)
  let mon = addDays(first, -((first.getDay() + 6) % 7))
  if (addDays(mon, 3).getMonth() !== m) mon = addDays(mon, 7)
  const out: Date[] = []
  while (addDays(mon, 3).getMonth() === m) { out.push(mon); mon = addDays(mon, 7) }
  return out
}

export function usePeriodSales(range: Range, offset: number) {
  const today = new Date(); today.setHours(0, 0, 0, 0)
  const isCurrent = offset === 0

  // what to fetch for the selected period (and the one before it, for the headline %)
  const day = addDays(today, offset)
  const ym = new Date(today.getFullYear(), today.getMonth() + offset, 1)
  const year = today.getFullYear() + offset
  const weeks = range === 'weekly' ? monthWeeks(ym.getFullYear(), ym.getMonth()) : []
  let from: Date, to: Date
  if (range === 'daily') { from = addDays(day, -1); to = day }
  else if (range === 'weekly') { from = new Date(ym.getFullYear(), ym.getMonth() - 1, 1); to = minDate(addDays(weeks[weeks.length - 1], 6), today) }
  else { from = new Date(year - 1, 0, 1); to = minDate(new Date(year, 11, 31), today) }

  const dq = useQuery({ queryKey: ['daily', isoDay(from), isoDay(to)], queryFn: () => Reports.daily(isoDay(from), isoDay(to)), staleTime: 30_000 })
  const hq = useQuery({ queryKey: ['hourly', isoDay(day)], queryFn: () => Reports.hourly(isoDay(day)), staleTime: 30_000, enabled: range === 'daily' })

  const title = range === 'daily' ? longDate(isoDay(day)) : range === 'weekly' ? `${monthName(ym.getMonth(), ym.getFullYear())} ${ym.getFullYear()}` : String(year)
  const loading = dq.isLoading || (range === 'daily' && hq.isLoading)
  const error = dq.error ?? (range === 'daily' ? hq.error : null)
  const refetch = () => { void dq.refetch(); if (range === 'daily') void hq.refetch() }

  let view: PeriodView | undefined, total = 0, prevTotal = 0
  if (dq.data && (range !== 'daily' || hq.data)) {
    const byDay = new Map(dq.data.map((r: DailySale) => [r.day.slice(0, 10), Number(r.revenue)]))
    const sum = (a: Date, b: Date) => { let v = 0; for (let d = a; d <= b; d = addDays(d, 1)) v += byDay.get(isoDay(d)) ?? 0; return v }

    if (range === 'daily') {
      const hours = hq.data!.hours
      const used = hours.filter(h => Number(h.revenue) > 0 || Number(h.avg_revenue) > 0).map(h => h.hour)
      const lo = used.length ? Math.min(...used) : 8, hi = used.length ? Math.max(...used) : 22
      const points: HourPoint[] = hours.filter(h => h.hour >= lo && h.hour <= hi).map(h => ({
        hour: h.hour, label: hourLabel(h.hour), cur: Number(h.revenue), orders: h.orders, avg: Number(h.avg_revenue), peak: false,
      }))
      const top = (k: 'cur' | 'avg') => points.reduce<HourPoint | undefined>((b, p) => (p[k] > 0 && (!b || p[k] > b[k]) ? p : b), undefined)
      const peak = top('cur'); if (peak) peak.peak = true
      view = { kind: 'daily', points, peak, usualPeak: top('avg'), avgDays: hq.data!.avg_days }
      total = sum(day, day); prevTotal = sum(addDays(day, -1), addDays(day, -1))
    } else if (range === 'weekly') {
      const lines: WeekLine[] = weeks.map((mon, k) => {
        const end = addDays(mon, 6)
        return { key: `w${k}`, n: k + 1, range: `${shortDate(isoDay(mon))} – ${shortDate(isoDay(end))}`, total: sum(mon, minDate(end, today)),
          dates: Array.from({ length: 7 }, (_, i) => isoDay(addDays(mon, i))) }
      })
      const points: WeekPoint[] = Array.from({ length: 7 }, (_, i) => {
        const p: WeekPoint = { label: weekdayShort(i) }
        weeks.forEach((mon, k) => { const d = addDays(mon, i); p[`w${k}`] = d <= today ? byDay.get(isoDay(d)) ?? 0 : null })
        return p
      })
      view = { kind: 'weekly', points, lines: lines.filter((_, k) => weeks[k] <= today) }   // weeks not started yet: no empty legend entries
      // headline: the calendar month, like-for-like with the month before when it is still running
      const mEnd = minDate(new Date(ym.getFullYear(), ym.getMonth() + 1, 0), today)
      const ps = new Date(ym.getFullYear(), ym.getMonth() - 1, 1), pLast = addDays(ym, -1)
      total = sum(ym, mEnd)
      prevTotal = sum(ps, isCurrent ? minDate(addDays(ps, Math.round((mEnd.getTime() - ym.getTime()) / 86400000)), pLast) : pLast)
    } else {
      const points: MonthPoint[] = Array.from({ length: 12 }, (_, m) => {
        const a = new Date(year, m, 1)
        return { month: m, label: monthShort(m), long: `${monthName(m, year)} ${year}`, now: isCurrent && m === today.getMonth(),
          cur: a <= today ? sum(a, minDate(new Date(year, m + 1, 0), today)) : null }
      })
      view = { kind: 'monthly', points }
      const yEnd = minDate(new Date(year, 11, 31), today)
      total = sum(new Date(year, 0, 1), yEnd)
      const sameDayLastYear = new Date(year - 1, yEnd.getMonth(), Math.min(yEnd.getDate(), new Date(year - 1, yEnd.getMonth() + 1, 0).getDate()))
      prevTotal = sum(new Date(year - 1, 0, 1), sameDayLastYear)
    }
  }
  return { title, isCurrent, view, total, prevTotal, loading, error, refetch }
}
