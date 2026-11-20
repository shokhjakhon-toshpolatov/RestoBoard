import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Admin } from '../../api'
import type { Order } from '../../api'
import { Button, DataTable, Drawer, PageHeader, Pill, SegmentedControl, statusTone, useToast } from '../../components/ui'
import { dateTime, money, orderCode, STATUS_LABEL, time } from '../../lib/format'
import { productOf } from './Overview'

export default function Orders() {
  const [channel, setChannel] = useState('')
  const [open, setOpen] = useState<Order | null>(null)
  const qc = useQueryClient(); const toast = useToast()
  const q = useQuery({ queryKey: ['admin-orders', channel], queryFn: () => Admin.orders({ channel, limit: 200 }), refetchInterval: 10000 })
  const pay = useMutation({
    mutationFn: (v: { id: number; m: 'cash' | 'card' }) => Admin.pay(v.id, v.m),
    onSuccess: () => { toast('Marked as paid'); setOpen(null); void qc.invalidateQueries({ queryKey: ['admin-orders'] }) },
    onError: (e: Error) => toast(e.message, 'error'),
  })
  const where = (o: Order) => o.channel === 'delivery' ? 'Delivery' : o.channel === 'pickup' ? `Pickup ${o.pickup_at ? time(o.pickup_at) : 'ASAP'}` : `Table ${o.table_no}`
  return (
    <>
      <PageHeader title="Orders">
        <SegmentedControl aria-label="Channel" value={channel} onChange={setChannel} options={[{ value: '', label: 'All' }, { value: 'dine_in', label: 'Dine-in' }, { value: 'pickup', label: 'Pickup' }, { value: 'delivery', label: 'Delivery' }]} />
      </PageHeader>
      <DataTable<Order> title="All orders" rows={q.data} loading={q.isLoading} error={q.error} onRetry={() => void q.refetch()} empty="No orders match" rowKey={o => o.id} onRowClick={setOpen} checkboxes
        search={o => `${orderCode(o.id)} ${o.customer_name ?? ''} ${productOf(o)}`}
        filters={Object.entries(STATUS_LABEL).map(([k, v]) => ({ label: v, test: (o: Order) => o.status === k }))}
        kebab={o => [{ label: 'View details', onClick: () => setOpen(o) }]}
        columns={[
          { key: 'id', header: 'Order Id', sort: o => o.id, render: o => <b>{orderCode(o.id)}</b> },
          { key: 'c', header: 'Customer', render: o => o.customer_name ?? <span className="faint">Guest</span> },
          { key: 'p', header: 'Product', render: productOf },
          { key: 'ch', header: 'Channel', render: where },
          { key: 't', header: 'Date & Time', sort: o => o.created_at, render: o => dateTime(o.created_at) },
          { key: 'pay', header: 'Payment', render: o => o.paid ? <Pill tone="green" plain>{o.payment_method === 'online_mock' ? 'Online' : (o.payment_method ?? 'Paid')}</Pill> : <span className="faint">Unpaid</span> },
          { key: 'a', header: 'Amount', sort: o => Number(o.total), render: o => money(o.total) },
          { key: 's', header: 'Status', render: o => <Pill tone={statusTone(o.status)}>{STATUS_LABEL[o.status]}</Pill> },
        ]} />
      {open && (
        <Drawer title={orderCode(open.id)} onClose={() => setOpen(null)}
          footer={!open.paid && open.status !== 'cancelled' ? <><Button disabled={pay.isPending} onClick={() => pay.mutate({ id: open.id, m: 'card' })}>Paid by card</Button><Button variant="primary" disabled={pay.isPending} onClick={() => pay.mutate({ id: open.id, m: 'cash' })}>Paid in cash</Button></> : undefined}>
          <div className="row"><Pill tone={statusTone(open.status)}>{STATUS_LABEL[open.status]}</Pill><span className="muted">{where(open)}</span></div>
          {open.customer_name && <p><b>{open.customer_name}</b>{open.customer_phone ? `, ${open.customer_phone}` : ''}</p>}
          {open.delivery_address && <p className="muted">{open.delivery_address}</p>}
          <div className="receipt">
            {open.items.map((l, i) => <div key={i}><span>{l.qty} × {l.name}</span><span>{money(l.qty * l.unit_price)}</span></div>)}
            {!!open.delivery_fee && <div><span>Delivery</span><span>{money(open.delivery_fee)}</span></div>}
            <div className="tot"><span>Total</span><span>{money(open.total)}</span></div>
          </div>
          {open.note && <div className="t-note">Note: {open.note}</div>}
        </Drawer>
      )}
    </>
  )
}
