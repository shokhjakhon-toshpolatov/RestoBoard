import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Banknote, Receipt, ShoppingBag, CalendarDays, Coins, Percent, Trash2, TrendingUp } from 'lucide-react'
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { Reports as R } from '../../api'
import type { DailySale, MarginItem } from '../../api'
import KpiCard from '../../components/KpiCard'
import SalesChart, { ChartLegend } from '../../components/charts/SalesChart'
import type { Point } from '../../components/charts/SalesChart'
import { Card, DataTable, DateRangePicker, EmptyState, PageHeader, Pill, QueryState, SegmentedControl } from '../../components/ui'
import { compactMoney, foodCostTone, isoDay, money, pctChange, qty } from '../../lib/format'

const short = (iso: string) => new Date(iso + 'T00:00:00').toLocaleDateString('en-GB', { day: '2-digit', month: 'short' })

const PERIODS = [{ value: '7', label: '7 days' }, { value: '30', label: '30 days' }, { value: '90', label: '90 days' }]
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
      {rows.length === 0 && <EmptyState text="No sales in this period" />}
      {rows.map(r => <div className="top-row" key={r.id}><div className="txt"><b>{r.name}</b><span>{r.sold} sold · food cost {r.food_cost_pct ?? '-'}%</span></div><b className={r.profit < 0 ? 'var-neg' : ''}>{money(r.profit)}</b></div>)}
    </div></Card>
  )
  return (
    <div className="stack" style={{ gap: 16 }}>
      <div className="row"><SegmentedControl aria-label="Period" value={days} onChange={setDays} options={PERIODS} /></div>
      <div className="kpis">
        <KpiCard icon={<Banknote />} label="Revenue" value={m ? money(m.revenue) : null} />
        <KpiCard icon={<Coins />} label="Cost of goods" value={m ? money(m.cost) : null} />
        <KpiCard icon={<TrendingUp />} label="Gross profit" value={m ? money(m.profit) : null} />
        <KpiCard icon={<Percent />} label="Food cost" value={m ? (m.food_cost_pct == null ? '-' : `${m.food_cost_pct}%`) : null} note="Target under 30%" />
      </div>
      {q.error ? <div className="card"><EmptyState error text={q.error.message} /></div> : (
        <>
          <div className="grid2" style={{ alignItems: 'start' }}><List title="Top margin" rows={top} /><List title="Lowest margin" rows={bottom} /></div>
          <DataTable<MarginItem> title="Margin per dish" rows={q.data?.items} loading={q.isLoading} error={q.error} onRetry={() => void q.refetch()} rowKey={i => i.id} empty="No sales in this period" search={i => i.name}
            columns={[
              { key: 'n', header: 'Dish', sort: i => i.name, render: i => <b>{i.name}</b> },
              { key: 's', header: 'Sold', num: true, sort: i => i.sold, render: i => i.sold },
              { key: 'r', header: 'Revenue', num: true, sort: i => i.revenue, render: i => money(i.revenue) },
              { key: 'cp', header: 'Cost / portion', num: true, sort: i => i.cost_per_portion, render: i => money(i.cost_per_portion) },
              { key: 'c', header: 'Cost', num: true, sort: i => i.cost, render: i => money(i.cost) },
              { key: 'p', header: 'Profit', num: true, sort: i => i.profit, render: i => <b>{money(i.profit)}</b> },
              { key: 'f', header: 'Food cost', num: true, sort: i => i.food_cost_pct ?? 0, render: i => fcPill(i.food_cost_pct) },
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
      <div className="row"><SegmentedControl aria-label="Period" value={days} onChange={setDays} options={PERIODS} /></div>
      <div className="kpis" style={{ gridTemplateColumns: 'repeat(2, 1fr)' }}>
        <KpiCard icon={<Trash2 />} label="Waste value" value={w ? money(w.total_value) : null} note={w ? `since ${w.since}` : undefined} warn={!!w?.total_value} />
        <KpiCard icon={<Receipt />} label="Ingredients wasted" value={w ? String(w.items.length) : null} />
      </div>
      <Card title="Waste by ingredient">
        <QueryState loading={q.isLoading} error={q.error} onRetry={() => void q.refetch()}>
          {rows.length === 0 ? <EmptyState text="No waste recorded in this period. Record waste from Batches & waste." /> : (
            <div className="chart-box" style={{ height: Math.max(220, rows.slice(0, 10).length * 44 + 40) }}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={rows.slice(0, 10)} layout="vertical" margin={{ top: 8, right: 24, left: 8, bottom: 0 }}>
                  <CartesianGrid stroke="#E3E7F0" strokeDasharray="3 4" horizontal={false} />
                  <XAxis type="number" axisLine={false} tickLine={false} tick={{ fill: '#9AA1B0', fontSize: 13 }} tickFormatter={v => compactMoney(v)} />
                  <YAxis type="category" dataKey="name" axisLine={false} tickLine={false} width={130} tick={{ fill: '#6B7385', fontSize: 13 }} />
                  <Tooltip cursor={{ fill: '#F6F8FD' }} formatter={v => money(Number(v))} labelStyle={{ fontWeight: 500 }} />
                  <Bar dataKey="value" name="Value" fill="#F47C7C" radius={[0, 6, 6, 0]} barSize={18} isAnimationActive={false} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </QueryState>
      </Card>
      {rows.length > 0 && (
        <DataTable title="Waste detail" rows={rows} rowKey={i => i.ingredient_id} compact
          columns={[{ key: 'n', header: 'Ingredient', render: i => <b>{i.name}</b> }, { key: 'q', header: 'Quantity', num: true, render: i => `${qty(i.qty)} ${i.unit}` }, { key: 'v', header: 'Value', num: true, sort: i => i.value, render: i => money(i.value) }]} />
      )}
    </div>
  )
}

export default function ReportsPage() {
  const [tab, setTab] = useState<'sales' | 'margins' | 'waste'>('sales')
  return (
    <>
      <PageHeader title="Reports">
        <SegmentedControl aria-label="Report" value={tab} onChange={setTab} options={[{ value: 'sales', label: 'Sales' }, { value: 'margins', label: 'Margins' }, { value: 'waste', label: 'Waste' }]} />
      </PageHeader>
      {tab === 'sales' ? <SalesTab /> : tab === 'margins' ? <MarginsTab /> : <WasteTab />}
    </>
  )
}

function SalesTab() {
  const [from, setFrom] = useState(isoDay(new Date(Date.now() - 13 * 86400000)))
  const [to, setTo] = useState(isoDay(new Date()))
  const days = Math.max(1, Math.round((new Date(to).getTime() - new Date(from).getTime()) / 86400000) + 1)
  const pFrom = isoDay(new Date(new Date(from).getTime() - days * 86400000)); const pTo = isoDay(new Date(new Date(from).getTime() - 86400000))
  const daily = useQuery({ queryKey: ['daily', from, to], queryFn: () => R.daily(from, to), enabled: !!from && !!to && days < 400 })
  const prev = useQuery({ queryKey: ['daily', pFrom, pTo], queryFn: () => R.daily(pFrom, pTo), enabled: !!from && !!to && days < 400 })
  const sum = useQuery({ queryKey: ['summary', to], queryFn: () => R.summary(to), enabled: !!to })
  const tot = (d?: DailySale[], k: 'revenue' | 'orders' = 'revenue') => d?.reduce((a, x) => a + Number(x[k]), 0) ?? 0
  const total = tot(daily.data), orders = tot(daily.data, 'orders')
  const mk = (k: 'revenue' | 'orders'): Point[] | undefined => daily.data?.map((d, i) => ({ label: short(d.day), cur: Number(d[k]), prev: Number(prev.data?.[i]?.[k] ?? 0), curLabel: short(d.day), prevLabel: prev.data?.[i] ? short(prev.data[i].day) : 'Previous' }))
  return (
    <>
      <div className="row" style={{ marginBottom: 16 }}>
        <DateRangePicker style={{ width: 300 }} aria-label="Date range" max={isoDay(new Date())} from={from} to={to} onChange={(a, b) => { setFrom(a); setTo(b) }} />
      </div>
      <div className="kpis" style={{ gridTemplateColumns: 'repeat(4, 1fr)' }}>
        <KpiCard icon={<Banknote />} label="Revenue in range" value={daily.data ? money(total) : null} pct={prev.data ? pctChange(total, tot(prev.data)) : undefined} spark={daily.data?.slice(-10).map(d => Number(d.revenue))} />
        <KpiCard icon={<ShoppingBag />} label="Orders in range" value={daily.data ? String(orders) : null} pct={prev.data ? pctChange(orders, tot(prev.data, 'orders')) : undefined} spark={daily.data?.slice(-10).map(d => Number(d.orders))} />
        <KpiCard icon={<Receipt />} label="Average ticket" value={daily.data ? money(orders ? total / orders : 0) : null} />
        <KpiCard icon={<CalendarDays />} label={`Revenue on ${to}`} value={sum.data ? money(sum.data.revenue) : null} />
      </div>
      <div className="stack" style={{ gap: 16 }}>
        <Card title="Sales" right={<ChartLegend cur="This period" prev="Previous period" />}>
          <QueryState loading={daily.isLoading || prev.isLoading} error={daily.error} onRetry={() => void daily.refetch()}><SalesChart data={mk('revenue') ?? []} /></QueryState>
        </Card>
        <Card title="Orders" right={<ChartLegend cur="This period" prev="Previous period" />}>
          <QueryState loading={daily.isLoading || prev.isLoading} error={daily.error}><SalesChart data={mk('orders') ?? []} unit="count" height={240} /></QueryState>
        </Card>
        <div className="grid2" style={{ alignItems: 'start' }}>
          <DataTable<DailySale> title="Daily breakdown" rows={daily.data ? [...daily.data].reverse() : undefined} loading={daily.isLoading} error={daily.error} rowKey={d => d.day} empty="No data" compact
            columns={[{ key: 'd', header: 'Day', sort: d => d.day, render: d => d.day }, { key: 'o', header: 'Orders', num: true, sort: d => Number(d.orders), render: d => d.orders }, { key: 'r', header: 'Revenue', num: true, sort: d => Number(d.revenue), render: d => money(d.revenue) }]} />
          <DataTable title={`Top dishes on ${to}`} rows={sum.data?.top_dishes} loading={sum.isLoading} error={sum.error} rowKey={d => d.name} empty="No sales on this day" compact
            columns={[{ key: 'n', header: 'Dish', render: d => <b>{d.name}</b> }, { key: 'q', header: 'Sold', num: true, render: d => d.qty }, { key: 'r', header: 'Revenue', num: true, render: d => money(d.revenue) }]} />
        </div>
      </div>
    </>
  )
}
