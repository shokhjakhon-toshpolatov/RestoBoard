import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Admin } from '../../api'
import type { Order } from '../../api'
import { Button, DataTable, Drawer, PageHeader, Pill, SegmentedControl, statusTone, useToast } from '../../components/ui'
import { channelLabel, dateTime, money, orderCode, statusLabel, STATUS_KEYS, tableName, time } from '../../lib/format'
import { t, usePageTitle } from '../../i18n'
import { productOf } from './Overview'

export default function Orders() {
  const [channel, setChannel] = useState('')
  const [open, setOpen] = useState<Order | null>(null)
  const qc = useQueryClient(); const toast = useToast()
  usePageTitle(t('ops:orders.title'))
  const q = useQuery({ queryKey: ['admin-orders', channel], queryFn: () => Admin.orders({ channel, limit: 200 }), refetchInterval: 10000 })
  const pay = useMutation({
    mutationFn: (v: { id: number; m: 'cash' | 'card' }) => Admin.pay(v.id, v.m),
    onSuccess: () => { toast(t('ops:orders.paid')); setOpen(null); void qc.invalidateQueries({ queryKey: ['admin-orders'] }) },
    onError: (e: Error) => toast(e.message, 'error'),
  })
  const where = (o: Order) => o.channel === 'delivery' ? channelLabel('delivery') : o.channel === 'pickup' ? t('ops:orders.pickupAt', { time: o.pickup_at ? time(o.pickup_at) : t('ops:orders.asap') }) : tableName(o.table_no)
  return (
    <>
      <PageHeader title={t('ops:orders.title')}>
        <SegmentedControl aria-label={t('ops:orders.channel')} value={channel} onChange={setChannel} options={[{ value: '', label: t('common:actions.all') }, { value: 'dine_in', label: channelLabel('dine_in') }, { value: 'pickup', label: channelLabel('pickup') }, { value: 'delivery', label: channelLabel('delivery') }]} />
      </PageHeader>
      <DataTable<Order> title={t('ops:orders.all')} rows={q.data} loading={q.isLoading} error={q.error} onRetry={() => void q.refetch()} empty={t('ops:orders.empty')} rowKey={o => o.id} onRowClick={setOpen} checkboxes
        search={o => `${orderCode(o.id)} ${o.customer_name ?? ''} ${productOf(o)}`}
        filters={STATUS_KEYS.map(k => ({ label: statusLabel(k), test: (o: Order) => o.status === k }))}
        kebab={o => [{ label: t('ops:orders.details'), onClick: () => setOpen(o) }]}
        columns={[
          { key: 'id', header: t('dashboard:col.id'), sort: o => o.id, render: o => <b>{orderCode(o.id)}</b> },
          { key: 'c', header: t('dashboard:col.customer'), render: o => o.customer_name ?? <span className="faint">{t('common:actions.guest')}</span> },
          { key: 'p', header: t('dashboard:col.product'), render: productOf },
          { key: 'ch', header: t('dashboard:col.channel'), render: where },
          { key: 't', header: t('dashboard:col.when'), sort: o => o.created_at, render: o => dateTime(o.created_at) },
          { key: 'pay', header: t('dashboard:col.payment'), render: o => o.paid ? <Pill tone="green" plain>{o.payment_method ? t(`common:payment.${o.payment_method}`) : t('common:payment.paid')}</Pill> : <span className="faint">{t('common:payment.unpaid')}</span> },
          { key: 'a', header: t('dashboard:col.amount'), sort: o => Number(o.total), render: o => money(o.total) },
          { key: 's', header: t('dashboard:col.status'), render: o => <Pill tone={statusTone(o.status)}>{statusLabel(o.status)}</Pill> },
        ]} />
      {open && (
        <Drawer title={orderCode(open.id)} onClose={() => setOpen(null)}
          footer={!open.paid && open.status !== 'cancelled' ? <><Button disabled={pay.isPending} onClick={() => pay.mutate({ id: open.id, m: 'card' })}>{t('ops:orders.byCard')}</Button><Button variant="primary" disabled={pay.isPending} onClick={() => pay.mutate({ id: open.id, m: 'cash' })}>{t('ops:orders.byCash')}</Button></> : undefined}>
          <div className="row"><Pill tone={statusTone(open.status)}>{statusLabel(open.status)}</Pill><span className="muted">{where(open)}</span></div>
          {open.customer_name && <p><b>{open.customer_name}</b>{open.customer_phone ? `, ${open.customer_phone}` : ''}</p>}
          {open.delivery_address && <p className="muted">{open.delivery_address}</p>}
          <div className="receipt">
            {open.items.map((l, i) => <div key={i}><span>{l.qty} × {l.name}</span><span>{money(l.qty * l.unit_price)}</span></div>)}
            {!!open.delivery_fee && <div><span>{t('ops:orders.delivery')}</span><span>{money(open.delivery_fee)}</span></div>}
            <div className="tot"><span>{t('ops:orders.total')}</span><span>{money(open.total)}</span></div>
          </div>
          {open.note && <div className="t-note">{t('ops:orders.note', { note: open.note })}</div>}
        </Drawer>
      )}
    </>
  )
}
