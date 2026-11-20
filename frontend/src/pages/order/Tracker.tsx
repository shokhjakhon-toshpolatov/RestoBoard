import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, Check, Clock } from 'lucide-react'
import { Button, EmptyState, Pill, Skeleton, statusTone } from '../../components/ui'
import CustomerTop from '../../components/menu/CustomerTop'
import { Public } from '../../api'
import type { Order } from '../../api'
import { getToken } from '../../lib/orderTokens'
import { money, time, statusLabel } from '../../lib/format'
import { t, usePageTitle } from '../../i18n'

function stepsFor(o: Order): { key: string; label: string; at?: string | null }[] {
  const ch = o.channel ?? 'dine_in'
  const last = ch === 'delivery' ? t('customer:tracker.delivered') : ch === 'pickup' ? t('customer:tracker.pickedUp') : t('customer:tracker.served')
  const s = [
    { key: 'pending', label: t('customer:tracker.received'), at: o.created_at },
    { key: 'accepted', label: t('customer:tracker.accepted'), at: o.accepted_at },
    { key: 'preparing', label: t('customer:tracker.preparing') },
    { key: 'ready', label: ch === 'dine_in' ? t('customer:tracker.readyDine') : ch === 'pickup' ? t('customer:tracker.readyPickup') : t('customer:tracker.readyDelivery') },
  ]
  if (ch === 'delivery') s.push({ key: 'out_for_delivery', label: t('customer:tracker.out') })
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
  usePageTitle(o ? t('customer:tracker.orderNo', { id: o.id }) : t('customer:tracker.title'))

  return (
    <div className="customer"><div className="c-wrap" style={{ paddingBottom: 40 }}>
      <CustomerTop right={<Link to={base} className="btn btn-sm"><ArrowLeft />{t('common:actions.menu')}</Link>} />
      {!token && <EmptyState error text={t('customer:tracker.otherDevice')} />}
      {token && q.isLoading && <div className="stack c-pad"><Skeleton h={28} w="50%" /><Skeleton h={160} /></div>}
      {q.error && <EmptyState error text={q.error.message} action={<Button onClick={() => void q.refetch()}>{t('common:actions.tryAgain')}</Button>} />}
      {o && (
        <>
          <h1 className="c-title">{o.status === 'cancelled' ? t('customer:tracker.hCancelled') : o.status === 'served' ? t('customer:tracker.hServed') : o.status === 'accepted' ? t('customer:tracker.hAccepted') : statusLabel(o.status)}</h1>
          <div className="row" style={{ padding: '6px 16px 0' }}>
            <Pill tone={statusTone(o.status)}>{t('customer:tracker.orderNo', { id: o.id })}</Pill>
            <span className="muted">{o.channel === 'delivery' ? t('customer:tracker.delivery') : o.channel === 'pickup' ? (o.pickup_at ? t('customer:tracker.pickupAt', { time: time(o.pickup_at) }) : t('customer:tracker.pickupAsap')) : t('customer:tracker.table', { n: o.table_no })}</span>
          </div>
          {o.estimated_ready_at && !['ready', 'served', 'cancelled', 'out_for_delivery'].includes(o.status) && (
            <div className="eta-card"><Clock /><div><small>{t('customer:tracker.est')}</small><b>{t('customer:tracker.about', { time: time(o.estimated_ready_at) })}</b></div><span>{t('customer:menu.prep', { n: Math.max(1, Math.round((new Date(o.estimated_ready_at).getTime() - Date.now()) / 60000)) }).replace('~', '')}</span></div>
          )}
          <div className="card c-card">
            {o.status === 'cancelled' ? <p className="muted">{t('customer:tracker.cancelledMsg')}</p> : (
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
              {!!o.delivery_fee && <div><span>{t('customer:tracker.deliveryFee')}</span><span>{money(o.delivery_fee)}</span></div>}
              <div className="tot"><span>{o.paid ? t('customer:tracker.totalPaid') : t('customer:tracker.total')}</span><span>{money(o.total)}</span></div>
            </div>
            {o.delivery_address && <p className="muted">{t('customer:tracker.deliverTo', { address: o.delivery_address })}</p>}
            {o.note && <p className="muted">{t('customer:tracker.noteLine', { note: o.note })}</p>}
            {err && <p className="err-text">{err}</p>}
            {o.status === 'pending' && <Button block disabled={cancel.isPending} onClick={() => cancel.mutate()}>{t('customer:tracker.cancel')}</Button>}
            {o.status === 'accepted' && <p className="hint">{t('customer:tracker.lockedHint')}</p>}
          </div>
        </>
      )}
    </div></div>
  )
}
