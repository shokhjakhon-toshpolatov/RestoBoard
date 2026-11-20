import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { BellRing, Check, Receipt, X } from 'lucide-react'
import { Public } from '../../api'
import type { MyTab } from '../../api'
import { Button, EmptyState, Pill, Skeleton, statusTone, useToast } from '../../components/ui'
import { money, STATUS_LABEL, time } from '../../lib/format'

export function useTab(token: string | null, enabled = true, poll = false) {
  return useQuery({ queryKey: ['tab', token], queryFn: () => Public.tab(token!), enabled: !!token && enabled, refetchInterval: poll ? 5000 : false, retry: false })
}

export default function TabSheet({ token, label, onClose }: { token: string | null; label: string; onClose: () => void }) {
  const qc = useQueryClient(); const toast = useToast()
  const q = useTab(token, true, true)
  const s = q.data?.session
  const done = (d: MyTab) => qc.setQueryData(['tab', token], d)
  const bill = useMutation({ mutationFn: () => Public.requestBill(token!), onSuccess: d => { done(d); toast('Bill requested. A waiter will bring it.') }, onError: (e: Error) => toast(e.message, 'error') })
  const waiter = useMutation({ mutationFn: () => Public.callWaiter(token!), onSuccess: d => { done(d); toast('A waiter is on the way') }, onError: (e: Error) => toast(e.message, 'error') })
  const billAsked = s?.status === 'bill_requested'
  const calling = !!s?.waiter_called_at
  const rounds = s?.orders ?? []
  return (
    <>
      <div className="overlay" onClick={onClose} />
      <div className="sheet" role="dialog" aria-label="Your table">
        <div className="sheet-h"><div><h2>Your table</h2><span className="muted">{label}{s ? ` · opened ${time(s.opened_at)}` : ''}</span></div><button className="icon-btn sm flat" onClick={onClose} aria-label="Close"><X /></button></div>
        <div className="sheet-b">
          {!token && <EmptyState text="Scan the QR code on your table to see your running tab." />}
          {token && q.isLoading && <><Skeleton h={90} /><Skeleton h={90} /></>}
          {q.error && <EmptyState error text={q.error.message} action={<Button size="sm" onClick={() => void q.refetch()}>Try again</Button>} />}
          {q.data && !s && <EmptyState text="Nothing ordered yet. Your rounds will show up here." />}
          {rounds.map((o, i) => (
            <div className="round" key={o.id}>
              <div className="round-h"><b>Round {i + 1}</b><span className="faint">#{o.id} · {time(o.created_at)}</span><span className="spacer" /><Pill tone={statusTone(o.status)}>{STATUS_LABEL[o.status]}</Pill></div>
              <ul>{o.items.map((l, j) => <li key={j} className={o.status === 'cancelled' ? 'struck' : ''}><span>{l.qty} × {l.name}</span><span>{money(l.qty * l.unit_price)}</span></li>)}</ul>
              {o.status !== 'cancelled' && o.estimated_ready_at && <div className="eta">Ready around {time(o.estimated_ready_at)}</div>}
            </div>
          ))}
        </div>
        <div className="sheet-f">
          {s && (
            <div className="sum"><span>Running total</span><span>{money(s.total)}</span></div>
          )}
          <div className="tab-actions">
            <Button className={calling ? 'confirmed' : ''} disabled={!token || waiter.isPending || calling} onClick={() => waiter.mutate()}>{calling ? <><Check />Waiter is coming</> : <><BellRing />Call waiter</>}</Button>
            <Button variant="primary" className={billAsked ? 'confirmed' : ''} disabled={!token || !s || bill.isPending || billAsked} onClick={() => bill.mutate()}>{billAsked ? <><Check />Bill requested</> : <><Receipt />Request bill</>}</Button>
          </div>
          {billAsked && <p className="hint">A waiter will bring the bill. You can still order more, which reopens the tab.</p>}
        </div>
      </div>
    </>
  )
}
