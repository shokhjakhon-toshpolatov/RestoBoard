import { useMemo, useState } from 'react'
import type { MoneyCalendar as Data } from '../../api'
import { Skeleton } from '../ui'
import { compactMoney, isoDay, money, monthShort, pctChange } from '../../lib/format'
import { t } from '../../i18n'

export type MoneyKind = 'earned' | 'spent'

/** Rows of the grid: four slices of each month (the last one runs to the month's end). */
const SLICES = [[1, 7], [8, 14], [15, 21], [22, 31]] as const

/** rate = value per 7 days actually elapsed, so the 8-10 day last slice and the slice in progress compare fairly. */
interface Cell { m: number; r: number; from: number; to: number; value: number; rate: number; future: boolean }

/** Two significant digits: 1 234 567 -> 1 200 000. */
function nice(x: number): number {
  if (x <= 0) return 0
  const p = 10 ** (Math.floor(Math.log10(x)) - 1)
  return Math.round(x / p) * p
}

/**
 * Year at a glance: 12 months x 4 week-slices, each square shaded by the money earned or spent in it.
 * Light = some money, dark = a weekly rate at or above the year's typical week (average over slices with any money).
 */
export default function MoneyCalendar({ data, kind }: { data?: Data; kind: MoneyKind }) {
  const [hover, setHover] = useState<Cell | null>(null)
  const { cells, threshold } = useMemo(() => {
    if (!data) return { cells: [] as Cell[], threshold: 0 }
    const byDay = new Map(data.days.map(d => [d.day.slice(0, 10), Number(d[kind])]))
    const today = isoDay(new Date())
    const out: Cell[] = []
    for (let r = 0; r < 4; r++) for (let m = 0; m < 12; m++) {
      const last = new Date(data.year, m + 1, 0).getDate()
      const [from, to0] = SLICES[r]; const to = Math.min(to0 === 31 ? last : to0, last)
      let value = 0, days = 0
      for (let d = from; d <= to; d++) { const k = isoDay(new Date(data.year, m, d)); if (k <= today) days++; value += byDay.get(k) ?? 0 }
      out.push({ m, r, from, to, value, rate: days ? value / days * 7 : 0, future: days === 0 })
    }
    const used = out.filter(c => c.value > 0)
    return { cells: out, threshold: nice(used.reduce((a, c) => a + c.rate, 0) / (used.length || 1)) }
  }, [data, kind])

  if (!data) return <div style={{ padding: '18px 24px 24px' }}><Skeleton w={220} h={34} /><div style={{ height: 14 }} /><Skeleton h={230} /></div>

  const total = Number(data[kind])
  const prev = Number(kind === 'earned' ? data.prev_earned : data.prev_spent)
  const raw = data.compare_to && prev ? pctChange(total, prev) : null
  const chg = raw !== null && Math.abs(raw) <= 999 ? raw : null      // a tiny last year makes "+3000%": not useful
  const goal = Number(kind === 'earned' ? data.revenue_target ?? 0 : data.spend_budget ?? 0)
  const level = (c: Cell) => c.future ? 'future' : c.value <= 0 ? 'l0' : c.rate < threshold ? 'l1' : 'l2'
  const label = (c: Cell) => `${c.from}–${c.to} ${monthShort(c.m)}`
  const good = kind === 'earned' ? (chg ?? 0) >= 0 : (chg ?? 0) <= 0     // spending going down is the good direction

  return (
    <div className="mcal">
      <div className="mcal-head">
        <div className="mcal-total">
          <span className="big">{money(total)}</span>
          <span className="of">{goal
            ? t(`finance:calendar.${kind === 'earned' ? 'ofTarget' : 'ofBudget'}`, { amount: money(goal), pct: Math.round(total / goal * 100) })
            : kind === 'spent' ? t('finance:calendar.ofEarned', { amount: money(data.earned) }) : t('finance:calendar.spentLine', { amount: money(data.spent) })}</span>
        </div>
        <div className="mcal-legend" aria-hidden>
          <span><i className="l0" />{t('finance:calendar.none')}</span>
          <span><i className="l1" />&lt; {t('finance:calendar.perWeek', { amount: compactMoney(threshold) })}</span>
          <span><i className="l2" />≥ {t('finance:calendar.perWeek', { amount: compactMoney(threshold) })}</span>
        </div>
      </div>
      {chg !== null && (
        <div className="mcal-cmp"><b className={good ? 'up' : 'down'}>{chg >= 0 ? '↑' : '↓'} {Math.abs(chg).toFixed(0)}%</b> {t('finance:calendar.vsLastYear', { amount: money(prev) })}</div>
      )}
      <div className="mcal-grid" role="grid" aria-label={t(`finance:calendar.${kind}`)} onMouseLeave={() => setHover(null)}>
        {cells.map(c => (
          <div key={`${c.m}-${c.r}`} role="gridcell" tabIndex={c.future ? -1 : 0} className={`mcal-cell ${level(c)}${hover === c ? ' on' : ''}`}
            aria-label={`${label(c)}: ${c.future ? t('finance:calendar.future') : money(c.value)}`}
            onMouseEnter={() => setHover(c)} onFocus={() => setHover(c)} onBlur={() => setHover(null)} />
        ))}
        {Array.from({ length: 12 }, (_, m) => <span key={m} className="mcal-month">{monthShort(m)}</span>)}
      </div>
      <div className="mcal-foot">
        {hover
          ? <><b>{label(hover)}</b><span>{hover.future ? t('finance:calendar.future') : money(hover.value)}</span></>
          : <span className="faint">{t('finance:calendar.hint')}</span>}
      </div>
    </div>
  )
}
