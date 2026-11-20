import { useEffect, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { AlertCircle, Bell, BellOff, Bike, Store, UtensilsCrossed } from 'lucide-react'
import { Kitchen as K } from '../api'
import type { Order } from '../api'
import AppShell from '../components/shell/AppShell'
import { Button, EmptyState, Skeleton, useToast } from '../components/ui'
import { elapsedMin, mmss, orderCode, time } from '../lib/format'

type Action = 'accept' | 'start' | 'ready' | 'dispatch' | 'served' | 'cancel'
type ColKey = 'pending' | 'queue' | 'preparing' | 'ready'
const COLS: { key: ColKey; title: string }[] = [
  { key: 'pending', title: 'New' }, { key: 'queue', title: 'Queue' }, { key: 'preparing', title: 'Preparing' }, { key: 'ready', title: 'Ready' },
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
  if (ch === 'delivery') return <span className="t-tag"><Bike />Delivery</span>
  if (ch === 'pickup') return <span className="t-tag"><Store />Pickup {o.pickup_at ? time(o.pickup_at) : 'ASAP'}</span>
  return <span className="t-tag"><UtensilsCrossed />Table {o.table_no}</span>
}

function primaryFor(col: ColKey, o: Order): { a: Action; label: string } | null {
  if (col === 'pending') return { a: 'accept', label: 'Accept' }
  if (col === 'queue') return { a: 'start', label: 'Start' }
  if (col === 'preparing') return { a: 'ready', label: 'Ready' }
  if (o.channel === 'delivery' && o.status !== 'out_for_delivery') return { a: 'dispatch', label: 'Dispatch' }
  return { a: 'served', label: o.channel === 'delivery' ? 'Delivered' : o.channel === 'pickup' ? 'Picked up' : 'Served' }
}

export default function Kitchen() {
  const qc = useQueryClient()
  const toast = useToast()
  const [now, setNow] = useState(Date.now())
  const [sel, setSel] = useState<number | null>(null)
  const [sound, setSound] = useState(() => { try { return localStorage.getItem('kitchen-sound') !== '0' } catch { return true } })
  const seen = useRef<Set<number> | null>(null)
  const q = useQuery({ queryKey: ['kitchen'], queryFn: K.queue, refetchInterval: 3000, refetchIntervalInBackground: true })
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t) }, [])

  const act = useMutation({
    mutationFn: (v: { id: number; a: Action }) => K.act(v.id, v.a),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ['kitchen'] }) },
    onError: (e: Error & { status?: number }, v) => {
      toast(e.status === 409 ? `Order #${v.id}: ${e.message}` : e.message, 'error')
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
        toast(fresh.length === 1 ? `New order ${orderCode(fresh[0].id)}` : `${fresh.length} new orders`)
        if (sound) beep()
      }
    }
    seen.current = ids
  }, [data]) // eslint-disable-line react-hooks/exhaustive-deps
  const toggleSound = () => setSound(v => { const n = !v; try { localStorage.setItem('kitchen-sound', n ? '1' : '0') } catch { /* ignore */ } if (n) beep(); return n })
  const head = data?.queue[0]
  const flat: { col: ColKey; o: Order }[] = data ? COLS.flatMap(c => data[c.key].map(o => ({ col: c.key, o }))) : []
  const selected = flat.find(x => x.o.id === sel) ?? flat[0]

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement
      if (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || e.metaKey || e.ctrlKey) return
      if (!flat.length) return
      const i = Math.max(0, flat.findIndex(x => x.o.id === selected?.o.id))
      const k = e.key.toLowerCase()
      if (k === 'arrowdown' || k === 'j') { setSel(flat[Math.min(flat.length - 1, i + 1)].o.id); e.preventDefault() }
      else if (k === 'arrowup' || k === 'k') { setSel(flat[Math.max(0, i - 1)].o.id); e.preventDefault() }
      else if (selected) {
        const { col, o } = selected
        if (k === 'a' && col === 'pending') act.mutate({ id: o.id, a: 'accept' })
        else if (k === 's' && col === 'queue') act.mutate({ id: o.id, a: 'start' })
        else if (k === 'r' && col === 'preparing') act.mutate({ id: o.id, a: 'ready' })
        else if (k === 'd' && col === 'ready') { const p = primaryFor(col, o); if (p) act.mutate({ id: o.id, a: p.a }) }
        else if (k === 'x' && (col === 'pending' || col === 'queue')) { if (confirm(`Cancel order #${o.id}?`)) act.mutate({ id: o.id, a: 'cancel' }) }
      }
    }
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  })

  return (
    <AppShell defaultCollapsed>
      <div className="page-head">
        <h1>Kitchen</h1>
        <div className="kbd-row"><span><kbd>J</kbd> <kbd>K</kbd> select</span><span><kbd>A</kbd> accept</span><span><kbd>S</kbd> start</span><span><kbd>R</kbd> ready</span><span><kbd>D</kbd> served / dispatch</span><span><kbd>X</kbd> cancel</span></div>
        <span className="spacer" />
        <button className={`btn btn-sm${sound ? '' : ' off'}`} onClick={toggleSound} aria-pressed={sound} title="Beep when a new order arrives">{sound ? <Bell /> : <BellOff />}Sound {sound ? 'on' : 'off'}</button>
        {q.isError && <span className="err-text row"><AlertCircle size={14} />Connection lost, retrying</span>}
      </div>
      <div className="board" style={{ padding: 0 }}>
        {COLS.map(c => {
          const list = data?.[c.key]
          return (
            <section className="lane" key={c.key}>
              <div className="lane-h"><h2>{c.title}</h2><span className="cnt">{list?.length ?? '-'}</span></div>
              <div className="lane-b">
                {q.isLoading && <Skeleton h={120} />}
                {q.isError && !data && <EmptyState error text={(q.error as Error).message} />}
                {list?.length === 0 && <div className="lane-empty">No orders</div>}
                {list?.map(o => {
                  const m = elapsedMin(o.created_at, now)
                  const p = primaryFor(c.key, o)!
                  const isHead = c.key === 'queue' && head?.id === o.id
                  const blocked = c.key === 'queue' && !isHead
                  return (
                    <article key={o.id} className={`ticket ${m >= 20 ? 'late' : m >= 10 ? 'warn' : ''} ${selected?.o.id === o.id ? 'sel' : ''}`} onClick={() => setSel(o.id)}>
                      <div className="t-head"><span className="t-no">{orderCode(o.id)}</span><span className="t-timer">{mmss(o.created_at, now)}</span></div><div><Tag o={o} /></div>
                      {isHead && <div className="hint" style={{ color: 'var(--primary-text)', fontWeight: 600 }}>Next up</div>}
                      <ul className="t-items">{o.items.map((l, i) => <li key={i}><b>{l.qty}×</b><span>{l.name}</span></li>)}</ul>
                      {o.note && <div className="t-note">{o.note}</div>}
                      {o.channel && o.channel !== 'dine_in' && o.customer_name && <div className="muted">{o.customer_name}</div>}
                      <div className="t-act">
                        <Button variant="primary" disabled={blocked || act.isPending} onClick={e => { e.stopPropagation(); act.mutate({ id: o.id, a: p.a }) }}>{p.label}</Button>
                        {(c.key === 'pending' || c.key === 'queue') && <Button variant="danger" disabled={act.isPending} onClick={e => { e.stopPropagation(); if (confirm(`Cancel order ${orderCode(o.id)}?`)) act.mutate({ id: o.id, a: 'cancel' }) }}>Cancel</Button>}
                      </div>
                      {blocked && head && <div className="t-wait">Only the first ticket can start. Waiting for {orderCode(head.id)}.</div>}
                    </article>
                  )
                })}
              </div>
            </section>
          )
        })}
      </div>
    </AppShell>
  )
}
