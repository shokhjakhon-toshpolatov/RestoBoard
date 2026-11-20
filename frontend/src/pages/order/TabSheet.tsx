import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { BellRing, Check, Receipt, X } from 'lucide-react'
import { Public } from '../../api'
import type { MyTab } from '../../api'
import { Button, EmptyState, Pill, Skeleton, statusTone, useToast } from '../../components/ui'
import { money, statusLabel, time } from '../../lib/format'
import { t } from '../../i18n'

export function useTab(token: string | null, enabled = true, poll = false) {
  return useQuery({ queryKey: ['tab', token], queryFn: () => Public.tab(token!), enabled: !!token && enabled, refetchInterval: poll ? 5000 : false, retry: false })
}

export default function TabSheet({ token, label, onClose }: { token: string | null; label: string; onClose: () => void }) {
  const qc = useQueryClient(); const toast = useToast()
  const q = useTab(token, true, true)
  const s = q.data?.session
  const done = (d: MyTab) => qc.setQueryData(['tab', token], d)
  const bill = useMutation({ mutationFn: () => Public.requestBill(token!), onSuccess: d => { done(d); toast(t('customer:tab.billToast')) }, onError: (e: Error) => toast(e.message, 'error') })
  const waiter = useMutation({ mutationFn: () => Public.callWaiter(token!), onSuccess: d => { done(d); toast(t('customer:tab.waiterToast')) }, onError: (e: Error) => toast(e.message, 'error') })
  const billAsked = s?.status === 'bill_requested'
  const calling = !!s?.waiter_called_at
  const rounds = s?.orders ?? []
  return (
    <>
      <div className="overlay" onClick={onClose} />
      <div className="sheet" role="dialog" aria-label={t('customer:tab.title')}>
        <div className="sheet-h"><div><h2>{t('customer:tab.title')}</h2><span className="muted">{label}{s ? ` · ${t('customer:tab.opened', { time: time(s.opened_at) })}` : ''}</span></div><button className="icon-btn sm flat" onClick={onClose} aria-label={t('common:actions.close')}><X /></button></div>
        <div className="sheet-b">
          {!token && <EmptyState text={t('customer:tab.scan')} />}
          {token && q.isLoading && <><Skeleton h={90} /><Skeleton h={90} /></>}
          {q.error && <EmptyState error text={q.error.message} action={<Button size="sm" onClick={() => void q.refetch()}>{t('common:actions.tryAgain')}</Button>} />}
          {q.data && !s && <EmptyState text={t('customer:tab.nothing')} />}
          {rounds.map((o, i) => (
            <div className="round" key={o.id}>
              <div className="round-h"><b>{t('customer:tab.round', { n: i + 1 })}</b><span className="faint">#{o.id} · {time(o.created_at)}</span><span className="spacer" /><Pill tone={statusTone(o.status)}>{statusLabel(o.status)}</Pill></div>
              <ul>{o.items.map((l, j) => <li key={j} className={o.status === 'cancelled' ? 'struck' : ''}><span>{l.qty} × {l.name}</span><span>{money(l.qty * l.unit_price)}</span></li>)}</ul>
              {o.status !== 'cancelled' && o.estimated_ready_at && <div className="eta">{t('customer:tab.readyAround', { time: time(o.estimated_ready_at) })}</div>}
            </div>
          ))}
        </div>
        <div className="sheet-f">
          {s && (
            <div className="sum"><span>{t('customer:tab.running')}</span><span>{money(s.total)}</span></div>
          )}
          <div className="tab-actions">
            <Button className={calling ? 'confirmed' : ''} disabled={!token || waiter.isPending || calling} onClick={() => waiter.mutate()}>{calling ? <><Check />{t('customer:tab.coming')}</> : <><BellRing />{t('customer:tab.call')}</>}</Button>
            <Button variant="primary" className={billAsked ? 'confirmed' : ''} disabled={!token || !s || bill.isPending || billAsked} onClick={() => bill.mutate()}>{billAsked ? <><Check />{t('customer:tab.billAsked')}</> : <><Receipt />{t('customer:tab.askBill')}</>}</Button>
          </div>
          {billAsked && <p className="hint">{t('customer:tab.billHint')}</p>}
        </div>
      </div>
    </>
  )
}
