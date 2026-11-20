import { useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Boxes, Coins, LineChart, RefreshCw, ShoppingBag, Receipt } from 'lucide-react'
import { Admin, Public, Reports } from '../../api'
import type { Order } from '../../api'
import KpiCard from '../../components/KpiCard'
import SalesChart, { ChartLegend } from '../../components/charts/SalesChart'
import { Card, DataTable, DishPlaceholder, EmptyState, IconButton, Pill, SegmentedControl, Skeleton, statusTone } from '../../components/ui'
import { dateTime, isoDay, money, orderCode, pctChange, STATUS_LABEL } from '../../lib/format'
import { RANGES, useSalesSeries } from './series'
import type { Range } from './series'

export const productOf = (o: Order) => o.items.length ? `${o.items[0].name}${o.items.length > 1 ? ` +${o.items.length - 1}` : ''}` : '-'
const where = (o: Order) => o.channel === 'delivery' ? 'Delivery' : o.channel === 'pickup' ? 'Pickup' : `Table ${o.table_no ?? '-'}`

export default function Overview() {
  const nav = useNavigate()
  const [range, setRange] = useState<Range>('daily')
  const today = isoDay(new Date()); const yest = isoDay(new Date(Date.now() - 86400000))
  const sToday = useQuery({ queryKey: ['summary', today], queryFn: () => Reports.summary(today), refetchInterval: 30000 })
  const sYest = useQuery({ queryKey: ['summary', yest, 'same-time'], queryFn: () => Reports.summary(yest, true), refetchInterval: 60000 })
  const sYestFull = useQuery({ queryKey: ['summary', yest], queryFn: () => Reports.summary(yest) })
  const low = useQuery({ queryKey: ['low'], queryFn: Reports.lowStock })
  const menu = useQuery({ queryKey: ['menu'], queryFn: () => Public.menu() })
  const orders = useQuery({ queryKey: ['admin-orders', 'recent'], queryFn: () => Admin.orders({ limit: 8 }), refetchInterval: 15000 })
  const spark = useSalesSeries('daily')
  const series = useSalesSeries(range)

  const s = sToday.data, y = sYest.data
  const lowN = low.data?.length
  const sparkRev = spark.points?.slice(-10).map(p => p.cur)
  const sparkOrd = useSalesSeries('daily', 'orders').points?.slice(-10).map(p => p.cur)
  const top = useMemo(() => {
    const m = new Map<string, { id?: number; name: string; qty: number }>()
    for (const d of [...(s?.top_dishes ?? []), ...(sYestFull.data?.top_dishes ?? [])] as { id?: number; name: string; qty: number }[]) {
      const e = m.get(d.name); if (e) e.qty += d.qty; else m.set(d.name, { id: d.id, name: d.name, qty: d.qty })
    }
    return [...m.values()].sort((a, b) => b.qty - a.qty).slice(0, 3)
  }, [s, sYestFull.data])
  const byName = (n: string) => menu.data?.items.find(i => i.name === n)
  const chg = pctChange(series.total, series.prevTotal)
  const periodWord = range === 'daily' ? 'day' : range === 'weekly' ? 'week' : 'month'

  return (
    <>
      <div className="dash-head">
        <h1>Dashboard</h1>
        {!!lowN && (
          <div className="notice-inline"><i />{lowN} {lowN === 1 ? 'ingredient is' : 'ingredients are'} low in stock<button onClick={() => nav('/manage/ingredients')}>View inventory</button></div>
        )}
      </div>
      <div className="kpis kpis-5">
        <KpiCard icon={<LineChart />} label="Today's sales" value={s ? money(s.revenue) : null} pct={s && y ? pctChange(Number(s.revenue), Number(y.revenue)) : undefined} spark={sparkRev} />
        <KpiCard icon={<ShoppingBag />} label="Total orders" value={s ? String(s.orders) : null} pct={s && y ? pctChange(Number(s.orders), Number(y.orders)) : undefined} spark={sparkOrd} />
        <KpiCard icon={<Receipt />} label="Average ticket" value={s ? money(s.avg_ticket) : null} pct={s && y ? pctChange(Number(s.avg_ticket), Number(y.avg_ticket)) : undefined} />
        <KpiCard icon={<Coins />} label="Gross profit" value={s?.gross_profit != null ? money(s.gross_profit) : s ? '-' : null} note={s?.food_cost_pct != null ? `Food cost ${s.food_cost_pct}%` : 'Food cost n/a'} />
        <KpiCard warn icon={<Boxes />} label="Low stock items" value={lowN === undefined ? null : String(lowN)} note="Needs restocking"
          action={<button className="chip-btn" onClick={() => nav('/manage/ingredients')}>View</button>} />
      </div>
      <div className="dash-grid">
        <Card title="Sales performance" right={<><ChartLegend /><SegmentedControl aria-label="Period" value={range} onChange={setRange} options={(Object.keys(RANGES) as Range[]).map(r => ({ value: r, label: RANGES[r].label }))} />
          <IconButton onClick={() => void series.q.refetch()} aria-label="Refresh"><RefreshCw /></IconButton></>}>
          <div className="chart-sum" style={{ paddingTop: 14 }}>
            {series.points ? <span className="big">{money(series.total)}</span> : <Skeleton w={160} h={30} />}
            {chg !== null && <span className={chg >= 0 ? 'up' : 'down'}>{chg >= 0 ? '↑' : '↓'} {Math.abs(chg).toFixed(0)}%</span>}
            <span className="since">since last {periodWord}</span>
            
          </div>
          {series.q.error ? <EmptyState error text={series.q.error.message} /> : series.points ? <SalesChart data={series.points} height={380} /> : <div style={{ padding: 20 }}><Skeleton h={340} /></div>}
        </Card>
        <Card title="Top selling products">
          <div className="top-list">
            {sToday.isLoading && [0, 1, 2].map(i => <Skeleton key={i} h={68} />)}
            {!sToday.isLoading && !top.length && <EmptyState text="No sales yet today or yesterday" />}
            {top.map(t => {
              const m = byName(t.name)
              return (
                <div className="top-row" key={t.name}>
                  {m?.image_url ? <img src={m.image_url} alt="" /> : <DishPlaceholder />}
                  <div className="txt"><b>{t.name}</b><span>{m ? money(m.price) : ''} · {t.qty} sold</span></div>
                </div>
              )
            })}
            <Link to="/manage/menu" className="btn btn-block" style={{ color: 'var(--text)' }}>View all</Link>
          </div>
        </Card>
      </div>
      <DataTable<Order> title="Recent orders" rows={orders.data} loading={orders.isLoading} error={orders.error} onRetry={() => void orders.refetch()} rowKey={o => o.id}
        search={o => `${orderCode(o.id)} ${o.customer_name ?? ''} ${productOf(o)}`} checkboxes
        filters={[{ label: 'Pending', test: o => o.status === 'pending' }, { label: 'In progress', test: o => ['accepted', 'preparing'].includes(o.status) }, { label: 'Completed', test: o => o.status === 'served' }]}
        kebab={() => [{ label: 'View in orders', onClick: () => nav('/manage/orders') }, { label: 'Open kitchen', onClick: () => nav('/kitchen') }]}
        columns={[
          { key: 'id', header: 'Order Id', sort: o => o.id, render: o => <b>{orderCode(o.id)}</b> },
          { key: 'c', header: 'Customer', render: o => o.customer_name ?? <span className="faint">Guest</span> },
          { key: 'p', header: 'Product', render: productOf },
          { key: 'ch', header: 'Channel', render: where },
          { key: 't', header: 'Date & Time', sort: o => o.created_at, render: o => dateTime(o.created_at) },
          { key: 'a', header: 'Amount', sort: o => Number(o.total), render: o => money(o.total) },
          { key: 's', header: 'Status', render: o => <Pill tone={statusTone(o.status)}>{o.status === 'accepted' ? 'In progress' : STATUS_LABEL[o.status]}</Pill> },
        ]} />
    </>
  )
}
