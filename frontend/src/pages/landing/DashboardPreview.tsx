import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { ReactNode } from 'react'
import {
  BarChart3, Bell, BookOpen, Bot, Boxes, ChefHat, ChevronsUpDown, Coins, Globe, LayoutDashboard, LineChart, Moon, Package,
  PanelLeft, Receipt, RefreshCw, Settings, ShoppingBag, Store, Truck, Wallet,
} from 'lucide-react'
import KpiCard from '../../components/KpiCard'
import SalesChart, { ChartLegend } from '../../components/charts/SalesChart'
import type { Point } from '../../components/charts/SalesChart'
import { Avatar, Card, DishPlaceholder, IconButton, SegmentedControl } from '../../components/ui'
import { greeting, isoDay, money, monthName, shortDate } from '../../lib/format'
import { t } from '../../i18n'
import { RANGES, rangeLabel } from '../manage/series'
import type { Range } from '../manage/series'

/** Size the app is laid out at before it is scaled down to fit the hero. The app's CSS switches to its
 *  phone layout by viewport width, so on small screens lay it out at phone width too. */
/** The hero always shows the desktop dashboard at this size, scaled to fit (on phones too). */
const W = 1360, H = 860

// ---- demo history: one revenue figure per day, so day / week / month views and the KPI cards all agree
const TODAY_REV = 8_450_000, TODAY_PCT = 12.4   // shown on the "Today's sales" card
const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n)
const startOfToday = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d }
/** Busy Fri–Sun, quiet Mon–Tue (index = Date.getDay(), Sunday first). */
const WEEKDAY = [1.16, 0.82, 0.86, 0.91, 0.97, 1.19, 1.31]
/** Repeatable pseudo-random number in [-1, 1] for a seed (no Math.random, so the demo is stable between visits). */
const rnd = (seed: number) => { const x = Math.sin(seed * 12.9898) * 43758.5453; return (x - Math.floor(x)) * 2 - 1 }
const dayKey = (d: Date) => d.getFullYear() * 372 + d.getMonth() * 31 + d.getDate()
/** Weeks differ too (a holiday week, a rainy one, a promo), not just days. */
const weekKey = (d: Date) => Math.floor((d.getTime() / 86400000 + 3) / 7)

function revenueOn(d: Date): number {
  const today = startOfToday()
  const ago = Math.round((today.getTime() - d.getTime()) / 86400000)
  if (ago === 0) return TODAY_REV
  if (ago === 1) return Math.round(TODAY_REV / (1 + TODAY_PCT / 100) / 1000) * 1000
  const trend = 6_400_000 * Math.max(0.6, 1 - ago * 0.0045)    // a cafe still growing: about 12% a month lately
  const week = 1 + 0.11 * rnd(weekKey(d) + 7)                     // +-11% from week to week
  const v = trend * WEEKDAY[d.getDay()] * week * (1 + 0.13 * rnd(dayKey(d)))
  return Math.round(v / 1000) * 1000
}
const sumDays = (a: Date, b: Date) => { let v = 0; for (let d = a; d <= b; d = addDays(d, 1)) v += revenueOn(d); return v }

/** Same period maths as the live dashboard (manage/series.ts), over the demo history. */
function periodStart(r: Range, d: Date, k = 0): Date {
  if (r === 'daily') return addDays(d, k)
  if (r === 'weekly') { const mon = addDays(d, -((d.getDay() + 6) % 7)); return addDays(mon, 7 * k) }
  return new Date(d.getFullYear(), d.getMonth() + k, 1)
}
function demoSeries(r: Range): { points: Point[]; total: number; chg: number } {
  const n = RANGES[r].n, today = startOfToday()
  const points: Point[] = []
  for (let i = -(n - 1); i <= 0; i++) {
    const cs = periodStart(r, today, i), ce = i === 0 ? today : addDays(periodStart(r, today, i + 1), -1)
    const ps = periodStart(r, today, i - n), pe = addDays(periodStart(r, today, i - n + 1), -1)
    points.push({ label: r === 'monthly' ? monthName(cs.getMonth(), cs.getFullYear()) : shortDate(isoDay(cs)), cur: sumDays(cs, ce), prev: sumDays(ps, pe) })
  }
  // headline: this period so far vs the same number of days of the previous one
  const cs = periodStart(r, today, 0), ps = periodStart(r, today, -1)
  const elapsed = Math.round((today.getTime() - cs.getTime()) / 86400000)
  const total = sumDays(cs, today), prev = sumDays(ps, addDays(ps, elapsed))
  return { points, total, chg: ((total - prev) / prev) * 100 }
}

export type NavKey = 'dashboard' | 'menu' | 'kitchen' | 'inventory' | 'purchaseOrders'
type NavItem = [typeof Store, string, NavKey | null, number?]
/** Mirrors the sidebar in components/shell/AppShell.tsx (groups, order, icons, badges); keep the two in step. */
const NAV = (badges: { orders?: number; inventory?: number }) => [
  { label: t('shell:nav.overview'), items: [[LayoutDashboard, t('shell:nav.dashboard'), 'dashboard'], [Bot, t('shell:nav.assistant'), null]] },
  { label: t('shell:nav.operations'), items: [[Receipt, t('shell:nav.orders'), null, badges.orders], [ChefHat, t('shell:nav.kitchen'), 'kitchen'], [BookOpen, t('shell:nav.menu'), 'menu']] },
  { label: t('shell:nav.stock'), items: [[Package, t('shell:nav.inventory'), 'inventory', badges.inventory], [Truck, t('shell:nav.purchaseOrders'), 'purchaseOrders']] },
  { label: t('shell:nav.money'), items: [[Wallet, t('shell:nav.finance'), null], [BarChart3, t('shell:nav.reports'), null]] },
  { label: t('shell:nav.setup'), items: [[Settings, t('shell:nav.settings'), null]] },
] as { label: string; items: NavItem[] }[]

/** The real manager shell (same markup and CSS as /manage): sidebar, top bar, content slot. */
export function DemoShell({ active, title, badges = { orders: 10, inventory: 3 }, children }: { active: NavKey; title: string; badges?: { orders?: number; inventory?: number }; children: ReactNode }) {
  return (
    <div className="app">
      <nav className="side">
        <div className="brand"><div className="logo"><Store /></div><b>{t('landing:demo.cafe')}</b><span className="collapse-btn"><PanelLeft /></span></div>
        <div className="nav-groups">
          {NAV(badges).map(sec => (
            <div key={sec.label} className="nav-group">
              <div className="nav-sec">{sec.label}</div>
              {sec.items.map(([Icon, label, key, badge]) => (
                <div key={label} className={`nav${key === active ? ' active' : ''}`}><Icon /><span className="t">{label}</span>{badge ? <span className="badge-n">{badge}</span> : null}</div>
              ))}
            </div>
          ))}
        </div>
        <div className="user-card"><Avatar name={t('landing:demo.owner')} /><div className="txt"><b>{t('landing:demo.owner')}</b><small>{t('shell:role.manager')}</small></div><ChevronsUpDown /></div>
      </nav>
      <div className="main">
        <header className="top">
          <h1>{title}</h1>
          <div className="spacer" />
          <div className="top-end">
            <span className="greet">{t('shell:greet', { greeting: greeting(), name: t('landing:demo.owner') })}</span>
            <span className="icon-btn"><Globe /></span>
            <span className="icon-btn"><Moon /></span>
            <span className="icon-btn"><Bell /><span className="dot-red" /></span>
          </div>
        </header>
        <div className="content">{children}</div>
      </div>
    </div>
  )
}

/** Ease a number towards its target whenever the target changes. */
function useCount(target: number, ms = 900) {
  const [v, setV] = useState(target)
  const from = useRef(target)
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) { setV(target); from.current = target; return }
    const a = from.current, t0 = performance.now(); let raf = 0
    const tick = (now: number) => {
      const k = Math.min(1, Math.max(0, (now - t0) / ms)), x = a + (target - a) * (1 - Math.pow(1 - k, 3))
      setV(x); from.current = x
      if (k < 1) raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [target, ms])
  return v
}

/** Orders that "arrive" while the hero is on screen. */
const INCOMING = () => [
  { ch: t('landing:nav.telegram'), item: `2× ${t('landing:demo.dish1')}`, amt: 90000 },
  { ch: t('landing:tour.table', { n: 6 }), item: `3× ${t('landing:demo.dish3')}`, amt: 27000 },
  { ch: t('ops:kitchen.delivery'), item: `1× ${t('landing:demo.dish2')}`, amt: 38000 },
  { ch: t('landing:nav.telegram'), item: `1× ${t('landing:demo.dish1')}`, amt: 45000 },
]

/**
 * Dashboard page body with demo numbers. `num` lets a caller scale the figures (the tour counts them up);
 * `live` makes it behave like a real afternoon: an order arrives every few seconds and the KPIs and today's
 * point on the chart move with it.
 */
export function DashboardBody({ num = (v: number) => v, live = false }: { num?: (v: number) => number; live?: boolean }) {
  const [range, setRange] = useState<Range>('daily')
  const [got, setGot] = useState({ n: 0, orders: 0, rev: 0 })
  const count = useRef(0)
  useEffect(() => {
    if (!live || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const id = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return
      if (count.current >= 10) { window.clearInterval(id); return }   // a believable afternoon, not a runaway counter
      const o = INCOMING()[count.current++ % 4]
      setGot(g => ({ n: g.n + 1, orders: g.orders + 1, rev: g.rev + o.amt }))
    }, 4200)
    return () => window.clearInterval(id)
  }, [live])
  const rev = useCount(got.rev), orders = useCount(got.orders, 500)

  const s = useMemo(() => {
    const base = demoSeries(range)
    if (!got.rev) return base
    const points = base.points.map((p, i) => i === base.points.length - 1 ? { ...p, cur: p.cur + got.rev } : p)
    const prev = base.total / (1 + base.chg / 100), total = base.total + got.rev
    return { points, total, chg: (total / prev - 1) * 100 }
  }, [range, got.rev])
  const spark = useMemo(() => demoSeries('daily').points.slice(-10).map(p => p.cur), [])
  const sparkOrders = useMemo(() => spark.map(v => Math.round(v / 75_400)), [spark])
  const yesterday = TODAY_REV / (1 + TODAY_PCT / 100), today = TODAY_REV + rev
  const top = [
    { name: t('landing:demo.dish1'), price: 45000, qty: 58 },
    { name: t('landing:demo.dish2'), price: 38000, qty: 41 },
    { name: t('landing:demo.dish3'), price: 9000, qty: 96 },
  ]
  return (
    <>
      <div className="kpis kpis-5">
        <KpiCard icon={<LineChart />} label={t('dashboard:kpi.today')} value={money(num(today))} pct={Math.round((today / yesterday - 1) * 1000) / 10} spark={spark} />
        <KpiCard icon={<ShoppingBag />} label={t('dashboard:kpi.orders')} value={String(Math.round(num(112 + orders)))} pct={8.2} spark={sparkOrders} />
        <KpiCard icon={<Receipt />} label={t('dashboard:kpi.avg')} value={money(75_400)} pct={3.9} />
        <KpiCard icon={<Coins />} label={t('dashboard:kpi.profit')} value={money(num(5_240_000 + rev * 0.62))} note={t('dashboard:kpi.foodCost', { pct: 38 })} />
        <KpiCard warn icon={<Boxes />} label={t('dashboard:kpi.low')} value="3" note={t('dashboard:kpi.restock')} action={<span className="chip-btn">{t('common:actions.view')}</span>} />
      </div>
      <div className="dash-grid">
        <Card title={t('dashboard:sales.title')} right={<><ChartLegend /><SegmentedControl aria-label={t('dashboard:sales.period')} value={range} onChange={setRange} options={(Object.keys(RANGES) as Range[]).map(r => ({ value: r, label: rangeLabel(r) }))} />
          <IconButton aria-label={t('common:actions.refresh')}><RefreshCw /></IconButton></>}>
          <div className="chart-sum" style={{ paddingTop: 14 }}>
            <span className="big">{money(s.total)}</span>
            <span className={s.chg >= 0 ? 'up' : 'down'}>{s.chg >= 0 ? '↑' : '↓'} {Math.abs(s.chg).toFixed(0)}%</span>
            <span className="since">{t(`dashboard:sales.vs_${range}`)}</span>
          </div>
          <SalesChart data={s.points} height={380} />
        </Card>
        <Card title={t('dashboard:top.title')}>
          <div className="top-list">
            {top.map(d => (
              <div className="top-row" key={d.name}><DishPlaceholder /><div className="txt"><b>{d.name}</b><span>{t('dashboard:top.sold', { price: money(d.price), qty: d.qty })}</span></div></div>
            ))}
            <span className="btn btn-block">{t('common:actions.viewAll')}</span>
          </div>
        </Card>
      </div>
    </>
  )
}

/**
 * Renders children in a same-origin iframe of a fixed width. The app's CSS switches layout by *viewport* width,
 * so inside this frame the dashboard always gets its desktop layout, whatever screen the page is on.
 * Stylesheets and the theme attribute are mirrored from the page (and kept in sync, e.g. on hot reload).
 */
export function DesktopFrame({ width, height, className = 'lp-shot lp-shot-inner', children }: { width: number; height: number; className?: string; children: ReactNode }) {
  const frame = useRef<HTMLIFrameElement>(null)
  const [mount, setMount] = useState<HTMLElement | null>(null)
  const watchers = useRef<MutationObserver[]>([])
  useEffect(() => () => { watchers.current.forEach(w => w.disconnect()) }, [])
  const ready = () => {
    const doc = frame.current?.contentDocument; if (!doc || mount) return
    const html = doc.documentElement, src = document.documentElement
    const syncAttrs = () => { for (const a of ['data-theme', 'data-theme-mode', 'lang']) { const v = src.getAttribute(a); if (v === null) html.removeAttribute(a); else html.setAttribute(a, v) } }
    const syncStyles = () => {
      doc.head.querySelectorAll('[data-mirror]').forEach(n => n.remove())
      document.head.querySelectorAll('style, link[rel="stylesheet"]').forEach(n => { const c = n.cloneNode(true) as HTMLElement; c.setAttribute('data-mirror', ''); doc.head.appendChild(c) })
    }
    syncAttrs(); syncStyles()
    let pending = 0
    const a = new MutationObserver(syncAttrs), b = new MutationObserver(() => { window.clearTimeout(pending); pending = window.setTimeout(syncStyles, 50) })
    a.observe(src, { attributes: true }); b.observe(document.head, { childList: true, subtree: true, characterData: true })
    watchers.current = [a, b]
    doc.body.style.margin = '0'; doc.body.style.background = 'var(--bg)'; doc.body.style.overflow = 'hidden'
    const div = doc.createElement('div'); div.className = className; div.style.width = `${width}px`; div.style.height = `${height}px`
    doc.body.appendChild(div); setMount(div)
  }
  return (
    <>
      <iframe ref={frame} onLoad={ready} srcDoc="<!doctype html><html><head><meta charset='utf-8'></head><body></body></html>"
        title="" aria-hidden="true" tabIndex={-1} width={width} height={height} style={{ border: 0, display: 'block' }} />
      {mount && createPortal(children, mount)}
    </>
  )
}

/** Hero: the real manager dashboard at desktop size, scaled to fit the page (phones included). */
export default function DashboardPreview() {
  const box = useRef<HTMLDivElement>(null)
  const [scale, setScale] = useState(0.8)
  const [onScreen, setOnScreen] = useState(false)
  useEffect(() => {
    const el = box.current; if (!el) return
    const ro = new ResizeObserver(([e]) => setScale(Math.min(1, e.contentRect.width / W)))
    ro.observe(el)
    const io = new IntersectionObserver(([e]) => setOnScreen(e.isIntersecting), { threshold: 0.2 })
    io.observe(el)
    return () => { ro.disconnect(); io.disconnect() }
  }, [])
  return (
    <div className="lp-shot" ref={box} style={{ height: H * scale }}>
      <div className="lp-shot-scale" style={{ width: W, height: H, transform: `scale(${scale})` }}>
        <DesktopFrame width={W} height={H}>
          <DemoShell active="dashboard" title={t('shell:titles.dashboard')}><DashboardBody live={onScreen} /></DemoShell>
        </DesktopFrame>
      </div>
    </div>
  )
}
