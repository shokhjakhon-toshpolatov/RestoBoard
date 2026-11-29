import { useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Bell, ChevronRight, Flame, Frown, Heart, House, Minus, Plus, Search, ShoppingBag, Ticket, User, UtensilsCrossed, X } from 'lucide-react'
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
import './shop.css'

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
  accountLink?: { label: string; to: string }
  classicLink: string
}

function useDebounced<T>(v: T, ms: number): T {
  const [d, setD] = useState(v)
  useEffect(() => { const h = setTimeout(() => setD(v), ms); return () => clearTimeout(h) }, [v, ms])
  return d
}

/* ---------- quick add: + → "− 1 +" while you tap, then shrinks back to a compact "1" ---------- */
function QuickAdd({ qty, max, name, onChange }: { qty: number; max: number; name: string; onChange: (n: number) => void }) {
  const [open, setOpen] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout>>()
  const poke = () => { setOpen(true); clearTimeout(timer.current); timer.current = setTimeout(() => setOpen(false), 2500) }
  useEffect(() => () => clearTimeout(timer.current), [])
  useEffect(() => { if (qty === 0) setOpen(false) }, [qty])
  const set = (n: number) => { onChange(n); if (n > 0) poke() }
  if (qty === 0) {
    return <button type="button" className="s-qa add" disabled={max <= 0} onClick={e => { e.stopPropagation(); set(1) }} aria-label={t('shop:a11y.add', { name })}><Plus /></button>
  }
  if (!open) {
    return <button type="button" className="s-qa compact" onClick={e => { e.stopPropagation(); poke() }} aria-label={t('shop:a11y.inCart', { name, count: qty })}>{qty}</button>
  }
  return (
    <div className="s-qa open" onClick={e => e.stopPropagation()} onPointerMove={poke}>
      <button type="button" onClick={() => set(qty - 1)} aria-label={t('shop:a11y.less', { name })}><Minus /></button>
      <span aria-live="polite">{qty}</span>
      <button type="button" disabled={qty >= max} onClick={() => set(qty + 1)} aria-label={t('shop:a11y.more', { name })}><Plus /></button>
    </div>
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
function Nav({ view, go, count }: { view: View; go: (v: View) => void; count: number }) {
  const items: { v: View; icon: ReactNode; label: string; badge?: number }[] = [
    { v: 'home', icon: <House />, label: t('shop:nav.home') },
    { v: 'favourites', icon: <Heart />, label: t('shop:nav.favourites') },
    { v: 'cart', icon: <ShoppingBag />, label: t('shop:nav.cart'), badge: count },
    { v: 'orders', icon: <Ticket />, label: t('shop:nav.orders') },
    { v: 'profile', icon: <User />, label: t('shop:nav.profile') },
  ]
  return (
    <nav className="s-nav" aria-label={t('shop:nav.label')}>
      {items.map(x => (
        <button key={x.v} type="button" className={view === x.v ? 'on' : ''} onClick={() => go(x.v)} aria-label={x.label} aria-current={view === x.v ? 'page' : undefined}>
          {x.icon}<span className="lb">{x.label}</span>{!!x.badge && <i>{x.badge}</i>}
        </button>
      ))}
    </nav>
  )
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
  const [searching, setSearching] = useState(false)
  const [q, setQ] = useState('')
  const dq = useDebounced(q.trim(), 200)
  const search = useQuery({ queryKey: ['menu', 'q', dq], queryFn: () => Public.menu(dq), enabled: dq.length > 0 })
  const [cat, setCat] = useState<number | null>(null)
  const [allPopular, setAllPopular] = useState(false)
  const searchRef = useRef<HTMLInputElement>(null)
  useEffect(() => { if (searching) searchRef.current?.focus() }, [searching])

  const live = useMemo(() => (all ?? []).filter(i => i.active), [all])
  const groups = useMemo(() => {
    const g = cats.map(c => ({ id: c.id, name: c.name, icon: c.icon, name_en: c.name_en, items: live.filter(i => i.category_id === c.id) })).filter(x => x.items.length)
    const rest = live.filter(i => !cats.some(c => c.id === i.category_id))
    if (rest.length) g.push({ id: -1, name: t('shop:home.other'), icon: null, name_en: undefined, items: rest })
    return g
  }, [cats, live])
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
  const results = (search.data?.items ?? []).filter(i => i.active)
  const selected = groups.find(g => g.id === cat)

  let body: ReactNode
  if (nav.view === 'cart') {
    body = <CartView {...p} cats={cats} items={all} onBack={nav.back} onOpen={nav.openDish} onBrowse={() => nav.go('home')} />
  } else if (nav.view === 'alerts') {
    body = <Alerts orders={device.orders} loading={device.loading} cafe={cafe} trackBase={p.trackBase} onBack={nav.back} onSeen={() => markSeen(device.orders.map(noteStamp))} />
  } else if (nav.view === 'profile') {
    body = <Profile accountLink={p.accountLink} classicLink={p.classicLink} />
  } else if (nav.view === 'orders') {
    body = p.ordersView
  } else if (nav.view === 'favourites') {
    const list = live.filter(i => favs.has(i.id))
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
        <Round onClick={() => { setSearching(s => !s); if (searching) setQ('') }} aria-label={t('shop:home.search')} aria-expanded={searching}>{searching ? <X /> : <Search />}</Round>
        <Round onClick={() => nav.go('alerts')} aria-label={unseen ? t('shop:alerts.unread') : t('shop:alerts.title')}><Bell />{unseen && <span className="dot" />}</Round>
      </header>
      {searching && (
        <div className="s-search" role="search">
          <Search />
          <input ref={searchRef} value={q} onChange={e => setQ(e.target.value)} placeholder={t('shop:home.searchPh')} aria-label={t('shop:home.search')} onKeyDown={e => { if (e.key === 'Escape') { setSearching(false); setQ('') } }} />
          {q && <button type="button" onClick={() => setQ('')} aria-label={t('shop:home.clear')}><X /></button>}
        </div>
      )}
      {p.notice}

      {!dq && groups.length > 0 && (
        <nav className="s-cats" aria-label={t('shop:home.categories')}>
          {groups.map(g => {
            const kind = (g.icon as Food | null | undefined) ?? foodFor(g.name, g.name_en)
            return (
              <button key={g.id} type="button" className={`s-cat ${cat === g.id ? 'on' : ''}`} aria-pressed={cat === g.id} onClick={() => { setCat(c => c === g.id ? null : g.id); window.scrollTo({ top: 0, behavior: 'smooth' }) }}>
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
      </> : selected ? <>
        <div className="s-sec-h"><h2>{selected.name}</h2><button type="button" onClick={() => setCat(null)}>{t('shop:home.clearFilter')}</button></div>
        <div className="s-grid">{selected.items.map(card)}</div>
      </> : <>
        {popular.length > 0 && <Banner items={popular.slice(0, 3)} sub={p.scope === 'dine_in' ? t('shop:home.todayPick') : t('shop:home.orderOnline')} onOpen={i => nav.openDish(i.id)} />}
        {menu.error && <Empty art={<Frown />} title={t('shop:home.loadError')} action={<button type="button" className="s-btn sm" onClick={() => void menu.refetch()}>{t('shop:common.retry')}</button>} />}
        {loading && <><div className="s-sec-h"><h2>{t('shop:home.popular')}</h2></div>{skeleton}</>}
        {!loading && !menu.error && live.length === 0 && <Empty art={<UtensilsCrossed />} title={t('shop:home.empty')} />}
        {popular.length > 0 && <>
          <div className="s-sec-h">
            <h2>{t('shop:home.popular')}</h2>
            {popular.length > 4 && <button type="button" onClick={() => setAllPopular(v => !v)}>{allPopular ? t('shop:home.showLess') : t('shop:home.seeAll')}</button>}
          </div>
          <div className="s-grid">{popular.slice(0, allPopular ? undefined : 4).map(card)}</div>
        </>}
        {!allPopular && groups.map(g => (
          <section key={g.id}>
            <div className="s-sec-h">
              <h2>{g.name}</h2>
              {g.items.length > 4 && <button type="button" onClick={() => { setCat(g.id); window.scrollTo({ top: 0, behavior: 'smooth' }) }}>{t('shop:home.seeAll')}</button>}
            </div>
            <div className="s-grid">{g.items.slice(0, 4).map(card)}</div>
          </section>
        ))}
      </>}
    </>
  }

  return (
    <div className="shop">
      <div className="s-screen">
        {body}
        {nav.view !== 'cart' && nav.view !== 'alerts' && <Nav view={nav.view} go={nav.go} count={count} />}
      </div>
      {detail && (
        <Detail key={detail.id} item={detail} all={all ?? []} cats={cats} cart={cart} fav={favs.has(detail.id)} onFav={() => favs.toggle(detail.id)}
          onClose={nav.closeDish} onOpen={nav.openDish} onCart={() => nav.go('cart')} />
      )}
    </div>
  )
}
