import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Banknote, BellRing, Check, Clock, CreditCard, Receipt, UtensilsCrossed } from 'lucide-react'
import { Admin } from '../../api'
import type { TableSession } from '../../api'
import { Button, Drawer, EmptyState, PageHeader, Pill, SegmentedControl, Skeleton, statusTone, useToast } from '../../components/ui'
import { money, sinceMin, STATUS_LABEL, time } from '../../lib/format'

function PayDrawer({ session, onClose }: { session: TableSession; onClose: () => void }) {
  const [method, setMethod] = useState<'cash' | 'card'>('cash')
  const qc = useQueryClient(); const toast = useToast()
  const pay = useMutation({
    mutationFn: () => Admin.paySession(session.id, method),
    onSuccess: () => { toast(`${session.label ?? `Table ${session.table_no}`} paid by ${method}`); void qc.invalidateQueries({ queryKey: ['sessions'] }); void qc.invalidateQueries({ queryKey: ['admin-orders'] }); onClose() },
    onError: (e: Error) => toast(e.message, 'error'),
  })
  const live = session.orders.filter(o => o.status !== 'cancelled')
  const open = live.filter(o => o.status !== 'served')
  return (
    <Drawer title={`Pay ${session.label ?? `Table ${session.table_no}`}`} onClose={onClose}
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={pay.isPending || open.length > 0 || session.status === 'closed'} onClick={() => pay.mutate()}>{pay.isPending ? 'Closing' : `Close tab · ${money(session.unpaid_total)}`}</Button></>}>
      <div className="pay-total"><span>Amount due</span><b>{money(session.unpaid_total)}</b></div>
      <Field2 label="Payment method">
        <SegmentedControl block aria-label="Payment method" value={method} onChange={setMethod} options={[{ value: 'cash', label: 'Cash', icon: <Banknote /> }, { value: 'card', label: 'Card', icon: <CreditCard /> }]} />
      </Field2>
      {open.length > 0 && <div className="note-warn"><Clock />{open.length} {open.length === 1 ? 'order is' : 'orders are'} not served yet ({open.map(o => `#${o.id}`).join(', ')}). Serve them first, then close the tab.</div>}
      <div className="stack" style={{ gap: 10 }}>
        {session.orders.map((o, i) => (
          <div className="round" key={o.id}>
            <div className="round-h"><b>Round {i + 1}</b><span className="faint">#{o.id} · {time(o.created_at)}</span><span className="spacer" /><Pill tone={statusTone(o.status)}>{STATUS_LABEL[o.status]}</Pill></div>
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
      <PageHeader title="Tables & bills">
        {view === 'active' && attention > 0 && <div className="notice-inline" style={{ marginLeft: 0 }}><i />{attention} {attention === 1 ? 'table needs' : 'tables need'} attention</div>}
        <span className="spacer" />
        <SegmentedControl aria-label="View" value={view} onChange={setView} options={[{ value: 'active', label: 'Open tabs' }, { value: 'closed', label: 'Closed' }]} />
      </PageHeader>
      {q.error && <div className="card"><EmptyState error text={q.error.message} action={<Button size="sm" onClick={() => void q.refetch()}>Retry</Button>} /></div>}
      {q.isLoading && <div className="sess-grid">{[0, 1, 2].map(i => <Skeleton key={i} h={210} />)}</div>}
      {rows && rows.length === 0 && <div className="card"><EmptyState icon={<UtensilsCrossed />} text={view === 'active' ? 'No open tabs. Tables appear here when guests order from the QR menu.' : 'No closed tabs yet.'} /></div>}
      {rows && rows.length > 0 && (
        <div className="sess-grid">
          {rows.map(s => {
            const live = s.orders.filter(o => o.status !== 'cancelled')
            const pending = live.filter(o => o.status !== 'served').length
            return (
              <article key={s.id} className={`sess${s.waiter_called_at ? ' call' : ''}${s.status === 'bill_requested' ? ' bill' : ''}`}>
                <header><h3>{s.label ?? `Table ${s.table_no}`}</h3><span className="spacer" />{s.status === 'closed' ? <Pill tone="green">Paid</Pill> : s.status === 'bill_requested' ? <Pill tone="blue">Bill requested</Pill> : <Pill tone="grey" plain>Open</Pill>}</header>
                <div className="sess-meta"><span>Opened {time(s.opened_at)}</span><span>·</span><span>{s.status === 'closed' ? `closed ${time(s.closed_at)}` : sinceMin(s.opened_at)}</span></div>
                <div className="sess-total"><b>{money(s.status === 'closed' ? s.total : s.unpaid_total)}</b><span>{live.length} {live.length === 1 ? 'order' : 'orders'}{s.status !== 'closed' && pending > 0 ? ` · ${pending} in progress` : ''}</span></div>
                <div className="sess-flags">
                  {s.waiter_called_at && <span className="flag amber"><BellRing />Waiter called {sinceMin(s.waiter_called_at)} ago</span>}
                  {s.status !== 'closed' && !pending && live.length > 0 && <span className="flag green"><Check />All served</span>}
                </div>
                {s.status !== 'closed' && (
                  <footer>
                    {s.waiter_called_at && <Button size="sm" disabled={ack.isPending} onClick={() => ack.mutate(s.id)}><BellRing />Ack waiter</Button>}
                    <span className="spacer" />
                    <Button size="sm" variant="primary" onClick={() => setPay(s)}><Receipt />{s.status === 'bill_requested' ? 'Pay bill' : 'Pay'}</Button>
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
