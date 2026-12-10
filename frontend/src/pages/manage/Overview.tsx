import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Boxes, ChevronLeft, ChevronRight, Coins, LineChart, RefreshCw, ShoppingBag, Receipt } from 'lucide-react'
import { Admin, Reports } from '../../api'
import type { Order } from '../../api'
import KpiCard from '../../components/KpiCard'
import SetupChecklist from '../../components/SetupChecklist'
import PeriodChart, { PeriodLegend } from '../../components/charts/PeriodChart'
import { Card, DataTable, DishPlaceholder, EmptyState, IconButton, Pill, SegmentedControl, Skeleton, statusTone } from '../../components/ui'
import { channelLabel, dateTime, isoDay, money, orderCode, pctChange, statusLabel } from '../../lib/format'
import { t, usePageTitle } from '../../i18n'
import { hourLabel, RANGES, rangeLabel, usePeriodSales, useSalesSeries } from './series'
import type { Range } from './series'

export const productOf = (o: Order) => o.items.length ? `${o.items[0].name}${o.items.length > 1 ? ` +${o.items.length - 1}` : ''}` : '-'
const where = (o: Order) => o.channel === 'delivery' || o.channel === 'pickup' ? channelLabel(o.channel) : t('dashboard:table', { n: o.table_no ?? '-' })

export default function Overview() {
  const nav = useNavigate()
  usePageTitle(t('dashboard:title'))
  const [range, setRange] = useState<Range>('daily')
  const [offset, setOffset] = useState(0)   // 0 = today / this month / this year; -1 = the one before, ...
  const pick = (r: Range) => { setRange(r); setOffset(0) }
  const today = isoDay(new Date()); const yest = isoDay(new Date(Date.now() - 86400000))
  const sToday = useQuery({ queryKey: ['summary', today], queryFn: () => Reports.summary(today), refetchInterval: 30000 })
  const sYest = useQuery({ queryKey: ['summary', yest, 'same-time'], queryFn: () => Reports.summary(yest, true), refetchInterval: 60000 })
  const low = useQuery({ queryKey: ['low'], queryFn: Reports.lowStock })
  const orders = useQuery({ queryKey: ['admin-orders', 'recent'], queryFn: () => Admin.orders({ limit: 8 }), refetchInterval: 15000 })
  const spark = useSalesSeries('daily')
  const series = usePeriodSales(range, offset)

  const s = sToday.data, y = sYest.data
  const lowN = low.data?.length
  const sparkRev = spark.points?.slice(-10).map(p => p.cur)
  const sparkOrd = useSalesSeries('daily', 'orders').points?.slice(-10).map(p => p.cur)
  const topQ = useQuery({ queryKey: ['top-dishes', 7], queryFn: () => Reports.topDishes(7, 5), refetchInterval: 60000 })
  const top = topQ.data?.items ?? []
  const chg = series.prevTotal ? pctChange(series.total, series.prevTotal) : null   // nothing to compare with: no %
  const dayLabel = series.isCurrent ? t('dashboard:sales.today') : series.title

  return (
    <>
      <SetupChecklist />
      <div className="kpis kpis-5">
        <KpiCard icon={<LineChart />} label={t('dashboard:kpi.today')} value={s ? money(s.revenue) : null} pct={s && y ? pctChange(Number(s.revenue), Number(y.revenue)) : undefined} spark={sparkRev} />
        <KpiCard icon={<ShoppingBag />} label={t('dashboard:kpi.orders')} value={s ? String(s.orders) : null} pct={s && y ? pctChange(Number(s.orders), Number(y.orders)) : undefined} spark={sparkOrd} />
        <KpiCard icon={<Receipt />} label={t('dashboard:kpi.avg')} value={s ? money(s.avg_ticket) : null} pct={s && y ? pctChange(Number(s.avg_ticket), Number(y.avg_ticket)) : undefined} />
        <KpiCard icon={<Coins />} label={t('dashboard:kpi.profit')} value={s?.gross_profit != null ? money(s.gross_profit) : s ? '-' : null} note={s?.food_cost_pct != null ? t('dashboard:kpi.foodCost', { pct: s.food_cost_pct }) : t('dashboard:kpi.foodCostNa')} />
        <KpiCard warn icon={<Boxes />} label={t('dashboard:kpi.low')} value={lowN === undefined ? null : String(lowN)} note={t('dashboard:kpi.restock')}
          action={<button className="chip-btn" onClick={() => nav('/manage/ingredients')}>{t('common:actions.view')}</button>} />
      </div>
      <div className="dash-grid">
        <Card title={t('dashboard:sales.title')} right={<><SegmentedControl aria-label={t('dashboard:sales.period')} value={range} onChange={pick} options={(Object.keys(RANGES) as Range[]).map(r => ({ value: r, label: rangeLabel(r) }))} />
          <IconButton onClick={series.refetch} aria-label={t('common:actions.refresh')}><RefreshCw /></IconButton></>}>
          <div className="chart-sum" style={{ paddingTop: 14 }}>
            {series.view ? <span className="big">{money(series.total)}</span> : <Skeleton w={160} h={30} />}
            {chg !== null && <span className={chg >= 0 ? 'up' : 'down'}>{chg >= 0 ? '↑' : '↓'} {Math.abs(chg).toFixed(0)}%</span>}
            <span className="since">{t(`dashboard:sales.${series.isCurrent ? 'now' : 'past'}_${range}`)}</span>
            <div className="period-nav">
              <IconButton onClick={() => setOffset(o => o - 1)} aria-label={t('dashboard:sales.earlier')}><ChevronLeft /></IconButton>
              <b>{series.title}</b>
              <IconButton onClick={() => setOffset(o => Math.min(0, o + 1))} disabled={series.isCurrent} aria-label={t('dashboard:sales.later')}><ChevronRight /></IconButton>
            </div>
          </div>
          {series.view?.kind === 'daily' && (series.view.peak || series.view.usualPeak) && (
            <div className="peak-note">
              {series.view.peak && <span>{t('dashboard:sales.peakAt', { from: hourLabel(series.view.peak.hour), to: hourLabel(series.view.peak.hour + 1), amount: money(series.view.peak.cur) })}</span>}
              {series.view.usualPeak && <span>{t('dashboard:sales.usualPeak', { from: hourLabel(series.view.usualPeak.hour), to: hourLabel(series.view.usualPeak.hour + 1) })}</span>}
            </div>
          )}
          {series.view && <PeriodLegend view={series.view} dayLabel={dayLabel} />}
          {series.error ? <EmptyState error text={series.error.message} /> : series.view ? <PeriodChart view={series.view} dayLabel={dayLabel} height={360} /> : <div style={{ padding: 20 }}><Skeleton h={340} /></div>}
        </Card>
        <Card title={t('dashboard:top.title')}>
          <div className="top-list">
            <p className="hint" style={{ marginTop: -6 }}>{t('dashboard:top.period', { days: 7 })}</p>
            {topQ.isLoading && [0, 1, 2].map(i => <Skeleton key={i} h={68} />)}
            {topQ.error && <EmptyState error text={(topQ.error as Error).message} />}
            {!topQ.isLoading && !topQ.error && !top.length && <EmptyState text={t('dashboard:top.none')} />}
            {top.map(d => (
              <div className="top-row" key={d.id}>
                {d.image_url ? <img src={d.image_url} alt="" /> : <DishPlaceholder />}
                <div className="txt"><b>{d.name}</b><span>{t('dashboard:top.sold', { price: money(d.price), qty: d.qty })}</span></div>
              </div>
            ))}
            <Link to="/manage/menu" className="btn btn-block" style={{ color: 'var(--text)' }}>{t('common:actions.viewAll')}</Link>
          </div>
        </Card>
      </div>
      <DataTable<Order> title={t('dashboard:recent.title')} rows={orders.data} loading={orders.isLoading} error={orders.error} onRetry={() => void orders.refetch()} rowKey={o => o.id}
        search={o => `${orderCode(o.id)} ${o.customer_name ?? ''} ${productOf(o)}`}
        filters={[{ label: t('dashboard:recent.pending'), test: o => o.status === 'pending' }, { label: t('dashboard:recent.progress'), test: o => ['accepted', 'preparing'].includes(o.status) }, { label: t('dashboard:recent.done'), test: o => o.status === 'served' }]}
        kebab={() => [{ label: t('dashboard:recent.inOrders'), onClick: () => nav('/manage/orders') }, { label: t('dashboard:recent.openKitchen'), onClick: () => nav('/kitchen') }]}
        columns={[
          { key: 'id', header: t('dashboard:col.id'), sort: o => o.id, render: o => <b>{orderCode(o.id)}</b> },
          { key: 'c', header: t('dashboard:col.customer'), render: o => o.customer_name ?? <span className="faint">{t('common:actions.guest')}</span> },
          { key: 'p', header: t('dashboard:col.product'), render: productOf },
          { key: 'ch', header: t('dashboard:col.channel'), render: where },
          { key: 't', header: t('dashboard:col.when'), sort: o => o.created_at, render: o => dateTime(o.created_at) },
          { key: 'a', header: t('dashboard:col.amount'), sort: o => Number(o.total), render: o => money(o.total) },
          { key: 's', header: t('dashboard:col.status'), render: o => <Pill tone={statusTone(o.status)}>{o.status === 'accepted' ? t('dashboard:recent.progress') : statusLabel(o.status)}</Pill> },
        ]} />
    </>
  )
}
