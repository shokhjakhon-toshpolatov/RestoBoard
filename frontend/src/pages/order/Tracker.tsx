import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, Check, Clock } from 'lucide-react'
import { Button, EmptyState, Pill, Skeleton, statusTone } from '../../components/ui'
import CustomerTop from '../../components/menu/CustomerTop'
import { Public } from '../../api'
import type { Order } from '../../api'
import { getToken } from '../../lib/orderTokens'
import { money, time, STATUS_LABEL } from '../../lib/format'

function stepsFor(o: Order): { key: string; label: string; at?: string | null }[] {
  const ch = o.channel ?? 'dine_in'
  const last = ch === 'delivery' ? 'Delivered' : ch === 'pickup' ? 'Picked up' : 'Served'
  const s = [
    { key: 'pending', label: 'Order received', at: o.created_at },
    { key: 'accepted', label: 'Accepted by the kitchen', at: o.accepted_at },
    { key: 'preparing', label: 'Being prepared' },
    { key: 'ready', label: ch === 'dine_in' ? 'Ready' : ch === 'pickup' ? 'Ready for pickup' : 'Ready, waiting for courier' },
  ]
  if (ch === 'delivery') s.push({ key: 'out_for_delivery', label: 'Out for delivery' })
  s.push({ key: 'served', label: last, at: o.served_at })
  return s
}

export function Tracker({ base }: { base: string }) {
  const { id } = useParams()
  const oid = Number(id)
  const token = getToken(oid)
  const qc = useQueryClient()
  const [err, setErr] = useState('')
  const q = useQuery({
    queryKey: ['order', oid],
    queryFn: () => Public.order(oid, token),
    enabled: !!token,
    refetchInterval: d => (d.state.data && ['served', 'cancelled'].includes(d.state.data.status) ? false : 4000),
  })
  const cancel = useMutation({
    mutationFn: () => Public.cancel(oid, token),
    onSuccess: () => { setErr(''); void qc.invalidateQueries({ queryKey: ['order', oid] }) },
    onError: (e: Error) => setErr(e.message),
  })
  const o = q.data

  return (
    <div className="customer"><div className="c-wrap" style={{ paddingBottom: 40 }}>
      <CustomerTop right={<Link to={base} className="btn btn-sm"><ArrowLeft />Menu</Link>} />
      {!token && <EmptyState error text="This order was placed on another device, so it cannot be opened here." />}
      {token && q.isLoading && <div className="stack c-pad"><Skeleton h={28} w="50%" /><Skeleton h={160} /></div>}
      {q.error && <EmptyState error text={q.error.message} action={<Button onClick={() => void q.refetch()}>Try again</Button>} />}
      {o && (
        <>
          <h1 className="c-title">{o.status === 'cancelled' ? 'Order cancelled' : o.status === 'served' ? 'Enjoy your order' : STATUS_LABEL[o.status] === 'Queued' ? 'Order accepted' : STATUS_LABEL[o.status]}</h1>
          <div className="row" style={{ padding: '6px 16px 0' }}>
            <Pill tone={statusTone(o.status)}>Order #{o.id}</Pill>
            <span className="muted">{o.channel === 'delivery' ? 'Delivery' : o.channel === 'pickup' ? `Pickup ${o.pickup_at ? time(o.pickup_at) : 'as soon as possible'}` : `Table ${o.table_no}`}</span>
          </div>
          {o.estimated_ready_at && !['ready', 'served', 'cancelled', 'out_for_delivery'].includes(o.status) && (
            <div className="eta-card"><Clock /><div><small>Estimated ready</small><b>about {time(o.estimated_ready_at)}</b></div><span>{Math.max(1, Math.round((new Date(o.estimated_ready_at).getTime() - Date.now()) / 60000))} min</span></div>
          )}
          <div className="card c-card">
            {o.status === 'cancelled' ? <p className="muted">This order was cancelled.</p> : (
              <ol className="steps">
                {(() => {
                  const st = stepsFor(o)
                  const idx = st.findIndex(s => s.key === o.status || (o.status === 'accepted' && s.key === 'accepted'))
                  return st.map((s, i) => {
                    const cls = o.status === 'served' || i < idx ? 'done' : i === idx ? 'now' : ''
                    return <li key={s.key} className={cls}><span className="dot">{cls === 'done' && <Check />}</span><span>{s.label}</span><span className="t">{s.at && cls !== '' ? time(s.at) : ''}</span></li>
                  })
                })()}
              </ol>
            )}
          </div>
          <div className="card c-card stack" style={{ gap: 10 }}>
            <div className="receipt">
              {o.items.map((l, i) => <div key={i}><span>{l.qty} × {l.name}</span><span>{money(l.qty * l.unit_price)}</span></div>)}
              {!!o.delivery_fee && <div><span>Delivery</span><span>{money(o.delivery_fee)}</span></div>}
              <div className="tot"><span>Total{o.paid ? ' (paid)' : ''}</span><span>{money(o.total)}</span></div>
            </div>
            {o.delivery_address && <p className="muted">Deliver to: {o.delivery_address}</p>}
            {o.note && <p className="muted">Note: {o.note}</p>}
            {err && <p className="err-text">{err}</p>}
            {o.status === 'pending' && <Button block disabled={cancel.isPending} onClick={() => cancel.mutate()}>Cancel order</Button>}
            {o.status === 'accepted' && <p className="hint">The kitchen has accepted this order, so it can no longer be cancelled here. Ask staff.</p>}
          </div>
        </>
      )}
    </div></div>
  )
}
