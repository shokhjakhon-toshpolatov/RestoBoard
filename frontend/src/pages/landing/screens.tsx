import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Bike, CheckCircle2, Send, TriangleAlert, UtensilsCrossed } from 'lucide-react'
import { Card, DataTable, Pill } from '../../components/ui'
import { foodCostTone, money, poLabel, PO_TONE } from '../../lib/format'
import { t } from '../../i18n'

/**
 * Real manager screens (same components and CSS as /manage) with demo data, each in three "beats" (step 0-2)
 * so the landing page can play them: tickets move along the kitchen board, rice runs low, a recipe adds up,
 * a purchase order goes from draft to received.
 */

export type Step = 0 | 1 | 2
const reduced = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches

/* ------------------------------------------------------------------ helpers */

/** Ease a number towards its target whenever the target changes. */
function useTween(target: number, ms = 700) {
  const [v, setV] = useState(target)
  const from = useRef(target)
  useEffect(() => {
    if (reduced()) { setV(target); from.current = target; return }
    const a = from.current, t0 = performance.now(); let raf = 0
    const tick = (now: number) => {
      const k = Math.min(1, Math.max(0, (now - t0) / ms)), e = 1 - Math.pow(1 - k, 3)
      const x = a + (target - a) * e; setV(x); from.current = x
      if (k < 1) raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [target, ms])
  return v
}

/** Position relative to `root` in layout pixels (ignores CSS transforms, so camera zoom doesn't leak in). */
function layoutPos(el: HTMLElement, root: HTMLElement) {
  let x = 0, y = 0, n: HTMLElement | null = el
  while (n && n !== root) { x += n.offsetLeft; y += n.offsetTop; n = n.offsetParent as HTMLElement | null }
  return { x, y }
}

/** FLIP: elements with data-flip glide from where they were to where they are now; new ones fade in. */
function useFlip(dep: unknown) {
  const root = useRef<HTMLDivElement>(null)
  const prev = useRef(new Map<string, { x: number; y: number }>())
  useLayoutEffect(() => {
    const r = root.current; if (!r) return
    const next = new Map<string, { x: number; y: number }>()
    r.querySelectorAll<HTMLElement>('[data-flip]').forEach(el => {
      const id = el.dataset.flip!, p = layoutPos(el, r), was = prev.current.get(id)
      next.set(id, p)
      if (reduced() || prev.current.size === 0) return
      if (!was) el.animate([{ opacity: 0, transform: 'translateY(-14px) scale(.97)' }, { opacity: 1, transform: 'none' }], { duration: 520, easing: 'cubic-bezier(.2,.8,.2,1)', delay: 120, fill: 'backwards' })
      else if (was.x !== p.x || was.y !== p.y) el.animate([{ transform: `translate(${was.x - p.x}px, ${was.y - p.y}px)` }, { transform: 'none' }], { duration: 720, easing: 'cubic-bezier(.3,.9,.25,1)' })
    })
    prev.current = next
  }, [dep])
  return root
}

const kg = (n: number) => t('landing:tour.kg', { n: Math.round(n * 10) / 10 })

/* ------------------------------------------------------------------ screens (real markup, demo data) */

interface Ticket { id: number; tag: 'tg' | 'table' | 'delivery'; table?: number; items: [number, string][]; time: string }
export function KitchenScreen({ step }: { step: Step }) {
  const T: Record<number, Ticket> = {
    1042: { id: 1042, tag: 'tg', items: [[2, t('landing:demo.dish1')], [1, t('landing:demo.dish2')]], time: '00:48' },
    1043: { id: 1043, tag: 'table', table: 4, items: [[3, t('landing:demo.dish3')], [2, t('landing:tour.tea')]], time: '00:21' },
    1044: { id: 1044, tag: 'tg', items: [[1, t('landing:demo.dish2')]], time: '00:05' },
    1041: { id: 1041, tag: 'delivery', items: [[2, t('landing:demo.dish1')]], time: '03:12' },
    1039: { id: 1039, tag: 'table', table: 2, items: [[1, t('landing:demo.dish1')], [2, t('landing:demo.dish3')]], time: '09:40' },
    1036: { id: 1036, tag: 'table', table: 7, items: [[2, t('landing:demo.dish2')]], time: '14:05' },
  }
  const lanes: Record<Step, number[][]> = {
    0: [[1042, 1043], [1041], [1039], [1036]],
    1: [[1043], [1041, 1042], [1039], [1036]],
    2: [[1044], [1043], [1042, 1041], [1039, 1036]],
  }
  const cols = ['colNew', 'colQueue', 'colPreparing', 'colReady'], acts = ['aAccept', 'aStart', 'aReady', 'aServed']
  const root = useFlip(step)
  const tag = (o: Ticket) => o.tag === 'tg' ? <span className="t-tag"><Send />{t('landing:nav.telegram')}</span>
    : o.tag === 'delivery' ? <span className="t-tag"><Bike />{t('ops:kitchen.delivery')}</span>
    : <span className="t-tag"><UtensilsCrossed />{t('landing:tour.table', { n: o.table })}</span>
  return (
    <div className="board" style={{ padding: 0 }} ref={root}>
      {lanes[step].map((ids, c) => (
        <section className="lane" key={cols[c]}>
          <div className="lane-h"><h2>{t(`ops:kitchen.${cols[c]}`)}</h2><span className="cnt">{ids.length}</span></div>
          <div className="lane-b">
            {ids.map(id => { const o = T[id]; const m = Number(o.time.slice(0, 2)); return (
              <article key={id} data-flip={id} className={`ticket ${m >= 10 ? 'warn' : ''}${id === 1042 ? ' sel' : ''}`}>
                <div className="t-head"><span className="t-no">#{o.id}</span><span className="t-timer">{o.time}</span></div><div>{tag(o)}</div>
                <ul className="t-items">{o.items.map(([q, n]) => <li key={n}><b>{q}×</b><span>{n}</span></li>)}</ul>
                <div className="t-act"><span className={`btn${c < 3 ? ' btn-primary' : ''}`}>{t(`ops:kitchen.${acts[c]}`)}</span></div>
              </article>
            ) })}
          </div>
        </section>
      ))}
    </div>
  )
}

export function RecipeCard({ step }: { step: Step }) {
  const recipe = [[t('landing:tour.rice'), 200, 16000], [t('landing:tour.beef'), 120, 110000], [t('landing:tour.carrot'), 150, 5000], [t('landing:tour.oil'), 40, 30000]] as const
  const shown = step === 0 ? 2 : step === 1 ? 3 : 4
  const cost = recipe.slice(0, shown).reduce((a, [, g, perKg]) => a + g * perKg / 1000, 0)
  const price = 45000
  const c = useTween(cost, 800), fc = Math.round(c / price * 1000) / 10
  const root = useFlip(step)
  return (
    <div ref={root}>
      <Card title={`${t('landing:demo.dish1')} · ${money(price)}`}>
        <div className="card-b tour-recipe">
          <b className="tour-sub">{t('menu:recipe.title')}</b>
          {recipe.slice(0, shown).map(([n, g, perKg]) => (
            <div key={n} data-flip={n} className="tour-line"><span>{n}</span><span className="faint">{t('landing:tour.g', { n: g })}</span><b>{money(g * perKg / 1000)}</b></div>
          ))}
          <div className="cost-box" data-flip="box">
            <div><span>{t('menu:cost.plate')}</span><b>{money(c)}</b></div>
            <div><span>{t('menu:cost.margin')}</span><b>{money(price - c)}</b></div>
            <div><span>{t('menu:cost.foodCost')}</span><b><Pill tone={foodCostTone(fc)} plain>{fc.toFixed(1)}%</Pill></b></div>
          </div>
        </div>
      </Card>
    </div>
  )
}

export function StockScreen({ step }: { step: Step }) {
  const rice = useTween(step === 0 ? 12 : step === 1 ? 7.4 : 4, 900)
  const low = rice <= 5
  const rows = [
    { n: t('landing:tour.rice'), h: rice, l: 5, live: true },
    { n: t('landing:tour.beef'), h: 18.5, l: 6 }, { n: t('landing:tour.carrot'), h: 22, l: 8 },
    { n: t('landing:tour.oil'), h: 9, l: 4 }, { n: t('landing:tour.onion'), h: 15, l: 5 }, { n: t('landing:tour.flour'), h: 30, l: 10 },
  ]
  return (
    <div className="tour-stock">
      <DataTable<typeof rows[number]> rows={rows} rowKey={r => r.n} title={t('stock:ing.title')}
        columns={[
          { key: 'n', header: t('stock:ing.col.name'), render: r => <b>{r.n}</b> },
          { key: 'h', header: t('stock:ing.col.onHand'), num: true, render: r => kg(r.h) },
          { key: 'a', header: t('stock:ing.col.available'), num: true, render: r => <b className={r.live && low ? 'tour-warn' : ''}>{kg(r.h)}</b> },
          { key: 'l', header: t('stock:ing.col.low'), num: true, render: r => kg(r.l) },
          { key: 's', header: t('stock:ing.col.status'), render: r => (r.live ? low : r.h <= r.l) ? <Pill tone="amber">{t('stock:ing.sLow')}</Pill> : <Pill tone="green">{t('stock:ing.sIn')}</Pill> },
        ]} />
      <div className={`toast tour-toast${step === 2 ? ' on' : ''}`}><TriangleAlert />{t('landing:tour.lowToast')}</div>
    </div>
  )
}

export function PurchaseScreen({ step }: { step: Step }) {
  const st = (['draft', 'sent', 'received'] as const)[step]
  const rows = [
    { id: 58, s: t('landing:tour.sup'), st, lines: 2, total: 700000 },
    { id: 57, s: t('landing:tour.sup2'), st: 'received', lines: 4, total: 1240000 },
    { id: 56, s: t('landing:tour.sup'), st: 'received', lines: 3, total: 860000 },
  ]
  return (
    <div className="tour-split">
      <DataTable<typeof rows[number]> rows={rows} rowKey={r => r.id} title={t('shell:nav.purchaseOrders')}
        columns={[
          { key: 'id', header: t('procurement:po.col.po'), render: r => <b>#{r.id}</b> },
          { key: 's', header: t('procurement:po.col.supplier'), render: r => r.s },
          { key: 'st', header: t('procurement:po.col.status'), render: r => <Pill tone={PO_TONE[r.st]}>{poLabel(r.st)}</Pill> },
          { key: 'l', header: t('procurement:po.col.lines'), num: true, render: r => r.lines },
          { key: 't', header: t('procurement:po.col.total'), num: true, render: r => <b>{money(r.total)}</b> },
        ]} />
      <Card title={`#58 · ${t('landing:tour.sup')}`} right={<Pill tone={PO_TONE[st]}>{poLabel(st)}</Pill>}>
        <div className="card-b tour-recipe">
          <div className="tour-line"><span>{t('landing:tour.rice')}</span><span className="faint">{kg(25)}</span><b>{money(400000)}</b></div>
          <div className="tour-line"><span>{t('landing:tour.oil')}</span><span className="faint">{kg(10)}</span><b>{money(300000)}</b></div>
          <div className={`tour-received${step === 2 ? ' on' : ''}`}><CheckCircle2 /><div><b>{t('landing:tour.recvT')}</b><span>{t('landing:tour.recvD')}</span></div></div>
        </div>
      </Card>
    </div>
  )
}


/** Orders arriving from every channel, newest first (card: "Orders from every channel"). */
export function OrdersInbox({ step }: { step: Step }) {
  const all = [
    { id: 1046, ch: 'tg', items: `2× ${t('landing:demo.dish1')}`, st: 'preparing' },
    { id: 1047, ch: 'table', items: `3× ${t('landing:demo.dish3')}`, st: 'accepted' },
    { id: 1048, ch: 'web', items: `1× ${t('landing:demo.dish2')}`, st: 'pending' },
    { id: 1049, ch: 'tg', items: `1× ${t('landing:demo.dish1')}`, st: 'pending' },
  ]
  const rows = all.slice(0, step + 2).reverse()
  const root = useFlip(step)
  const tag = (ch: string) => ch === 'tg' ? <span className="t-tag"><Send />{t('landing:nav.telegram')}</span>
    : ch === 'web' ? <span className="t-tag"><Bike />{t('ops:kitchen.delivery')}</span>
    : <span className="t-tag"><UtensilsCrossed />{t('landing:tour.table', { n: 4 })}</span>
  const tone = (s: string) => (s === 'pending' ? 'amber' : s === 'preparing' ? 'blue' : 'grey') as 'amber' | 'blue' | 'grey'
  const label = (s: string) => t(s === 'pending' ? 'ops:kitchen.colNew' : s === 'preparing' ? 'ops:kitchen.colPreparing' : 'ops:kitchen.colQueue')
  return (
    <div className="mini-list" ref={root}>
      {rows.map(o => (
        <div key={o.id} data-flip={o.id} className="mini-row">
          <div className="mini-main"><b>#{o.id}</b>{tag(o.ch)}</div>
          <span className="mini-sub">{o.items}</span>
          <Pill tone={tone(o.st)}>{label(o.st)}</Pill>
        </div>
      ))}
    </div>
  )
}

/** Stock levels and today's profit (card: "Stock and profit"). */
export function StockLevels({ step }: { step: Step }) {
  const rice = useTween(step === 0 ? 12 : step === 1 ? 7.4 : 4, 900)
  const profit = useTween(step === 0 ? 4_610_000 : step === 1 ? 4_980_000 : 5_240_000, 900)
  const rows = [
    { n: t('landing:tour.rice'), v: rice, max: 25, low: 5 },
    { n: t('landing:tour.beef'), v: 18.5, max: 25, low: 6 },
    { n: t('landing:tour.oil'), v: 9, max: 20, low: 4 },
    { n: t('landing:tour.onion'), v: 15, max: 25, low: 5 },
  ]
  return (
    <div className="mini-stock">
      <div className="mini-kpi"><span>{t('dashboard:kpi.profit')}</span><b>{money(profit)}</b></div>
      {rows.map(r => {
        const isLow = r.v <= r.low
        return (
          <div key={r.n} className="mini-lvl">
            <div className="mini-lvl-h"><span>{r.n}</span><b className={isLow ? 'tour-warn' : ''}>{kg(r.v)}</b></div>
            <div className="mini-bar"><i className={isLow ? 'low' : ''} style={{ transform: `scaleX(${Math.min(1, r.v / r.max)})` }} /></div>
          </div>
        )
      })}
    </div>
  )
}
