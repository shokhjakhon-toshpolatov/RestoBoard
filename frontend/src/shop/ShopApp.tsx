import { useEffect, useId, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Bell, ChevronRight, Flame, Frown, Heart, House, Minus, Plus, Search, ShoppingBag, Ticket, User, UtensilsCrossed } from 'lucide-react'
import { Public } from '../api'
import type { MenuItem } from '../api'
import { useMenu, cartTotals } from '../components/menu/MenuBrowser'
import type { Cart } from '../components/menu/useCart'
import { money } from '../lib/format'
import { t } from '../i18n'
import { tagIcon, tagLabel } from '../components/ops/tags'
import { Empty, Pic, Round, foodFor, isOut, markSeen, noteStamp, readSeen, useDeviceOrders, useFavourites, useSettings, useShopNav } from './kit'
import type { View } from './kit'
import { Detail } from './Detail'
import { FoodIcon } from './icons'
import type { Food } from './icons'
import { CartView } from './CartView'
import { Alerts } from './Alerts'
import { Profile } from './Profile'
import { Page, TabBar } from './TabBar'
import { LayoutGroup, motion } from 'motion/react'
import type { TabItem } from './TabBar'
import './shop.css'
import { GooeyInput } from '../components/ui/GooeyInput'

export type Mode = 'pickup' | 'delivery'
export interface ShopProps {
  scope: 'dine_in' | 'online'
  cart: Cart
  /** Small line above the cafe name: greeting, then an optional place, e.g. "Table 4". */
  hello: string
  helloPlace?: string
  onHelloClick?: () => void
  /** Shown in the cart summary when there is no fee line (e.g. "Table 4"). */
  service?: { label: string; value: string }
  fee?: { label: string; value: number }
  mode?: { value: Mode; set: (m: Mode) => void }
  notice?: ReactNode
  checkout: { label: string; onClick: () => void; busy?: boolean; error?: string | null; disabledReason?: string | null }
  ordersView: ReactNode
  trackBase: string
  /** where a guest goes to sign in (online shop only) */
  signInTo?: string
  classicLink: string
}

function useDebounced<T>(v: T, ms: number): T {
  const [d, setD] = useState(v)
  useEffect(() => { const h = setTimeout(() => setD(v), ms); return () => clearTimeout(h) }, [v, ms])
  return d
}

/* ---------- quick add: + → "− 1 +" while you tap, then shrinks back to a compact "1" ---------- */
const QA_SPRING = { type: 'spring', stiffness: 600, damping: 42 } as const

function QuickAdd({ qty, max, name, onChange }: { qty: number; max: number; name: string; onChange: (n: number) => void }) {
  const [open, setOpen] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout>>()
  const poke = () => { setOpen(true); clearTimeout(timer.current); timer.current = setTimeout(() => setOpen(false), 2500) }
  useEffect(() => () => clearTimeout(timer.current), [])
  useEffect(() => { if (qty === 0) setOpen(false) }, [qty])
  const set = (n: number) => { onChange(n); if (n > 0) poke() }
  const state = qty === 0 ? 'add' : open ? 'open' : 'compact'
  // one element for all three states: its size is layout-animated, the contents cross-fade
  const fade = { initial: { opacity: 0 }, animate: { opacity: 1 }, transition: { duration: 0.16, delay: 0.05 } }
  return (
    <motion.div layout className={`s-qa ${state}`} style={{ borderRadius: 9 }} transition={QA_SPRING}
      onClick={e => e.stopPropagation()} onPointerMove={state === 'open' ? poke : undefined}>
      {state === 'add' && <motion.button layout key="add" {...fade} type="button" disabled={max <= 0} onClick={() => set(1)} aria-label={t('shop:a11y.add', { name })}><Plus /></motion.button>}
      {state === 'compact' && <motion.button layout key="n" {...fade} type="button" onClick={poke} aria-label={t('shop:a11y.inCart', { name, count: qty })}>{qty}</motion.button>}
      {state === 'open' && <>
        <motion.button layout key="less" {...fade} type="button" onClick={() => set(qty - 1)} aria-label={t('shop:a11y.less', { name })}><Minus /></motion.button>
        <motion.span layout key="qty" {...fade} aria-live="polite">{qty}</motion.span>
        <motion.button layout key="more" {...fade} type="button" disabled={qty >= max} onClick={() => set(qty + 1)} aria-label={t('shop:a11y.more', { name })}><Plus /></motion.button>
      </>}
    </motion.div>
  )
}

/* ---------- product card (2-column grid) ---------- */
export function ProductCard({ item, qty, onOpen, onQty, cats }: {
  item: MenuItem; qty: number; onOpen: () => void; onQty: (n: number) => void; cats?: { id: number; name: string }[]
}) {
  const out = isOut(item)
  const tag = item.dietary?.[0]
  return (
    <article className={`s-prod ${out ? 'out' : ''}`} onClick={out ? undefined : onOpen} role={out ? undefined : 'button'} tabIndex={out ? -1 : 0}
      onKeyDown={e => { if (!out && e.key === 'Enter') onOpen() }} aria-label={out ? undefined : t('shop:a11y.open', { name: item.name })}>
      <h3 title={item.name}>{item.name}</h3>
      <span className="pr">{money(item.price)}</span>
      <div className="im"><Pic item={item} cats={cats} /></div>
      <div className="meta">
        <div className="row">
          <span className="fl">{out ? t('shop:card.soldOut') : tag ? <>{tagIcon(tag) ?? <Flame />}{tagLabel(tag)}</> : <><Flame />{t('shop:card.left', { count: item.available_portions })}</>}</span>
          {!out && <QuickAdd qty={qty} max={item.available_portions} name={item.name} onChange={onQty} />}
        </div>
      </div>
    </article>
  )
}

/* ---------- rotating promo banner ---------- */
function Banner({ items, sub, onOpen }: { items: MenuItem[]; sub: string; onOpen: (i: MenuItem) => void }) {
  const [i, setI] = useState(0)
  useEffect(() => { if (items.length < 2) return; const h = setInterval(() => setI(x => (x + 1) % items.length), 5000); return () => clearInterval(h) }, [items.length])
  const it = items[i % Math.max(1, items.length)]
  if (!it) return null
  return (
    <section className="s-banner" aria-roledescription="carousel" aria-label={t('shop:home.featured')}>
      <div className="s-banner-t" key={it.id} style={{ animation: 's-drop .3s ease-out' }}>
        <small>{sub}</small>
        <b>{it.name}</b>
        <span>{money(it.price)}</span>
        <button type="button" className="s-btn xs" onClick={() => onOpen(it)}>{t('shop:home.getNow')}</button>
      </div>
      <div className="s-banner-pic" key={`p${it.id}`} style={{ animation: 's-spin-in .5s ease-out' }}><Pic item={it} /></div>
      {items.length > 1 && <div className="s-banner-dots" aria-hidden="true">{items.map((x, j) => <i key={x.id} className={j === i ? 'on' : ''} />)}</div>}
    </section>
  )
}

/* ---------- bottom navigation ---------- */
/* The active pill is a separate accent blob (same goo filter and spring as the gooey search) that slides to the
   tapped tab. A slower trailing drop follows it; while they move the goo filter melts them into one stretched
   shape, and once they settle the filter is switched off so the pill is crisp. */
/* drops that trail the pill: smaller and slower the further back they are */

/* ---------- category scroll-spy: tap a category to scroll to it; a word-only bar follows the section in view ---------- */
const secId = (id: number) => `s-sec-${id}`
const BAR_OFFSET = 64   // height of the sticky category bar plus a little air

function useScrollSpy(ids: number[], enabled: boolean) {
  const rowRef = useRef<HTMLElement>(null)
  const [active, setActive] = useState<number | null>(null)
  const [stuck, setStuck] = useState(false)
  const lock = useRef<number | null>(null)          // while we scroll to a picked section, keep it highlighted
  const unlock = useRef<ReturnType<typeof setTimeout>>()
  const key = ids.join(',')

  useEffect(() => {
    if (!enabled) { setStuck(false); return }
    let raf = 0
    const measure = () => {
      raf = 0
      const row = rowRef.current
      setStuck(!!row && row.getBoundingClientRect().bottom < 8)
      if (lock.current != null) return
      let cur: number | null = null
      for (const id of ids) {
        const el = document.getElementById(secId(id))
        if (el && el.getBoundingClientRect().top <= BAR_OFFSET + 40) cur = id
      }
      const atEnd = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4
      if (atEnd && cur != null && ids.length) cur = ids[ids.length - 1]
      setActive(cur)
    }
    const onScroll = () => {
      if (lock.current != null) {   // the smooth scroll is still moving: release the lock once it settles
        clearTimeout(unlock.current)
        unlock.current = setTimeout(() => { lock.current = null; measure() }, 140)
      }
      if (!raf) raf = requestAnimationFrame(measure)
    }
    measure()
    window.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('resize', onScroll)
    return () => { window.removeEventListener('scroll', onScroll); window.removeEventListener('resize', onScroll); cancelAnimationFrame(raf); clearTimeout(unlock.current) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, enabled])

  const pick = (id: number) => {
    const el = document.getElementById(secId(id))
    if (!el) return
    lock.current = id
    setActive(id)
    clearTimeout(unlock.current)
    unlock.current = setTimeout(() => { lock.current = null }, 1200)   // fallback if no scroll happens
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY - BAR_OFFSET + 6, behavior: reduce ? 'auto' : 'smooth' })
  }
  return { rowRef, active, stuck, pick }
}

/** back to the top and open the header's search field */
function openSearch() {
  window.scrollTo({ top: 0, behavior: 'smooth' })
  setTimeout(() => document.querySelector<HTMLElement>('.s-hello .gooey-trigger')?.click(), 350)
}

function CatBar({ title, sub, groups, active, show, onPick }: { title: string; sub?: ReactNode; groups: { id: number; name: string }[]; active: number | null; show: boolean; onPick: (id: number) => void }) {
  const row = useRef<HTMLDivElement>(null)
  const btns = useRef<Record<number, HTMLButtonElement | null>>({})
  const group = useId()
  // keep the active chip in view: glide the row so it sits near the middle
  useEffect(() => {
    const r = row.current, b = active != null ? btns.current[active] : null
    if (!r || !b) return
    r.scrollTo({ left: b.offsetLeft - (r.clientWidth - b.offsetWidth) / 2, behavior: show ? 'smooth' : 'auto' })
  }, [active, show])
  return (
    <div className={`s-catbar ${show ? 'on' : ''}`} aria-hidden={!show}>
      <div className="s-cb-top">
        <span className="s-cb-side" />
        <div className="s-cb-ttl"><b>{title}</b>{sub && <small>{sub}</small>}</div>
        <button type="button" className="s-cb-side" tabIndex={show ? 0 : -1} aria-label={t('shop:home.search')} onClick={openSearch}><Search /></button>
      </div>
      <LayoutGroup id={group}>
        <div ref={row} className="s-cb-row">
          {groups.map(g => (
            <button key={g.id} ref={el => { btns.current[g.id] = el }} type="button" tabIndex={show ? 0 : -1} className={active === g.id ? 'on' : ''} onClick={() => onPick(g.id)}>
              {active === g.id && <motion.span layoutId="cat-pill" className="s-catbar-pill" transition={{ type: 'spring', stiffness: 520, damping: 42 }} />}
              <span className="s-cb-tx">{g.name}</span>
            </button>
          ))}
        </div>
      </LayoutGroup>
    </div>
  )
}

/** sold-out dishes go to the end; otherwise the menu order is kept (sort is stable) */
const inStockFirst = (xs: MenuItem[]) => [...xs].sort((a, b) => Number(isOut(a)) - Number(isOut(b)))

const TABS: View[] = ['home', 'favourites', 'cart', 'orders', 'profile']

function Nav({ view, go, count }: { view: View; go: (v: View) => void; count: number }) {
  const icons: Record<string, ReactNode> = { home: <House />, favourites: <Heart />, cart: <ShoppingBag />, orders: <Ticket />, profile: <User /> }
  const items: TabItem<View>[] = TABS.map(v => ({ key: v, icon: icons[v], label: t(`shop:nav.${v}`), badge: v === 'cart' ? count : undefined }))
  return <TabBar items={items} active={view} onSelect={go} label={t('shop:nav.label')} />
}

export function ShopApp(p: ShopProps) {
  const { cart } = p
  const menu = useMenu()
  const settings = useSettings()
  const favs = useFavourites()
  const nav = useShopNav()
  const cafe = settings.data?.name ?? t('common:app.name')
  const cats = menu.data?.categories ?? []
  const all = menu.data?.items
  const { count } = cartTotals(cart, all)

  /* home state */
  const [q, setQ] = useState('')
  const dq = useDebounced(q.trim(), 200)
  const search = useQuery({ queryKey: ['menu', 'q', dq], queryFn: () => Public.menu(dq), enabled: dq.length > 0 })

  const live = useMemo(() => (all ?? []).filter(i => i.active), [all])
  const groups = useMemo(() => {
    const g = cats.map(c => ({ id: c.id, name: c.name, icon: c.icon, name_en: c.name_en, items: inStockFirst(live.filter(i => i.category_id === c.id)) })).filter(x => x.items.length)
    const rest = inStockFirst(live.filter(i => !cats.some(c => c.id === i.category_id)))
    if (rest.length) g.push({ id: -1, name: t('shop:home.other'), icon: null, name_en: undefined, items: rest })
    return g
  }, [cats, live])
  const spy = useScrollSpy(groups.map(g => g.id), nav.view === 'home' && !dq)
  const popular = useMemo(() => {
    const ok = live.filter(i => !isOut(i))
    return [...ok.filter(i => i.image_url), ...ok.filter(i => !i.image_url)]
  }, [live])

  /* notifications badge */
  const device = useDeviceOrders(p.scope)
  const unseen = device.orders.some(o => !readSeen().includes(noteStamp(o)))

  const card = (i: MenuItem) => (
    <ProductCard key={i.id} item={i} cats={cats} qty={cart.lines[i.id] ?? 0} onOpen={() => nav.openDish(i.id)} onQty={n => cart.setQty(i.id, Math.max(0, Math.min(n, i.available_portions)))} />
  )
  const detail = nav.dish != null ? all?.find(i => i.id === nav.dish) ?? null : null
  useEffect(() => {
    const lock = !!detail
    document.body.style.overflow = lock ? 'hidden' : ''
    return () => { document.body.style.overflow = '' }
  }, [detail])

  const loading = menu.isLoading || (dq && search.isLoading)
  const skeleton = <div className="s-grid">{[0, 1, 2, 3].map(i => <div key={i} className="s-skel" style={{ height: 250 }} />)}</div>
  const results = inStockFirst((search.data?.items ?? []).filter(i => i.active))

  let body: ReactNode
  if (nav.view === 'cart') {
    body = <CartView {...p} cats={cats} items={all} onBack={nav.back} onOpen={nav.openDish} onBrowse={() => nav.go('home')} />
  } else if (nav.view === 'alerts') {
    body = <Alerts orders={device.orders} loading={device.loading} cafe={cafe} trackBase={p.trackBase} onBack={nav.back} onSeen={() => markSeen(device.orders.map(noteStamp))} />
  } else if (nav.view === 'profile') {
    body = <Profile signInTo={p.signInTo} classicLink={p.classicLink} />
  } else if (nav.view === 'orders') {
    body = p.ordersView
  } else if (nav.view === 'favourites') {
    const list = inStockFirst(live.filter(i => favs.has(i.id)))
    body = <>
      <header className="s-head left"><h1>{t('shop:fav.title')}</h1></header>
      {menu.isLoading ? skeleton : list.length === 0
        ? <Empty art={<Heart />} title={t('shop:fav.emptyTitle')} text={t('shop:fav.emptyText')} action={<button type="button" className="s-btn sm" onClick={() => nav.go('home')}>{t('shop:fav.browse')}</button>} />
        : <div className="s-grid" style={{ paddingTop: 8 }}>{list.map(card)}</div>}
    </>
  } else {
    body = <>
      <header className="s-hello">
        <div className="s-hello-t">
          <small>{p.hello}{p.helloPlace && <> · {p.helloPlace}</>}</small>
          {p.onHelloClick ? <button type="button" onClick={p.onHelloClick}>{cafe}<ChevronRight /></button> : <b>{cafe}</b>}
        </div>
        <GooeyInput overlay overlayLeft={18} expandedOffset={50} className="s-gooey" value={q} onValueChange={setQ} placeholder={t('shop:home.searchPh')} aria-label={t('shop:home.search')} />
        <Round onClick={() => nav.go('alerts')} aria-label={unseen ? t('shop:alerts.unread') : t('shop:alerts.title')}><Bell />{unseen && <span className="dot" />}</Round>
      </header>
      {p.notice}

      {!dq && groups.length > 0 && <CatBar title={cafe} sub={p.helloPlace} groups={groups} active={spy.active} show={spy.stuck} onPick={spy.pick} />}
      {!dq && groups.length > 0 && (
        <nav ref={spy.rowRef} className="s-cats" aria-label={t('shop:home.categories')}>
          {groups.map(g => {
            const kind = (g.icon as Food | null | undefined) ?? foodFor(g.name, g.name_en)
            return (
              <button key={g.id} type="button" className={`s-cat ${spy.active === g.id ? 'on' : ''}`} onClick={() => spy.pick(g.id)}>
                <span className="ic" aria-hidden="true"><FoodIcon kind={kind} /></span>
                <span className="lb">{g.name}</span>
              </button>
            )
          })}
        </nav>
      )}

      {dq ? <>
        <div className="s-sec-h"><h2>{t('shop:home.results', { q: dq })}</h2></div>
        {loading ? skeleton : results.length ? <div className="s-grid">{results.map(card)}</div> : <Empty art={<Search />} title={t('shop:home.noMatch')} text={t('shop:home.noMatchText')} />}
      </> : <>
        {popular.length > 0 && <Banner items={popular.slice(0, 3)} sub={p.scope === 'dine_in' ? t('shop:home.todayPick') : t('shop:home.orderOnline')} onOpen={i => nav.openDish(i.id)} />}
        {menu.error && <Empty art={<Frown />} title={t('shop:home.loadError')} action={<button type="button" className="s-btn sm" onClick={() => void menu.refetch()}>{t('shop:common.retry')}</button>} />}
        {loading && <><div className="s-sec-h"><h2>{t('shop:home.popular')}</h2></div>{skeleton}</>}
        {!loading && !menu.error && live.length === 0 && <Empty art={<UtensilsCrossed />} title={t('shop:home.empty')} />}
        {popular.length > 0 && <>
          <div className="s-sec-h"><h2>{t('shop:home.popular')}</h2></div>
          <div className="s-grid">{popular.slice(0, 4).map(card)}</div>
        </>}
        {groups.map(g => (
          <section key={g.id} id={secId(g.id)} className="s-sec">
            <div className="s-sec-h"><h2>{g.name}</h2></div>
            <div className="s-grid">{g.items.map(card)}</div>
          </section>
        ))}
      </>}
    </>
  }

  return (
    <div className="shop">
      <div className="s-screen">
        <Page page={nav.view} index={TABS.indexOf(nav.view)}>{body}</Page>
        {nav.view !== 'cart' && nav.view !== 'alerts' && <Nav view={nav.view} go={nav.go} count={count} />}
      </div>
      {detail && (
        <Detail key={detail.id} item={detail} all={all ?? []} cats={cats} cart={cart} fav={favs.has(detail.id)} onFav={() => favs.toggle(detail.id)}
          onClose={nav.closeDish} onOpen={nav.openDish} onCart={() => nav.go('cart')} />
      )}
    </div>
  )
}
