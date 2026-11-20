import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Banknote, BellRing, Check, Clock, CreditCard, Receipt, UtensilsCrossed } from 'lucide-react'
import { Admin } from '../../api'
import type { TableSession } from '../../api'
import { Button, Drawer, EmptyState, PageHeader, Pill, SegmentedControl, Skeleton, statusTone, useToast } from '../../components/ui'
import { ago, money, sinceMin, statusLabel, tableName, time } from '../../lib/format'
import { t, usePageTitle } from '../../i18n'

function PayDrawer({ session, onClose }: { session: TableSession; onClose: () => void }) {
  const [method, setMethod] = useState<'cash' | 'card'>('cash')
  const qc = useQueryClient(); const toast = useToast()
  const pay = useMutation({
    mutationFn: () => Admin.paySession(session.id, method),
    onSuccess: () => { toast(t('ops:sessions.paidBy', { label: tableName(session.table_no, session.label), method: t(`ops:sessions.${method}`).toLowerCase() })); void qc.invalidateQueries({ queryKey: ['sessions'] }); void qc.invalidateQueries({ queryKey: ['admin-orders'] }); onClose() },
    onError: (e: Error) => toast(e.message, 'error'),
  })
  const live = session.orders.filter(o => o.status !== 'cancelled')
  const open = live.filter(o => o.status !== 'served')
  return (
    <Drawer title={t('ops:sessions.payTitle', { label: tableName(session.table_no, session.label) })} onClose={onClose}
      footer={<><Button onClick={onClose}>{t('common:actions.cancel')}</Button><Button variant="primary" disabled={pay.isPending || open.length > 0 || session.status === 'closed'} onClick={() => pay.mutate()}>{pay.isPending ? t('ops:sessions.closing') : t('ops:sessions.closeTab', { amount: money(session.unpaid_total) })}</Button></>}>
      <div className="pay-total"><span>{t('ops:sessions.due')}</span><b>{money(session.unpaid_total)}</b></div>
      <Field2 label={t('ops:sessions.method')}>
        <SegmentedControl block aria-label={t('ops:sessions.method')} value={method} onChange={setMethod} options={[{ value: 'cash', label: t('ops:sessions.cash'), icon: <Banknote /> }, { value: 'card', label: t('ops:sessions.card'), icon: <CreditCard /> }]} />
      </Field2>
      {open.length > 0 && <div className="note-warn"><Clock />{t('ops:sessions.unserved', { count: open.length, ids: open.map(o => `#${o.id}`).join(', ') })}</div>}
      <div className="stack" style={{ gap: 10 }}>
        {session.orders.map((o, i) => (
          <div className="round" key={o.id}>
            <div className="round-h"><b>{t('ops:sessions.round', { n: i + 1 })}</b><span className="faint">#{o.id} · {time(o.created_at)}</span><span className="spacer" /><Pill tone={statusTone(o.status)}>{statusLabel(o.status)}</Pill></div>
            <ul>{o.items.map((l, j) => <li key={j} className={o.status === 'cancelled' ? 'struck' : ''}><span>{l.qty} × {l.name}</span><span>{money(l.qty * l.unit_price)}</span></li>)}</ul>
          </div>
        ))}
      </div>
    </Drawer>
  )
}
const Field2 = ({ label, children }: { label: string; children: React.ReactNode }) => <div className="field"><span className="lbl">{label}</span>{children}</div>

export default function SessionsPage() {
  const [view, setView] = useState<'active' | 'closed'>('active')
  const [pay, setPay] = useState<TableSession | null>(null)
  usePageTitle(t('ops:sessions.title'))
  const [, tick] = useState(0)
  useEffect(() => { const t = setInterval(() => tick(x => x + 1), 30000); return () => clearInterval(t) }, [])
  const q = useQuery({ queryKey: ['sessions', view], queryFn: () => Admin.sessions(view), refetchInterval: 5000 })
  const qc = useQueryClient(); const toast = useToast()
  const ack = useMutation({
    mutationFn: (id: number) => Admin.ackWaiter(id),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ['sessions'] }); void qc.invalidateQueries({ queryKey: ['kitchen'] }) },
    onError: (e: Error) => toast(e.message, 'error'),
  })
  const rows = q.data
  const attention = rows?.filter(s => s.waiter_called_at || s.status === 'bill_requested').length ?? 0
  return (
    <>
      <PageHeader title={t('ops:sessions.title')}>
        {view === 'active' && attention > 0 && <div className="notice-inline" style={{ marginLeft: 0 }}><i />{t('ops:sessions.needs', { count: attention })}</div>}
        <span className="spacer" />
        <SegmentedControl aria-label={t('ops:sessions.view')} value={view} onChange={setView} options={[{ value: 'active', label: t('ops:sessions.open') }, { value: 'closed', label: t('ops:sessions.closed') }]} />
      </PageHeader>
      {q.error && <div className="card"><EmptyState error text={q.error.message} action={<Button size="sm" onClick={() => void q.refetch()}>{t('common:actions.retry')}</Button>} /></div>}
      {q.isLoading && <div className="sess-grid">{[0, 1, 2].map(i => <Skeleton key={i} h={210} />)}</div>}
      {rows && rows.length === 0 && <div className="card"><EmptyState icon={<UtensilsCrossed />} text={view === 'active' ? t('ops:sessions.emptyOpen') : t('ops:sessions.emptyClosed')} /></div>}
      {rows && rows.length > 0 && (
        <div className="sess-grid">
          {rows.map(s => {
            const live = s.orders.filter(o => o.status !== 'cancelled')
            const pending = live.filter(o => o.status !== 'served').length
            return (
              <article key={s.id} className={`sess${s.waiter_called_at ? ' call' : ''}${s.status === 'bill_requested' ? ' bill' : ''}`}>
                <header><h3>{tableName(s.table_no, s.label)}</h3><span className="spacer" />{s.status === 'closed' ? <Pill tone="green">{t('ops:sessions.paid')}</Pill> : s.status === 'bill_requested' ? <Pill tone="blue">{t('ops:sessions.billRequested')}</Pill> : <Pill tone="grey" plain>{t('ops:sessions.openStatus')}</Pill>}</header>
                <div className="sess-meta"><span>{t('ops:sessions.opened', { time: time(s.opened_at) })}</span><span>·</span><span>{s.status === 'closed' ? t('ops:sessions.closedAt', { time: time(s.closed_at) }) : sinceMin(s.opened_at)}</span></div>
                <div className="sess-total"><b>{money(s.status === 'closed' ? s.total : s.unpaid_total)}</b><span>{t('ops:sessions.orders', { count: live.length })}{s.status !== 'closed' && pending > 0 ? ` · ${t('ops:sessions.inProgress', { n: pending })}` : ''}</span></div>
                <div className="sess-flags">
                  {s.waiter_called_at && <span className="flag amber"><BellRing />{t('ops:sessions.waiterCalled', { ago: ago(s.waiter_called_at) })}</span>}
                  {s.status !== 'closed' && !pending && live.length > 0 && <span className="flag green"><Check />{t('ops:sessions.allServed')}</span>}
                </div>
                {s.status !== 'closed' && (
                  <footer>
                    {s.waiter_called_at && <Button size="sm" disabled={ack.isPending} onClick={() => ack.mutate(s.id)}><BellRing />{t('ops:sessions.ackWaiter')}</Button>}
                    <span className="spacer" />
                    <Button size="sm" variant="primary" onClick={() => setPay(s)}><Receipt />{s.status === 'bill_requested' ? t('ops:sessions.payBill') : t('ops:sessions.pay')}</Button>
                  </footer>
                )}
              </article>
            )
          })}
        </div>
      )}
      {pay && <PayDrawer session={pay} onClose={() => setPay(null)} />}
    </>
  )
}
