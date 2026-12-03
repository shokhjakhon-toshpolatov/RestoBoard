import { useEffect, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { createPortal } from 'react-dom'
import { AlertCircle, Bell, BellOff, BellRing, Bike, MessageSquareText, Receipt, Store, UtensilsCrossed } from 'lucide-react'
import { Admin, Chat as ChatApi, Kitchen as K } from '../api'
import type { Order } from '../api'
import { useAuth } from '../auth'
import AppShell from '../components/shell/AppShell'
import { Button, EmptyState, Modal, SegmentedControl, Skeleton, useToast } from '../components/ui'
import { elapsedMin, mmss, orderCode, tableName, time } from '../lib/format'
import { t, usePageTitle } from '../i18n'
import { Chat } from '../shop/Chat'

type StationFilter = 'all' | 'hot' | 'cold' | 'bar'
const stationLabel = (s: string) => t(`ops:kitchen.${s}`, { defaultValue: s })
type Action = 'accept' | 'start' | 'ready' | 'dispatch' | 'served' | 'cancel'
type ColKey = 'pending' | 'queue' | 'preparing' | 'ready'
const COLS: { key: ColKey; title: string }[] = [
  { key: 'pending', title: 'colNew' }, { key: 'queue', title: 'colQueue' }, { key: 'preparing', title: 'colPreparing' }, { key: 'ready', title: 'colReady' },
]

let audio: AudioContext | null = null
function beep() {
  try {
    audio ??= new AudioContext()
    if (audio.state === 'suspended') void audio.resume()
    const t0 = audio.currentTime
    ;[880, 1175].forEach((f, i) => {
      const o = audio!.createOscillator(); const g = audio!.createGain()
      o.type = 'sine'; o.frequency.value = f
      g.gain.setValueAtTime(0.0001, t0 + i * 0.18); g.gain.exponentialRampToValueAtTime(0.25, t0 + i * 0.18 + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t0 + i * 0.18 + 0.16)
      o.connect(g).connect(audio!.destination); o.start(t0 + i * 0.18); o.stop(t0 + i * 0.18 + 0.18)
    })
  } catch { /* audio unavailable */ }
}

function Tag({ o }: { o: Order }) {
  const ch = o.channel ?? 'dine_in'
  if (ch === 'delivery') return <span className="t-tag"><Bike />{t('ops:kitchen.delivery')}</span>
  if (ch === 'pickup') return <span className="t-tag"><Store />{t('ops:kitchen.pickup', { time: o.pickup_at ? time(o.pickup_at) : t('ops:kitchen.asap') })}</span>
  return <span className="t-tag"><UtensilsCrossed />{tableName(o.table_no)}</span>
}

function primaryFor(col: ColKey, o: Order, canHandOver = true): { a: Action; label: string } | null {
  if (col === 'pending') return { a: 'accept', label: t('ops:kitchen.aAccept') }
  if (col === 'queue') return { a: 'start', label: t('ops:kitchen.aStart') }
  if (col === 'preparing') return { a: 'ready', label: t('ops:kitchen.aReady') }
  if (o.channel === 'delivery' && !canHandOver) return null          // chefs only prepare it: a courier takes and delivers it
  if (o.channel === 'delivery' && o.status !== 'out_for_delivery') return { a: 'dispatch', label: t('ops:kitchen.aDispatch') }
  return { a: 'served', label: o.channel === 'delivery' ? t('ops:kitchen.aDelivered') : o.channel === 'pickup' ? t('ops:kitchen.aPickedUp') : t('ops:kitchen.aServed') }
}

export default function Kitchen() {
  const qc = useQueryClient()
  const toast = useToast()
  usePageTitle(t('ops:kitchen.title'))
  const canHandOver = useAuth().user?.role === 'manager'            // the manager can override; a chef never hands over a delivery
  const [now, setNow] = useState(Date.now())
  const [sel, setSel] = useState<number | null>(null)
  const [sound, setSound] = useState(() => { try { return localStorage.getItem('kitchen-sound') !== '0' } catch { return true } })
  const [station, setStation] = useState<StationFilter>('all')
  const [confirmId, setConfirmId] = useState<number | null>(null)
  const [chatFor, setChatFor] = useState<Order | null>(null)       // private chat with the guest of an online order
  const unread = useQuery({ queryKey: ['chats-unread'], queryFn: ChatApi.staffUnread, refetchInterval: 5000, retry: false })
  const [cancelId, setCancelId] = useState<number | null>(null)   // themed confirm for cancelling an order
  const [dismissed, setDismissed] = useState<Set<string>>(new Set())
  const seen = useRef<Set<number> | null>(null)
  const q = useQuery({ queryKey: ['kitchen'], queryFn: K.queue, refetchInterval: 3000, refetchIntervalInBackground: true })
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t) }, [])

  const act = useMutation({
    mutationFn: (v: { id: number; a: Action }) => K.act(v.id, v.a),
    onSuccess: (r, v) => {
      setConfirmId(null); setCancelId(null)
      const n = (r as { skipped_ahead?: number } | null)?.skipped_ahead
      if (v.a === 'start' && n) toast(t('ops:kitchen.started', { code: orderCode(v.id), n, count: n }))
      void qc.invalidateQueries({ queryKey: ['kitchen'] })
    },
    onError: (e: Error & { status?: number }, v) => {
      toast(e.status === 409 ? t('ops:kitchen.orderErr', { id: v.id, msg: e.message }) : e.message, 'error')
      void qc.invalidateQueries({ queryKey: ['kitchen'] })
    },
  })

  const data = q.data
  useEffect(() => {
    if (!data) return
    const ids = new Set(data.pending.map(o => o.id))
    if (seen.current) {
      const fresh = data.pending.filter(o => !seen.current!.has(o.id))
      if (fresh.length) {
        toast(fresh.length === 1 ? t('ops:kitchen.newOne', { code: orderCode(fresh[0].id) }) : t('ops:kitchen.newMany', { count: fresh.length }), 'info')
        if (sound) beep()
      }
    }
    seen.current = ids
  }, [data]) // eslint-disable-line react-hooks/exhaustive-deps
  const ack = useMutation({
    mutationFn: (sid: number) => Admin.ackWaiter(sid),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ['kitchen'] }) },
    onError: (e: Error) => toast(e.message, 'error'),
  })
  const alerts = (data?.tables ?? []).flatMap(t => {
    const out: { key: string; kind: 'bill' | 'waiter'; table: number; sid: number }[] = []
    if (t.waiter_called) out.push({ key: `w${t.session_id}`, kind: 'waiter', table: t.table_no, sid: t.session_id })
    if (t.bill_requested && !dismissed.has(`b${t.session_id}`)) out.push({ key: `b${t.session_id}`, kind: 'bill', table: t.table_no, sid: t.session_id })
    return out
  })
  const startOrder = (id: number) => {
    const idx = data?.queue.findIndex(o => o.id === id) ?? 0
    if (idx > 0) setConfirmId(id); else act.mutate({ id, a: 'start' })
  }
  const toggleSound = () => setSound(v => { const n = !v; try { localStorage.setItem('kitchen-sound', n ? '1' : '0') } catch { /* ignore */ } if (n) beep(); return n })
  const head = data?.queue[0]
  const flat: { col: ColKey; o: Order }[] = data ? COLS.flatMap(c => data[c.key].map(o => ({ col: c.key, o }))) : []
  const selected = flat.find(x => x.o.id === sel) ?? flat[0]

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement
      if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || e.metaKey || e.ctrlKey) return
      if (!flat.length || cancelId !== null) return
      const i = Math.max(0, flat.findIndex(x => x.o.id === selected?.o.id))
      const k = e.key.toLowerCase()
      if (k === 'arrowdown' || k === 'j') { setSel(flat[Math.min(flat.length - 1, i + 1)].o.id); e.preventDefault() }
      else if (k === 'arrowup' || k === 'k') { setSel(flat[Math.max(0, i - 1)].o.id); e.preventDefault() }
      else if (selected) {
        const { col, o } = selected
        if (k === 'a' && col === 'pending') act.mutate({ id: o.id, a: 'accept' })
        else if (k === 's' && col === 'queue') startOrder(o.id)
        else if (k === 'escape') setConfirmId(null)
        else if (k === 'r' && col === 'preparing') act.mutate({ id: o.id, a: 'ready' })
        else if (k === 'd' && col === 'ready') { const p = primaryFor(col, o, canHandOver); if (p) act.mutate({ id: o.id, a: p.a }) }
        else if (k === 'x' && (col === 'pending' || col === 'queue')) setCancelId(o.id)
      }
    }
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  })

  return (
    <AppShell defaultCollapsed>
      <div className="page-bar k-bar">
        <div className="k-filter"><SegmentedControl aria-label={t('ops:kitchen.station')} value={station} onChange={setStation} options={[{ value: 'all', label: t('ops:kitchen.allStations') }, { value: 'hot', label: stationLabel('hot') }, { value: 'cold', label: stationLabel('cold') }, { value: 'bar', label: stationLabel('bar') }]} /></div>
        <div className="kbd-row"><span><kbd>J</kbd> <kbd>K</kbd> {t('ops:kitchen.select')}</span><span><kbd>A</kbd> {t('ops:kitchen.accept')}</span><span><kbd>S</kbd> {t('ops:kitchen.start')}</span><span><kbd>R</kbd> {t('ops:kitchen.ready')}</span><span><kbd>D</kbd> {t('ops:kitchen.served')}</span><span><kbd>X</kbd> {t('ops:kitchen.cancel')}</span></div>
        <span className="spacer" />
        <button className={`btn btn-sm${sound ? '' : ' off'}`} onClick={toggleSound} aria-pressed={sound} title={t('ops:kitchen.soundTip')}>{sound ? <Bell /> : <BellOff />}{sound ? t('ops:kitchen.soundOn') : t('ops:kitchen.soundOff')}</button>
        {q.isError && <span className="err-text row"><AlertCircle size={14} />{t('ops:kitchen.lost')}</span>}
      </div>
      {alerts.length > 0 && (
        <div className="alerts" role="alert">
          {alerts.map(a => (
            <div key={a.key} className={`alert-chip ${a.kind}`}>
              {a.kind === 'bill' ? <Receipt /> : <BellRing />}
              <span>{a.kind === 'bill' ? t('ops:kitchen.bill', { n: a.table }) : t('ops:kitchen.waiter', { n: a.table })}</span>
              <button onClick={() => a.kind === 'waiter' ? ack.mutate(a.sid) : setDismissed(d => new Set(d).add(a.key))} disabled={ack.isPending}>{t('ops:kitchen.ack')}</button>
            </div>
          ))}
        </div>
      )}
      <div className="board" style={{ padding: 0 }}>
        {COLS.map(c => {
          const list = data?.[c.key].filter(o => station === 'all' || o.items.some(l => l.station === station))
          return (
            <section className="lane" key={c.key}>
              <div className="lane-h"><h2>{t(`ops:kitchen.${c.title}`)}</h2><span className="cnt">{list?.length ?? '-'}</span></div>
              <div className="lane-b">
                {q.isLoading && <Skeleton h={120} />}
                {q.isError && !data && <EmptyState error text={(q.error as Error).message} />}
                {list?.length === 0 && <div className="lane-empty">{t('ops:kitchen.none')}</div>}
                {list?.map(o => {
                  const m = elapsedMin(o.created_at, now)
                  const p = primaryFor(c.key, o, canHandOver)
                  const isHead = c.key === 'queue' && head?.id === o.id
                  const idx = c.key === 'queue' ? (data?.queue.findIndex(x => x.id === o.id) ?? 0) : 0
                  const confirming = confirmId === o.id
                  const items = station === 'all' ? o.items : o.items.filter(l => l.station === station)
                  return (
                    <article key={o.id} className={`ticket ${m >= 20 ? 'late' : m >= 10 ? 'warn' : ''} ${selected?.o.id === o.id ? 'sel' : ''}`} onClick={() => setSel(o.id)}>
                      <div className="t-head"><span className="t-no">{orderCode(o.id)}</span><span className="t-timer">{mmss(o.created_at, now)}</span></div><div><Tag o={o} /></div>
                      {isHead && <div className="hint" style={{ color: 'var(--primary-text)', fontWeight: 600 }}>{t('ops:kitchen.nextUp')}</div>}
                      <ul className="t-items">{items.map((l, i) => <li key={i}><b>{l.qty}×</b><span>{l.name}</span>{l.station && <span className={`st st-${l.station}`}>{stationLabel(l.station)}</span>}</li>)}</ul>
                      {items.length < o.items.length && <div className="hint">{t('ops:kitchen.other', { n: o.items.length - items.length })}</div>}
                      {o.note && <div className="t-note">{o.note}</div>}
                      {o.channel && o.channel !== 'dine_in' && (
                        <div className="t-guest">
                          <span className="muted">{o.customer_name}</span>
                          {o.channel === 'pickup' && <button type="button" className="k-chat" onClick={e => { e.stopPropagation(); setChatFor(o) }} aria-label={t('ops:kitchen.chat')} title={t('ops:kitchen.chat')}>
                            <MessageSquareText />{(unread.data?.[o.id] ?? 0) > 0 && <i>{unread.data![o.id]}</i>}
                          </button>}
                        </div>
                      )}
                      <div className="t-act">
                        {p ? <Button variant={c.key !== 'queue' || isHead ? 'primary' : undefined} disabled={act.isPending} onClick={e => { e.stopPropagation(); if (p.a === 'start') startOrder(o.id); else act.mutate({ id: o.id, a: p.a }) }}>{p.label}</Button>
                          : <span className="k-courier"><Bike />{o.courier_name ? t('ops:kitchen.courierIs', { name: o.courier_name }) : t('ops:kitchen.waitingCourier')}</span>}
                        {(c.key === 'pending' || c.key === 'queue') && <Button variant="danger" disabled={act.isPending} onClick={e => { e.stopPropagation(); setCancelId(o.id) }}>{t('ops:kitchen.cancelBtn')}</Button>}
                      </div>
                      {confirming && (
                        <div className="t-warn" role="alert">
                          <AlertCircle /><div><b>{t('ops:kitchen.skipping', { n: idx, count: idx })}</b><span>{t('ops:kitchen.skipBody', { code: orderCode(head!.id) })}</span></div>
                          <Button size="sm" variant="primary" disabled={act.isPending} onClick={e => { e.stopPropagation(); act.mutate({ id: o.id, a: 'start' }) }}>{t('ops:kitchen.startAnyway')}</Button>
                          <Button size="sm" onClick={e => { e.stopPropagation(); setConfirmId(null) }}>{t('ops:kitchen.keep')}</Button>
                        </div>
                      )}
                    </article>
                  )
                })}
              </div>
            </section>
          )
        })}
      </div>
      {chatFor && createPortal(<Chat orderId={chatFor.id} side="staff" channel={chatFor.channel === 'delivery' ? 'delivery' : 'pickup'} cafe=""
        onClose={() => { setChatFor(null); void qc.invalidateQueries({ queryKey: ['chats-unread'] }) }} />, document.body)}
      {cancelId !== null && (
        <Modal title={t('ops:kitchen.confirmCancel', { code: orderCode(cancelId) })} onClose={() => setCancelId(null)}
          footer={<><Button onClick={() => setCancelId(null)}>{t('ops:kitchen.keep')}</Button><Button variant="danger" disabled={act.isPending} onClick={() => act.mutate({ id: cancelId, a: 'cancel' })}>{t('ops:kitchen.cancelBtn')}</Button></>}>
          <p>{t('ops:kitchen.cancelHint')}</p>
        </Modal>
      )}
    </AppShell>
  )
}
