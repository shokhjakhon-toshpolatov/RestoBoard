import { useQuery } from '@tanstack/react-query'
import { Reports } from '../../api'
import type { DailySale } from '../../api'
import type { Point } from '../../components/charts/SalesChart'
import { isoDay } from '../../lib/format'

export type Range = 'daily' | 'weekly' | 'monthly'
export const RANGES: Record<Range, { n: number; k: number; label: string }> = {
  daily: { n: 14, k: 1, label: 'Daily' }, weekly: { n: 8, k: 7, label: 'Weekly' }, monthly: { n: 6, k: 30, label: 'Monthly' },
}
const short = (iso: string) => new Date(iso + 'T00:00:00').toLocaleDateString('en-GB', { day: '2-digit', month: 'short' })

export function useSalesSeries(range: Range, metric: 'revenue' | 'orders' = 'revenue') {
  const { n, k } = RANGES[range]
  const span = n * k
  const end = new Date()
  const from = isoDay(new Date(end.getTime() - (2 * span - 1) * 86400000)); const to = isoDay(end)
  const q = useQuery({ queryKey: ['daily', from, to], queryFn: () => Reports.daily(from, to), staleTime: 30_000 })
  let points: Point[] | undefined, total = 0, prevTotal = 0
  if (q.data) {
    const rows: DailySale[] = q.data
    const val = (i: number) => (rows[i] ? Number(rows[i][metric]) : 0)
    const lab = (i: number) => rows[i]?.day ?? ''
    points = []
    for (let b = 0; b < n; b++) {
      let cur = 0, prev = 0
      for (let j = 0; j < k; j++) { cur += val(span + b * k + j); prev += val(b * k + j) }
      total += cur; prevTotal += prev
      const cl = lab(span + b * k), pl = lab(b * k)
      points.push({ label: k === 1 ? short(cl).slice(0, 6) : short(cl), cur, prev, curLabel: cl && short(cl), prevLabel: pl && short(pl) })
    }
  }
  return { q, points, total, prevTotal }
}
