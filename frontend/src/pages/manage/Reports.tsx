import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Banknote, Receipt, ShoppingBag, CalendarDays, Coins, Percent, Trash2, TrendingUp, TicketPercent } from 'lucide-react'
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { Reports as R } from '../../api'
import type { DailySale, DiscountReport, MarginItem } from '../../api'
import KpiCard from '../../components/KpiCard'
import SalesChart, { ChartLegend } from '../../components/charts/SalesChart'
import type { Point } from '../../components/charts/SalesChart'
import { Card, DataTable, DateRangePicker, EmptyState, PageHeader, Pill, QueryState, SegmentedControl } from '../../components/ui'
import { compactMoney, foodCostTone, isoDay, money, pctChange, qty, shortDate, unitName } from '../../lib/format'
import { t, usePageTitle } from '../../i18n'

const short = shortDate

const periods = () => ['7', '30', '90'].map(v => ({ value: v, label: t('dashboard:reports.days', { count: Number(v) }) }))
const fcPill = (p: number | null) => p == null ? <span className="faint">-</span> : <Pill tone={foodCostTone(p)} plain>{p}%</Pill>

function MarginsTab() {
  const [days, setDays] = useState('30')
  const q = useQuery({ queryKey: ['margins', days], queryFn: () => R.margins(Number(days)) })
  const m = q.data
  const items = m?.items ?? []
  const sold = items.filter(i => i.sold > 0)
  const top = sold.slice(0, 5); const bottom = [...sold].sort((a, b) => a.profit - b.profit).slice(0, 5)
  const List = ({ title, rows }: { title: string; rows: MarginItem[] }) => (
    <Card title={title}><div className="top-list" style={{ paddingTop: 14 }}>
      {rows.length === 0 && <EmptyState text={t('dashboard:reports.noSales')} />}
      {rows.map(r => <div className="top-row" key={r.id}><div className="txt"><b>{r.name}</b><span>{t('dashboard:reports.soldLine', { sold: r.sold, pct: r.food_cost_pct ?? '-' })}</span></div><b className={r.profit < 0 ? 'var-neg' : ''}>{money(r.profit)}</b></div>)}
    </div></Card>
  )
  return (
    <div className="stack" style={{ gap: 16 }}>
      <div className="row"><SegmentedControl aria-label={t('dashboard:sales.period')} value={days} onChange={setDays} options={periods()} /></div>
      <div className="kpis">
        <KpiCard icon={<Banknote />} label={t('dashboard:reports.revenue')} value={m ? money(m.revenue) : null} />
        <KpiCard icon={<Coins />} label={t('dashboard:reports.cogs')} value={m ? money(m.cost) : null} />
        <KpiCard icon={<TrendingUp />} label={t('dashboard:reports.profit')} value={m ? money(m.profit) : null} />
        <KpiCard icon={<Percent />} label={t('dashboard:reports.foodCost')} value={m ? (m.food_cost_pct == null ? '-' : `${m.food_cost_pct}%`) : null} note={t('dashboard:reports.target')} />
      </div>
      {q.error ? <div className="card"><EmptyState error text={q.error.message} /></div> : (
        <>
          <div className="grid2" style={{ alignItems: 'start' }}><List title={t('dashboard:reports.topMargin')} rows={top} /><List title={t('dashboard:reports.lowMargin')} rows={bottom} /></div>
          <DataTable<MarginItem> title={t('dashboard:reports.perDish')} rows={q.data?.items} loading={q.isLoading} error={q.error} onRetry={() => void q.refetch()} rowKey={i => i.id} empty={t('dashboard:reports.noSales')} search={i => i.name}
            columns={[
              { key: 'n', header: t('dashboard:reports.dish'), sort: i => i.name, render: i => <b>{i.name}</b> },
              { key: 's', header: t('dashboard:reports.sold'), num: true, sort: i => i.sold, render: i => i.sold },
              { key: 'r', header: t('dashboard:reports.revenue'), num: true, sort: i => i.revenue, render: i => money(i.revenue) },
              { key: 'cp', header: t('dashboard:reports.costPortion'), num: true, sort: i => i.cost_per_portion, render: i => money(i.cost_per_portion) },
              { key: 'c', header: t('dashboard:reports.cost'), num: true, sort: i => i.cost, render: i => money(i.cost) },
              { key: 'p', header: t('dashboard:reports.profitCol'), num: true, sort: i => i.profit, render: i => <b>{money(i.profit)}</b> },
              { key: 'f', header: t('dashboard:reports.foodCost'), num: true, sort: i => i.food_cost_pct ?? 0, render: i => fcPill(i.food_cost_pct) },
            ]} />
        </>
      )}
    </div>
  )
}

function WasteTab() {
  const [days, setDays] = useState('30')
  const q = useQuery({ queryKey: ['waste', days], queryFn: () => R.waste(Number(days)) })
  const w = q.data
  const rows = (w?.items ?? []).slice().sort((a, b) => b.value - a.value)
  return (
    <div className="stack" style={{ gap: 16 }}>
      <div className="row"><SegmentedControl aria-label={t('dashboard:sales.period')} value={days} onChange={setDays} options={periods()} /></div>
      <div className="kpis" style={{ gridTemplateColumns: 'repeat(2, 1fr)' }}>
        <KpiCard icon={<Trash2 />} label={t('dashboard:reports.wasteValue')} value={w ? money(w.total_value) : null} note={w ? t('dashboard:reports.since', { date: shortDate(w.since) }) : undefined} warn={!!w?.total_value} />
        <KpiCard icon={<Receipt />} label={t('dashboard:reports.wastedCount')} value={w ? String(w.items.length) : null} />
      </div>
      <Card title={t('dashboard:reports.wasteBy')}>
        <QueryState loading={q.isLoading} error={q.error} onRetry={() => void q.refetch()}>
          {rows.length === 0 ? <EmptyState text={t('dashboard:reports.wasteNone')} /> : (
            <div className="chart-box" style={{ height: Math.max(220, rows.slice(0, 10).length * 44 + 40) }}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={rows.slice(0, 10)} layout="vertical" margin={{ top: 8, right: 24, left: 8, bottom: 0 }}>
                  <CartesianGrid stroke="var(--chart-grid)" strokeDasharray="3 4" horizontal={false} />
                  <XAxis type="number" axisLine={false} tickLine={false} tick={{ fill: 'var(--chart-axis)', fontSize: 13 }} tickFormatter={v => compactMoney(v)} />
                  <YAxis type="category" dataKey="name" axisLine={false} tickLine={false} width={130} tick={{ fill: 'var(--chart-axis-2)', fontSize: 13 }} />
                  <Tooltip cursor={{ fill: 'var(--chart-hover)' }} formatter={v => money(Number(v))} labelStyle={{ fontWeight: 500 }} />
                  <Bar dataKey="value" name={t('dashboard:reports.value')} fill="var(--chart-cur)" radius={[0, 6, 6, 0]} barSize={18} isAnimationActive={false} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </QueryState>
      </Card>
      {rows.length > 0 && (
        <DataTable title={t('dashboard:reports.wasteDetail')} rows={rows} rowKey={i => i.ingredient_id} compact
          columns={[{ key: 'n', header: t('dashboard:reports.ingredient'), render: i => <b>{i.name}</b> }, { key: 'q', header: t('dashboard:reports.quantity'), num: true, render: i => `${qty(i.qty)} ${unitName(i.unit)}` }, { key: 'v', header: t('dashboard:reports.value'), num: true, sort: i => i.value, render: i => money(i.value) }]} />
      )}
    </div>
  )
}

function DiscountsTab() {
  const [days, setDays] = useState('30')
  const q = useQuery({ queryKey: ['discounts', days], queryFn: () => R.discounts(Number(days)) })
  const d = q.data
  return (
    <div className="stack" style={{ gap: 16 }}>
      <div className="row"><SegmentedControl aria-label={t('dashboard:sales.period')} value={days} onChange={setDays} options={periods()} /></div>
      <div className="kpis" style={{ gridTemplateColumns: 'repeat(3, 1fr)' }}>
        <KpiCard icon={<TicketPercent />} label={t('dashboard:reports.givenAway')} value={d ? money(d.total_discount) : null} note={d?.discount_pct != null ? t('dashboard:reports.ofSales', { pct: d.discount_pct }) : undefined} />
        <KpiCard icon={<ShoppingBag />} label={t('dashboard:reports.withCode')} value={d ? `${d.orders_with_code} / ${d.orders}` : null} />
        <KpiCard icon={<Receipt />} label={t('dashboard:reports.avgWithCode')} value={d ? money(d.orders_with_code ? d.items.reduce((a, i) => a + Number(i.revenue), 0) / d.orders_with_code : 0) : null} note={d && d.orders ? t('dashboard:reports.avgAll', { amount: money(Number(d.revenue) / d.orders) }) : undefined} />
      </div>
      <DataTable<DiscountReport['items'][number]> title={t('dashboard:reports.byCode')} rows={d?.items} loading={q.isLoading} error={q.error} onRetry={() => void q.refetch()} rowKey={i => i.id} empty={t('dashboard:reports.noDiscounts')}
        columns={[
          { key: 'c', header: t('dashboard:reports.code'), sort: i => i.code, render: i => <b style={{ fontFamily: 'ui-monospace, monospace', letterSpacing: '.04em' }}>{i.code}</b> },
          { key: 'v', header: t('dashboard:reports.offer'), render: i => i.kind === 'percent' ? `${Number(i.value)}%` : money(i.value) },
          { key: 'u', header: t('dashboard:reports.uses'), num: true, sort: i => i.uses, render: i => i.uses },
          { key: 'd', header: t('dashboard:reports.givenAway'), num: true, sort: i => Number(i.discount), render: i => <b>{money(i.discount)}</b> },
          { key: 'r', header: t('dashboard:reports.salesWith'), num: true, sort: i => Number(i.revenue), render: i => money(i.revenue) },
          { key: 'a', header: t('dashboard:reports.avg'), num: true, sort: i => Number(i.avg_order), render: i => money(i.avg_order) },
        ]} />
    </div>
  )
}

export default function ReportsPage() {
  usePageTitle(t('dashboard:reports.title'))
  const [tab, setTab] = useState<'sales' | 'margins' | 'waste' | 'discounts'>('sales')
  const [from, setFrom] = useState(isoDay(new Date(Date.now() - 13 * 86400000)))
  const [to, setTo] = useState(isoDay(new Date()))
  return (
    <>
      <PageHeader>
        <SegmentedControl aria-label={t('dashboard:reports.report')} value={tab} onChange={setTab} options={[{ value: 'sales', label: t('dashboard:reports.tabSales') }, { value: 'margins', label: t('dashboard:reports.tabMargins') }, { value: 'waste', label: t('dashboard:reports.tabWaste') }, { value: 'discounts', label: t('dashboard:reports.tabDiscounts') }]} />
        {tab === 'sales' && <><span className="spacer" /><DateRangePicker style={{ width: 300 }} aria-label={t('dashboard:reports.dateRange')} max={isoDay(new Date())} from={from} to={to} onChange={(a, b) => { setFrom(a); setTo(b) }} /></>}
      </PageHeader>
      {tab === 'sales' ? <SalesTab from={from} to={to} /> : tab === 'margins' ? <MarginsTab /> : tab === 'waste' ? <WasteTab /> : <DiscountsTab />}
    </>
  )
}

function SalesTab({ from, to }: { from: string; to: string }) {
  const days = Math.max(1, Math.round((new Date(to).getTime() - new Date(from).getTime()) / 86400000) + 1)
  const pFrom = isoDay(new Date(new Date(from).getTime() - days * 86400000)); const pTo = isoDay(new Date(new Date(from).getTime() - 86400000))
  const daily = useQuery({ queryKey: ['daily', from, to], queryFn: () => R.daily(from, to), enabled: !!from && !!to && days < 400 })
  const prev = useQuery({ queryKey: ['daily', pFrom, pTo], queryFn: () => R.daily(pFrom, pTo), enabled: !!from && !!to && days < 400 })
  const sum = useQuery({ queryKey: ['summary', to], queryFn: () => R.summary(to), enabled: !!to })
  const tot = (d?: DailySale[], k: 'revenue' | 'orders' = 'revenue') => d?.reduce((a, x) => a + Number(x[k]), 0) ?? 0
  const total = tot(daily.data), orders = tot(daily.data, 'orders')
  const mk = (k: 'revenue' | 'orders'): Point[] | undefined => daily.data?.map((d, i) => ({ label: short(d.day), cur: Number(d[k]), prev: Number(prev.data?.[i]?.[k] ?? 0), curLabel: short(d.day), prevLabel: prev.data?.[i] ? short(prev.data[i].day) : t('dashboard:chart.prev') }))
  return (
    <>
      <div className="kpis" style={{ gridTemplateColumns: 'repeat(4, 1fr)' }}>
        <KpiCard icon={<Banknote />} label={t('dashboard:reports.revRange')} value={daily.data ? money(total) : null} pct={prev.data ? pctChange(total, tot(prev.data)) : undefined} spark={daily.data?.slice(-10).map(d => Number(d.revenue))} />
        <KpiCard icon={<ShoppingBag />} label={t('dashboard:reports.ordRange')} value={daily.data ? String(orders) : null} pct={prev.data ? pctChange(orders, tot(prev.data, 'orders')) : undefined} spark={daily.data?.slice(-10).map(d => Number(d.orders))} />
        <KpiCard icon={<Receipt />} label={t('dashboard:reports.avg')} value={daily.data ? money(orders ? total / orders : 0) : null} />
        <KpiCard icon={<CalendarDays />} label={t('dashboard:reports.revOn', { date: shortDate(to) })} value={sum.data ? money(sum.data.revenue) : null} />
      </div>
      <div className="stack" style={{ gap: 16 }}>
        <Card title={t('dashboard:reports.salesCard')} right={<ChartLegend />}>
          <QueryState loading={daily.isLoading || prev.isLoading} error={daily.error} onRetry={() => void daily.refetch()}><SalesChart data={mk('revenue') ?? []} /></QueryState>
        </Card>
        <Card title={t('dashboard:reports.ordersCard')} right={<ChartLegend />}>
          <QueryState loading={daily.isLoading || prev.isLoading} error={daily.error}><SalesChart data={mk('orders') ?? []} unit="count" height={240} /></QueryState>
        </Card>
        <div className="grid2" style={{ alignItems: 'start' }}>
          <DataTable<DailySale> title={t('dashboard:reports.daily')} rows={daily.data ? [...daily.data].reverse() : undefined} loading={daily.isLoading} error={daily.error} rowKey={d => d.day} empty={t('dashboard:reports.noData')} compact
            columns={[{ key: 'd', header: t('dashboard:reports.day'), sort: d => d.day, render: d => d.day }, { key: 'o', header: t('dashboard:reports.orders'), num: true, sort: d => Number(d.orders), render: d => d.orders }, { key: 'r', header: t('dashboard:reports.revenue'), num: true, sort: d => Number(d.revenue), render: d => money(d.revenue) }]} />
          <DataTable title={t('dashboard:reports.topOn', { date: shortDate(to) })} rows={sum.data?.top_dishes} loading={sum.isLoading} error={sum.error} rowKey={d => d.name} empty={t('dashboard:reports.noSalesDay')} compact
            columns={[{ key: 'n', header: t('dashboard:reports.dish'), render: d => <b>{d.name}</b> }, { key: 'q', header: t('dashboard:reports.sold'), num: true, render: d => d.qty }, { key: 'r', header: t('dashboard:reports.revenue'), num: true, render: d => money(d.revenue) }]} />
        </div>
      </div>
    </>
  )
}
