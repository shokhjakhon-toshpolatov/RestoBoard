import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Banknote, Receipt, ShoppingBag, CalendarDays } from 'lucide-react'
import { Reports as R } from '../../api'
import type { DailySale } from '../../api'
import KpiCard from '../../components/KpiCard'
import SalesChart, { ChartLegend } from '../../components/charts/SalesChart'
import type { Point } from '../../components/charts/SalesChart'
import { Card, DataTable, Input, PageHeader, QueryState } from '../../components/ui'
import { isoDay, money, pctChange } from '../../lib/format'

const short = (iso: string) => new Date(iso + 'T00:00:00').toLocaleDateString('en-GB', { day: '2-digit', month: 'short' })

export default function ReportsPage() {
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
      <PageHeader title="Reports">
        <div className="row"><span className="muted">From</span><Input style={{ width: 150 }} type="date" value={from} onChange={e => setFrom(e.target.value)} /><span className="muted">to</span><Input style={{ width: 150 }} type="date" value={to} onChange={e => setTo(e.target.value)} /></div>
      </PageHeader>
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
