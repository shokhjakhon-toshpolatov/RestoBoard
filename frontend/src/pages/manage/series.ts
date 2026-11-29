import { useQuery } from '@tanstack/react-query'
import { Reports } from '../../api'
import type { DailySale } from '../../api'
import type { Point } from '../../components/charts/SalesChart'
import { isoDay, monthName, shortDate } from '../../lib/format'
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
