import { useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Flame, Monitor, Moon, MoreHorizontal, Minus, Plus, Search, ShoppingBasket, Sun, Trash2, UtensilsCrossed, X } from 'lucide-react'
import { Button, EmptyState, Skeleton } from '../ui'
import { Public } from '../../api'
import type { MenuItem } from '../../api'
import { money } from '../../lib/format'
import { t, LANGS, LANG_NAME } from '../../i18n'
import { usePickLang } from '../../i18n/LangSwitcher'
import { useTheme } from '../../theme/theme'
import type { ThemeMode } from '../../theme/theme'
import { THEME_LABELS } from '../../theme/labels'
import type { Cart } from './useCart'
import { DishTags, tagIcon, tagLabel } from '../ops/tags'

function useDebounced<T>(v: T, ms: number): T {
  const [d, setD] = useState(v)
  useEffect(() => { const t = setTimeout(() => setD(v), ms); return () => clearTimeout(t) }, [v, ms])
  return d
}

export function useMenu() {
  return useQuery({ queryKey: ['menu'], queryFn: () => Public.menu(), refetchInterval: 30_000 })
}

export function cartTotals(cart: Cart, items: MenuItem[] | undefined) {
  let count = 0, total = 0
  const lines: { item: MenuItem; qty: number }[] = []
  for (const [id, q] of Object.entries(cart.lines)) {
    const item = items?.find(i => i.id === Number(id))
    if (!item) continue
    count += q; total += q * Number(item.price)
    lines.push({ item, qty: q })
  }
  return { count, total, lines }
}

const isOut = (i: MenuItem) => !i.active || i.available_portions <= 0

/* ---- icons drawn in the design's style ---- */
const Svg = ({ children, size = 22 }: { children: ReactNode; size?: number }) =>
  <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{children}</svg>
/** Rounded filled arrowhead with a short grey stem. */
const BackIcon = () => <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M12.5 12h6.5" stroke="#9A9A9A" strokeWidth="2.4" strokeLinecap="round" /><path d="M4.6 11.2 10.8 7.1c.7-.4 1.4 0 1.4.8v8.2c0 .8-.7 1.2-1.4.8l-6.2-4.1a.95.95 0 0 1 0-1.6z" fill="#0B0B0B" /></svg>
const HomeIcon = () => <Svg><path d="M4.5 10.2 12 4.3l7.5 5.9v8.3a2 2 0 0 1-2 2h-11a2 2 0 0 1-2-2z" /><path d="M9.6 14.6c1.3 1.1 3.5 1.1 4.8 0" /></Svg>
const BagIcon = () => <Svg><path d="M5.2 8.5h13.6l-1.1 10.3a2 2 0 0 1-2 1.7H8.3a2 2 0 0 1-2-1.7z" /><path d="M9 8.5V7.4a3 3 0 0 1 6 0v1.1" /></Svg>
const RouteIcon = () => <Svg><circle cx="6" cy="18" r="2.2" /><circle cx="18" cy="6" r="2.2" /><path d="M8.3 18h6.9a3 3 0 0 0 0-6H8.8a3 3 0 0 1 0-6h6.9" /></Svg>
const UserIcon = () => <Svg><circle cx="12" cy="8" r="3.6" /><path d="M5 20.2c1.3-3.6 4-5.2 7-5.2s5.7 1.6 7 5.2" /></Svg>
/** Filled clock (black disc, light hands), as in the design's time chips. */
const ClockIcon = ({ className }: { className?: string }) => <svg className={`m-clock ${className ?? ''}`} viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><circle cx="12" cy="12" r="10" fill="currentColor" /><path d="M12 7v5l3 2" fill="none" strokeWidth="2.2" strokeLinecap="round" /></svg>

/** "Grilled Chicken Breast" → **Grilled** Chicken **Breast**. */
function TwoTone({ text }: { text: string }) {
  const w = text.trim().split(/\s+/)
  if (w.length < 2) return <b>{text}</b>
  if (w.length === 2) return <><b>{w[0]}</b> <span className="soft">{w[1]}</span></>
  return <><b>{w[0]}</b> <span className="soft">{w.slice(1, -1).join(' ')}</span> <b>{w[w.length - 1]}</b></>
}

/** Price with the currency set small. */
function Price({ value, className }: { value: number | string; className?: string }) {
  const s = money(value)
  const i = s.search(/[\s ](?=[^\s ]+$)/)
  return <span className={`m-price ${className ?? ''}`}>{i > 0 ? <>{s.slice(0, i)}<small>{s.slice(i + 1)}</small></> : s}</span>
}

function Pic({ item, className }: { item: MenuItem; className?: string }) {
  return item.image_url
    ? <img className={className} src={item.image_url} alt="" loading="lazy" />
    : <div className={`${className ?? ''} m-ph`}><UtensilsCrossed /></div>
}

function Stepper({ qty, max, onChange, name }: { qty: number; max: number; onChange: (q: number) => void; name: string }) {
  return (
    <div className="m-step" onClick={e => e.stopPropagation()}>
      <button className="minus" onClick={() => onChange(qty - 1)} aria-label={t('customer:menu.removeOne', { name })}><Minus /></button>
      <span>{qty}</span>
      <button className="plus" onClick={() => onChange(qty + 1)} disabled={qty >= max} aria-label={t('customer:menu.addOne', { name })}><Plus /></button>
    </div>
  )
}

export interface ServiceLine { icon: ReactNode; text: string }
export interface NavItem { label: string; to?: string; onClick?: () => void }

function FeatureCard({ item, qty, onOpen, onAdd }: { item: MenuItem; qty: number; onOpen: () => void; onAdd: () => void }) {
  return (
    <article className="m-feat" onClick={onOpen} role="button" tabIndex={0} onKeyDown={e => { if (e.key === 'Enter') onOpen() }} aria-label={t('customer:menu.open', { name: item.name })}>
      {item.prep_minutes ? <span className="m-time"><ClockIcon />{t('customer:menu.prep', { n: item.prep_minutes })}</span> : <span />}
      <h3><TwoTone text={item.name} /></h3>
      <div className="m-feat-plate">
        <Pic item={item} className="m-plate" />
        {(item.dietary ?? []).slice(0, 2).map((tg, i) => <span key={tg} className={`m-float glass f${i}`}>{tagIcon(tg)}{tagLabel(tg)}</span>)}
      </div>
      <div className="m-feat-foot">
        <Price value={item.price} className="xl" />
        <button className="m-cart-btn" onClick={e => { e.stopPropagation(); onAdd() }} disabled={qty >= item.available_portions} aria-label={t('customer:menu.add', { name: item.name })}>
          <BagIcon />{qty > 0 && <i>{qty}</i>}
        </button>
      </div>
    </article>
  )
}

/** Menu row in the design's list style: inset photo, meta line, black price pill, orange round button. */
export function DishRow({ item, qty, service, onChange, onOpen }: { item: MenuItem; qty: number; service: ServiceLine; onChange: (q: number) => void; onOpen?: () => void }) {
  const out = isOut(item)
  const click = out ? undefined : onOpen
  const firstTag = item.dietary?.[0]
  return (
    <li className={`m-item ${out ? 'out' : ''} ${qty > 0 ? 'has' : ''}`} onClick={click} role={click ? 'button' : undefined} tabIndex={click ? 0 : undefined} onKeyDown={e => { if (e.key === 'Enter' && click) click() }}>
      <div className="m-item-pic"><Pic item={item} className="m-row-pic" /></div>
      <div className="m-item-b">
        {!out && item.available_portions <= 3
          ? <small className="hot"><Flame />{t('customer:menu.left', { count: item.available_portions })}</small>
          : firstTag ? <small>{tagIcon(firstTag)}{tagLabel(firstTag)}</small> : <small />}
        <h3>{item.name}</h3>
        {item.description && <p>{item.description}</p>}
        <div className="m-meta">
          {item.prep_minutes ? <span><ClockIcon />{t('customer:menu.prep', { n: item.prep_minutes })}</span> : null}
          {item.prep_minutes ? <i /> : null}
          <span>{service.icon}{service.text}</span>
        </div>
      </div>
      <Price value={item.price} className="m-tagp" />
      <div className="m-item-act">
        {out ? <span className="m-sold">{t('customer:menu.soldOut')}</span>
          : qty > 0 ? <Stepper qty={qty} max={item.available_portions} onChange={onChange} name={item.name} />
          : <button className="m-go" onClick={e => { e.stopPropagation(); onChange(1) }} aria-label={t('customer:menu.add', { name: item.name })}><Plus /></button>}
      </div>
    </li>
  )
}

/** Cart row: "•••" (or a left swipe) slides it over to show the frosted trash card. */
function CartRow({ item, qty, cart }: { item: MenuItem; qty: number; cart: Cart }) {
  const [open, setOpen] = useState(false)
  const x0 = useRef<number | null>(null)
  return (
    <li className={`m-swipe ${open ? 'open' : ''}`}
      onTouchStart={e => { x0.current = e.touches[0].clientX }}
      onTouchEnd={e => { if (x0.current == null) return; const dx = e.changedTouches[0].clientX - x0.current; if (dx < -40) setOpen(true); if (dx > 40) setOpen(false); x0.current = null }}>
      <div className="m-row m-cart-row">
        <div className="m-row-pic-w"><Pic item={item} className="m-row-pic" /></div>
        <div className="m-row-b">
          <h3>{item.name}</h3>
          {item.description && <p>{item.description}</p>}
          <div className="m-row-f">
            <Price value={qty * Number(item.price)} />
            <Stepper qty={qty} max={item.available_portions} onChange={n => cart.setQty(item.id, n)} name={item.name} />
          </div>
        </div>
        <button className="m-dots" onClick={() => setOpen(o => !o)} aria-label={t('customer:menu.options')} aria-expanded={open}><MoreHorizontal /></button>
      </div>
      <button className="m-trash" tabIndex={open ? 0 : -1} onClick={() => cart.setQty(item.id, 0)} aria-label={t('customer:menu.removeAll', { name: item.name })}><Trash2 /></button>
    </li>
  )
}

function DishDetail({ item, related, cart, service, onClose, onOpen, onOrder }: {
  item: MenuItem; related: MenuItem[]; cart: Cart; service: ServiceLine; onClose: () => void; onOpen: (i: MenuItem) => void; onOrder: () => void
}) {
  const qty = cart.lines[item.id] ?? 0
  const out = isOut(item)
  const scroller = useRef<HTMLDivElement>(null)
  useEffect(() => { scroller.current?.scrollTo({ top: 0 }) }, [item.id])
  return (
    <div className="m-detail" role="dialog" aria-label={item.name}>
      <div className="m-detail-scroll" ref={scroller}>
        <div className="m-hero">
          <Pic item={item} className="m-hero-pic" />
          <button className="m-round m-back" onClick={onClose} aria-label={t('customer:menu.back')}><BackIcon /></button>
        </div>
        <div className="m-detail-b">
          <div className="m-title-row">
            <h1><TwoTone text={item.name} /></h1>
            <Price value={item.price} className="accent lg" />
          </div>
          <div className="m-facts">
            <span>{service.icon}{service.text}</span>
            {item.prep_minutes ? <span><ClockIcon />{t('customer:menu.prep', { n: item.prep_minutes })}</span> : null}
            <span><Flame />{out ? t('customer:menu.soldOut') : t('customer:menu.left', { count: item.available_portions })}</span>
          </div>
          <DishTags dietary={item.dietary} allergens={item.allergens} />
          {item.description && <>
            <h2>{t('customer:menu.description')}</h2>
            <p className="m-desc">{item.description}</p>
          </>}
          {related.length > 0 && <>
            <h2>{t('customer:menu.oftenWith')}</h2>
            <div className="m-often">
              {related.map(r => (
                <button key={r.id} onClick={() => onOpen(r)} aria-label={t('customer:menu.open', { name: r.name })} title={r.name}>
                  <Pic item={r} className="m-plate" />
                </button>
              ))}
            </div>
          </>}
        </div>
      </div>
      {!out && (
        <div className="m-detail-f">
          {qty > 0
            ? <div className="m-pill glass"><Stepper qty={qty} max={item.available_portions} onChange={n => cart.setQty(item.id, n)} name={item.name} /></div>
            : <button className="m-pill glass" onClick={() => cart.setQty(item.id, 1)}>{t('customer:menu.addToCart')}</button>}
          <button className="m-pill ink" onClick={() => { if (!qty) cart.setQty(item.id, 1); onOrder() }}>{t('customer:menu.orderNow')}</button>
        </div>
      )}
    </div>
  )
}

const THEME_OPTS: { m: ThemeMode; icon: ReactNode }[] = [{ m: 'system', icon: <Monitor /> }, { m: 'light', icon: <Sun /> }, { m: 'dark', icon: <Moon /> }]

/** Behind the person button: language, theme and (online) the account link. */
function Settings({ onClose, accountLink }: { onClose: () => void; accountLink?: { label: string; to: string } }) {
  const { lang, pick } = usePickLang()
  const { mode, setMode } = useTheme()
  return (
    <>
      <div className="m-scrim" onClick={onClose} />
      <div className="m-settings glass" role="dialog" aria-label={t('customer:menu.settings')}>
        <div className="m-settings-h"><h2>{t('customer:menu.settings')}</h2><button className="m-round sm" onClick={onClose} aria-label={t('common:actions.close')}><X /></button></div>
        <h3>{t('common:language.label')}</h3>
        <div className="m-choice">{LANGS.map(l => <button key={l} className={l === lang ? 'on' : ''} aria-pressed={l === lang} onClick={() => void pick(l)}>{LANG_NAME[l]}</button>)}</div>
        <h3>{THEME_LABELS.menuTitle}</h3>
        <div className="m-choice">{THEME_OPTS.map(o => <button key={o.m} className={mode === o.m ? 'on' : ''} aria-pressed={mode === o.m} onClick={() => setMode(o.m)}>{o.icon}{THEME_LABELS[o.m]}</button>)}</div>
        {accountLink && <Link className="m-pill ink wide" to={accountLink.to}>{accountLink.label}</Link>}
      </div>
    </>
  )
}

export function MenuBrowser({ cart, cartAction, place, service, track, accountLink, headerExtra, banner }: {
  cart: Cart
  /** Header left block: small label + bold name. */
  place: { icon: ReactNode; label: string; name?: string; onClick?: () => void; ariaLabel?: string }
  service: ServiceLine
  /** Nav "route" button: order tracking / the table's tab. */
  track: NavItem
  accountLink?: { label: string; to: string }
  headerExtra?: ReactNode
  banner?: ReactNode
  cartAction: { label: string; onClick: () => void; busy?: boolean; error?: string | null; disabledReason?: string | null; fee?: { label: string; value: number | null } }
}) {
  const menu = useMenu()
  const settings = useQuery({ queryKey: ['settings'], queryFn: Public.settings, retry: false })
  const [q, setQ] = useState('')
  const dq = useDebounced(q.trim(), 150)
  const search = useQuery({ queryKey: ['menu', 'q', dq], queryFn: () => Public.menu(dq), enabled: dq.length > 0 })
  const [sheet, setSheet] = useState(false)
  const [prefs, setPrefs] = useState(false)
  const [detailId, setDetailId] = useState<number | null>(null)
  const [activeCat, setActiveCat] = useState<number | null>(null)
  const sectionRefs = useRef<Record<number, HTMLElement | null>>({})

  const all = menu.data?.items
  const visible = dq ? search.data?.items : all
  const cats = menu.data?.categories ?? []
  const groups = useMemo(() => {
    const items = (visible ?? []).filter(i => i.active)
    const out = cats.map(c => ({ c, items: items.filter(i => i.category_id === c.id) })).filter(g => g.items.length)
    const rest = items.filter(i => !cats.some(c => c.id === i.category_id))
    if (rest.length) out.push({ c: { id: -1, name: t('customer:menu.other') }, items: rest })
    return out
  }, [visible, cats])
  const popular = useMemo(() => {
    const ok = (all ?? []).filter(i => !isOut(i))
    return [...ok.filter(i => i.image_url), ...ok.filter(i => !i.image_url)].slice(0, 8)
  }, [all])

  useEffect(() => {
    if (dq || !groups.length) return
    const obs = new IntersectionObserver(es => {
      const hit = es.filter(e => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0]
      if (hit) setActiveCat(Number((hit.target as HTMLElement).dataset.cat))
    }, { rootMargin: '-90px 0px -70% 0px' })
    Object.values(sectionRefs.current).forEach(el => el && obs.observe(el))
    return () => obs.disconnect()
  }, [groups, dq])

  const detail = detailId != null ? all?.find(i => i.id === detailId) ?? null : null
  const overlayOpen = sheet || !!detail || prefs
  useEffect(() => {
    if (!overlayOpen) return
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const h = (e: KeyboardEvent) => { if (e.key !== 'Escape') return; if (prefs) setPrefs(false); else if (sheet) setSheet(false); else setDetailId(null) }
    window.addEventListener('keydown', h)
    return () => { document.body.style.overflow = prev; window.removeEventListener('keydown', h) }
  }, [overlayOpen, sheet, prefs])

  const { count, total, lines } = cartTotals(cart, all)
  const fee = cartAction.fee?.value ?? 0
  const jump = (id: number) => { setActiveCat(id); sectionRefs.current[id]?.scrollIntoView({ behavior: 'smooth', block: 'start' }) }
  const add = (i: MenuItem) => cart.setQty(i.id, Math.min((cart.lines[i.id] ?? 0) + 1, i.available_portions))
  const related = detail ? (all ?? []).filter(i => i.id !== detail.id && !isOut(i) && i.category_id !== detail.category_id).slice(0, 8) : []
  const placeBody = <><span className="c-top-ic">{place.icon}</span><span className="c-top-t"><small>{place.label}</small><b>{place.name ?? settings.data?.name ?? t('common:app.name')}</b></span></>

  return (
    <>
      <header className="c-top">
        {place.onClick
          ? <button className="c-place" onClick={place.onClick} aria-label={place.ariaLabel}>{placeBody}</button>
          : <div className="c-place">{placeBody}</div>}
        {headerExtra}
        <button className="c-round c-cart" onClick={() => setSheet(true)} aria-label={t('customer:menu.viewCart')}><ShoppingBasket />{count > 0 && <i>{count}</i>}</button>
      </header>
      {banner}

      <h1 className="m-hello">{t('customer:menu.heroA')} <span className="soft">{t('customer:menu.heroB')}</span> {t('customer:menu.heroC')}</h1>
      <div className="m-search-row">
        <div className="m-search">
          <span className="ic"><Search /></span>
          <input value={q} onChange={e => setQ(e.target.value)} placeholder={t('customer:menu.search')} aria-label={t('customer:menu.search')} />
          {q && <button onClick={() => setQ('')} aria-label={t('customer:menu.clearSearch')}><X /></button>}
        </div>
      </div>

      {!dq && groups.length > 1 && (
        <nav className="m-cats" aria-label={t('customer:menu.categories')}>
          {groups.map(g => {
            const thumb = g.items.find(i => i.image_url)
            return (
              <button key={g.c.id} className={activeCat === g.c.id ? 'on' : ''} onClick={() => jump(g.c.id)}>
                <span className="th">{thumb ? <img src={thumb.image_url!} alt="" /> : <UtensilsCrossed />}</span><span className="lb">{g.c.name}</span>
              </button>
            )
          })}
        </nav>
      )}

      {!dq && popular.length > 0 && <>
        <div className="m-h"><h2>{t('customer:menu.popular')}</h2></div>
        <div className="m-carousel-w">
          <div className="m-carousel">
            {popular.map(i => <FeatureCard key={i.id} item={i} qty={cart.lines[i.id] ?? 0} onOpen={() => setDetailId(i.id)} onAdd={() => add(i)} />)}
          </div>
        </div>
      </>}

      <main>
        {(menu.isLoading || (dq && search.isLoading)) && <div className="stack c-pad">{[0, 1, 2, 3].map(i => <Skeleton key={i} h={110} />)}</div>}
        {(menu.error || search.error) && <EmptyState error text={t('customer:menu.loadError')} action={<Button onClick={() => void menu.refetch()}>{t('common:actions.tryAgain')}</Button>} />}
        {!menu.isLoading && !menu.error && groups.length === 0 && <EmptyState text={dq ? t('customer:menu.noMatch', { q: dq }) : t('customer:menu.empty')} />}
        {groups.map(g => (
          <section key={g.c.id} data-cat={g.c.id} ref={el => { sectionRefs.current[g.c.id] = el }} className="m-sec">
            <div className="m-h in"><h2>{g.c.name}</h2></div>
            <ul className="m-rows">{g.items.map(i => <DishRow key={i.id} item={i} qty={cart.lines[i.id] ?? 0} service={service} onChange={n => cart.setQty(i.id, n)} onOpen={() => setDetailId(i.id)} />)}</ul>
          </section>
        ))}
      </main>

      {!overlayOpen && (
        <nav className="m-nav" aria-label={t('customer:menu.nav')}>
          <button className="on" onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })} aria-label={t('customer:menu.home')}><HomeIcon /></button>
          <button onClick={() => setSheet(true)} aria-label={t('customer:menu.viewCart')}><BagIcon />{count > 0 && <i>{count}</i>}</button>
          {track.to
            ? <Link to={track.to} aria-label={track.label} title={track.label}><RouteIcon /></Link>
            : <button onClick={track.onClick} aria-label={track.label} title={track.label}><RouteIcon /></button>}
          <button onClick={() => setPrefs(true)} aria-label={t('customer:menu.settings')} title={t('customer:menu.settings')}><UserIcon /></button>
        </nav>
      )}

      {prefs && <Settings onClose={() => setPrefs(false)} accountLink={accountLink} />}

      {detail && <DishDetail item={detail} related={related} cart={cart} service={service} onClose={() => setDetailId(null)} onOpen={i => setDetailId(i.id)} onOrder={() => setSheet(true)} />}

      {sheet && (
        <div className="m-cart" role="dialog" aria-label={t('customer:menu.yourOrder')}>
          <div className="m-cart-h">
            <button className="m-round" onClick={() => setSheet(false)} aria-label={t('customer:menu.back')}><BackIcon /></button>
            <h2>{t('customer:menu.cart')}</h2>
          </div>
          <div className="m-cart-b">
            {lines.length === 0 && <EmptyState text={t('customer:menu.cartEmpty')} />}
            <ul className="m-rows">{lines.map(({ item, qty }) => <CartRow key={item.id} item={item} qty={qty} cart={cart} />)}</ul>
          </div>
          <div className="m-cart-f">
            {lines.length > 0 && <>
              <input className="m-note" value={cart.note} onChange={e => cart.setNote(e.target.value)} placeholder={t('customer:menu.note')} aria-label={t('customer:menu.note')} maxLength={300} />
              <h3>{t('customer:menu.summary')}</h3>
              <div className="ln"><span>{t('customer:menu.subtotal')}</span><span>{money(total)}</span></div>
              {cartAction.fee && <div className="ln"><span>{cartAction.fee.label}</span><span>{cartAction.fee.value ? money(cartAction.fee.value) : t('customer:menu.free')}</span></div>}
              <div className="ln tot"><span>{t('customer:menu.total')}</span><span>{money(total + fee)}</span></div>
            </>}
            {cartAction.error && <p className="err-text">{cartAction.error}</p>}
            {cartAction.disabledReason && <p className="hint">{cartAction.disabledReason}</p>}
            <button className="m-pill ink wide" disabled={count === 0 || cartAction.busy || !!cartAction.disabledReason} onClick={cartAction.onClick}>
              {cartAction.busy ? t('customer:menu.working') : cartAction.label}
            </button>
          </div>
        </div>
      )}
    </>
  )
}
