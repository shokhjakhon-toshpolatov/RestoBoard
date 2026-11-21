import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { compactMoney, money } from '../../lib/format'
import { t } from '../../i18n'

export interface Point { label: string; cur: number; prev: number; curLabel?: string; prevLabel?: string }
const PREV = 'var(--chart-prev)', CUR = 'var(--chart-cur)'

function Tip({ active, payload, unit }: { active?: boolean; payload?: { payload: Point }[]; unit: 'money' | 'count' }) {
  if (!active || !payload?.length) return null
  const p = payload[0].payload
  const f = (n: number) => (unit === 'money' ? money(n) : String(n))
  return (
    <div className="chart-tip">
      <b>{t('dashboard:chart.total')}</b>
      <div className="tr"><i style={{ background: CUR }} />{p.curLabel ?? p.label}<strong>{f(p.cur)}</strong></div>
      <div className="tr" style={{ marginTop: 4 }}><i style={{ background: PREV }} />{p.prevLabel ?? t('dashboard:chart.prev')}<strong>{f(p.prev)}</strong></div>
    </div>
  )
}
const dot = (color: string) => (p: { cx?: number; cy?: number; index?: number }) => (
  <circle key={p.index} cx={p.cx} cy={p.cy} r={3.5} fill="var(--chart-dot)" stroke={color} strokeWidth={1.5} />
)

export default function SalesChart({ data, height = 340, unit = 'money', curName = '', prevName = '' }: { data: Point[]; height?: number; unit?: 'money' | 'count'; curName?: string; prevName?: string }) {
  void curName; void prevName
  return (
    <div className="chart-box" style={{ height }}>
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 12, right: 16, left: 0, bottom: 0 }}>
          <defs>
            <linearGradient id="gPrev" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor={PREV} stopOpacity={'var(--chart-area-op)' as unknown as number} /><stop offset="100%" stopColor={PREV} stopOpacity={0} /></linearGradient>
            <linearGradient id="gCur" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor={CUR} stopOpacity={'var(--chart-area-op)' as unknown as number} /><stop offset="100%" stopColor={CUR} stopOpacity={0} /></linearGradient>
          </defs>
          <CartesianGrid stroke="var(--chart-grid)" strokeDasharray="3 4" />
          <XAxis dataKey="label" axisLine={false} tickLine={false} tick={{ fill: 'var(--chart-axis)', fontSize: 13 }} tickMargin={10} interval="preserveStartEnd" />
          <YAxis axisLine={false} tickLine={false} tick={{ fill: 'var(--chart-axis)', fontSize: 13, width: 80 }} width={64} tickFormatter={v => (unit === 'money' ? compactMoney(v) : String(v))} />
          <Tooltip content={<Tip unit={unit} />} cursor={{ stroke: 'var(--chart-cursor)', strokeDasharray: '4 4', strokeWidth: 1 }} />
          <Area type="monotone" dataKey="prev" stroke={PREV} strokeWidth={2} fill="url(#gPrev)" dot={dot(PREV)} activeDot={{ r: 5, fill: 'var(--chart-dot)', stroke: PREV, strokeWidth: 2 }} isAnimationActive={false} />
          <Area type="monotone" dataKey="cur" stroke={CUR} strokeWidth={2} fill="url(#gCur)" dot={dot(CUR)} activeDot={{ r: 5, fill: 'var(--chart-dot)', stroke: CUR, strokeWidth: 2 }} isAnimationActive={false} />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  )
}

export function ChartLegend({ cur = t('dashboard:chart.cur'), prev = t('dashboard:chart.prevPeriod') }: { cur?: string; prev?: string }) {
  return <div className="legend"><span>{prev}<i style={{ background: PREV }} /></span><span>{cur}<i style={{ background: CUR }} /></span></div>
}
