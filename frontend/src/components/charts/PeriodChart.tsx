import { Bar, BarChart, CartesianGrid, Cell, ComposedChart, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { compactMoney, money, shortDate } from '../../lib/format'
import { t } from '../../i18n'
import type { HourPoint, MonthPoint, PeriodView, WeekLine, WeekPoint } from '../../pages/manage/series'
import { hourLabel } from '../../pages/manage/series'

const CUR = 'var(--chart-cur)', AVG = 'var(--chart-prev)'
/** Week lines: fixed categorical order (week 1 is always the same color), validated for colour-blind separation. */
export const weekColor = (k: number) => `var(--chart-w${k + 1})`

const axis = { axisLine: false, tickLine: false, tick: { fill: 'var(--chart-axis)', fontSize: 13 } } as const
const yAxis = <YAxis {...axis} width={64} tickFormatter={v => compactMoney(v)} />
const grid = <CartesianGrid stroke="var(--chart-grid)" strokeDasharray="3 4" vertical={false} />
const margin = { top: 22, right: 16, left: 0, bottom: 0 }

type TipProps<P> = { active?: boolean; payload?: { payload: P }[] }

function HourTip({ active, payload, dayLabel }: TipProps<HourPoint> & { dayLabel: string }) {
  if (!active || !payload?.length) return null
  const p = payload[0].payload
  return (
    <div className="chart-tip">
      <b>{p.label}–{hourLabel(p.hour + 1)}{p.peak ? ` · ${t('dashboard:sales.peak')}` : ''}</b>
      <div className="tr"><i style={{ background: CUR }} />{dayLabel}<strong>{money(p.cur)}</strong></div>
      <div className="tr faint" style={{ marginTop: 2 }}><i />{t('dashboard:sales.ordersN', { count: p.orders })}</div>
      <div className="tr" style={{ marginTop: 4 }}><i style={{ background: AVG }} />{t('dashboard:sales.avgDay')}<strong>{money(p.avg)}</strong></div>
    </div>
  )
}

function WeekTip({ active, payload, lines }: TipProps<WeekPoint> & { lines: WeekLine[] }) {
  if (!active || !payload?.length) return null
  const p = payload[0].payload, i = Number(p.i)   // weekday 0 = Monday
  return (
    <div className="chart-tip">
      <b>{p.label}</b>
      {lines.map((l, k) => (
        <div className="tr" key={l.key} style={{ marginTop: k ? 4 : 0 }}>
          <i style={{ background: weekColor(l.n - 1) }} />{t('dashboard:sales.weekN', { n: l.n })} · {shortDate(l.dates[i])}
          <strong>{p[l.key] == null ? '–' : money(Number(p[l.key]))}</strong>
        </div>
      ))}
    </div>
  )
}

function MonthTip({ active, payload }: TipProps<MonthPoint>) {
  if (!active || !payload?.length) return null
  const p = payload[0].payload
  return (
    <div className="chart-tip">
      <b>{p.long}{p.now ? ` (${t('dashboard:sales.soFar')})` : ''}</b>
      <div className="tr"><i style={{ background: CUR }} />{t('dashboard:chart.total')}<strong>{money(p.cur ?? 0)}</strong></div>
    </div>
  )
}

/** "Peak" tag above the busiest hour's bar. */
function PeakLabel(props: { x?: number; y?: number; width?: number; index?: number; points: HourPoint[] }) {
  const { x = 0, y = 0, width = 0, index = -1, points } = props
  if (!points[index]?.peak) return null
  return <text x={x + width / 2} y={y - 8} textAnchor="middle" fontSize={12} fontWeight={600} fill="var(--text)">{t('dashboard:sales.peak')}</text>
}

export function PeriodLegend({ view, dayLabel }: { view: PeriodView; dayLabel: string }) {
  if (view.kind === 'monthly') return null   // one series: the card title names it
  const items = view.kind === 'daily'
    ? [{ label: dayLabel, color: CUR, bar: true }, { label: t('dashboard:sales.avgDayN', { count: view.avgDays }), color: AVG, bar: false }]
    : view.lines.map(l => ({ label: `${t('dashboard:sales.weekN', { n: l.n })} · ${l.range}`, color: weekColor(l.n - 1), bar: false }))
  return (
    <div className="period-legend">
      {items.map(it => <span key={it.label}><i className={it.bar ? 'bar' : ''} style={{ background: it.color }} />{it.label}</span>)}
    </div>
  )
}

export default function PeriodChart({ view, dayLabel, height = 340 }: { view: PeriodView; dayLabel: string; height?: number }) {
  return (
    <div className="chart-box" style={{ height }}>
      <ResponsiveContainer width="100%" height="100%">
        {view.kind === 'daily' ? (
          <ComposedChart data={view.points} margin={margin}>
            {grid}
            <XAxis dataKey="label" {...axis} tickMargin={10} interval="preserveStartEnd" />
            {yAxis}
            <Tooltip content={<HourTip dayLabel={dayLabel} />} cursor={{ fill: 'var(--chart-hover)' }} />
            <Bar dataKey="cur" radius={[4, 4, 0, 0]} maxBarSize={30} isAnimationActive={false} label={<PeakLabel points={view.points} />}>
              {view.points.map(p => <Cell key={p.hour} fill={CUR} fillOpacity={p.peak ? 1 : 0.55} />)}
            </Bar>
            <Line type="monotone" dataKey="avg" stroke={AVG} strokeWidth={2} dot={{ r: 4, fill: 'var(--chart-dot)', stroke: AVG, strokeWidth: 2 }}
              activeDot={{ r: 5, fill: 'var(--chart-dot)', stroke: AVG, strokeWidth: 2 }} isAnimationActive={false} />
          </ComposedChart>
        ) : view.kind === 'weekly' ? (
          <LineChart data={view.points.map((p, i) => ({ ...p, i }))} margin={margin}>
            {grid}
            <XAxis dataKey="label" {...axis} tickMargin={10} />
            {yAxis}
            <Tooltip content={<WeekTip lines={view.lines} />} cursor={{ stroke: 'var(--chart-cursor)', strokeDasharray: '4 4', strokeWidth: 1 }} />
            {view.lines.map(l => (
              <Line key={l.key} type="monotone" dataKey={l.key} stroke={weekColor(l.n - 1)} strokeWidth={2} connectNulls={false}
                dot={{ r: 4, fill: 'var(--chart-dot)', stroke: weekColor(l.n - 1), strokeWidth: 2 }}
                activeDot={{ r: 5, fill: 'var(--chart-dot)', stroke: weekColor(l.n - 1), strokeWidth: 2 }} isAnimationActive={false} />
            ))}
          </LineChart>
        ) : (
          <BarChart data={view.points} margin={margin}>
            {grid}
            <XAxis dataKey="label" {...axis} tickMargin={10} interval={0} />
            {yAxis}
            <Tooltip content={<MonthTip />} cursor={{ fill: 'var(--chart-hover)' }} />
            <Bar dataKey="cur" radius={[4, 4, 0, 0]} maxBarSize={44} isAnimationActive={false}>
              {view.points.map(p => <Cell key={p.month} fill={CUR} fillOpacity={p.now ? 0.55 : 1} />)}
            </Bar>
          </BarChart>
        )}
      </ResponsiveContainer>
    </div>
  )
}
