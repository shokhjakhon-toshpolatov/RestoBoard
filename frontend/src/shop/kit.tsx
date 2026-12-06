import { useCallback, useEffect, useState } from 'react'
import type { ButtonHTMLAttributes, ReactNode } from 'react'
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { createPortal } from 'react-dom'
import { useQueries, useQuery } from '@tanstack/react-query'
import { ArrowLeft, Check, Copy, MessageSquareText, Minus, Phone, Plus, Trash2 } from 'lucide-react'
import { Public } from '../api'
import type { Category, MenuItem, Order } from '../api'
import { getToken } from '../lib/orderTokens'
import { t } from '../i18n'
import { FoodIcon } from './icons'
import type { Food } from './icons'

export const useSettings = () => useQuery({ queryKey: ['settings'], queryFn: Public.settings, retry: false })
export const isOut = (i: MenuItem) => !i.active || i.available_portions <= 0

/* ---------- category / dish -> drawn food icon (see icons.tsx) ---------- */
const FOOD_RULES: [RegExp, Food][] = [
  [/breakfast|завтрак|nonushta/i, 'egg'],
  [/pizz|пицц/i, 'pizza'], [/burger|бургер/i, 'burger'], [/sushi|roll|суши|ролл/i, 'sushi'], [/pasta|spaghetti|паст|спагет/i, 'pasta'],
  [/salad|салат|salat/i, 'salad'], [/soup|суп|sho.?rva|shurva|борщ|lag.?mon|лагман/i, 'soup'], [/plov|плов|\bosh\b/i, 'plov'],
  [/chicken|wing|куриц|крыл|tovuq/i, 'chicken'], [/fish|рыб|baliq|salmon|лосос/i, 'fish'], [/steak|meat|мяс|go.?sht|kebab|kabob|шашлык|кебаб|grill|гриль/i, 'meat'],
  [/fries|\bfast|фаст|картоф|kartosh/i, 'fries'], [/lavash|лаваш|wrap|shawarma|шаурм|sandwich|сэндвич|сендвич/i, 'wrap'], [/samsa|самса|somsa/i, 'samsa'],
  [/egg|яйц|tuxum|omelet|омлет/i, 'egg'], [/bread|хлеб|\bnon\b|bakery|выпеч/i, 'bread'],
  [/dessert|десерт|shirin|cake|торт|tort|sweet|слад/i, 'cake'], [/ice.?cream|морожен|muzqaymoq/i, 'icecream'],
  [/coffee|кофе|qahva|latte|латте|cappuc|капуч|espresso|эспресс|americano|американо/i, 'coffee'], [/tea|чай|choy/i, 'tea'],
  [/juice|сок|sharbat|lemonade|лимонад|smoothie|смузи|fresh|фреш/i, 'juice'], [/drink|напит|ichimlik|cola|кола|water|вода|\bsuv\b|soda/i, 'drink'],
  [/beer|пиво|wine|вино/i, 'beer'],
]
export function foodFor(...names: (string | null | undefined)[]): Food {
  for (const n of names) { if (!n) continue; for (const [re, f] of FOOD_RULES) if (re.test(n)) return f }
  return 'plate'
}

/** Round, cut-out style food photo; falls back to a drawn food icon. */
export function Pic({ item, cats, sm }: { item: { image_url?: string | null; name: string; category_id?: number | null }; cats?: Category[]; sm?: boolean }) {
  const [broken, setBroken] = useState(false)
  if (item.image_url && !broken) return <img className="s-pic" src={item.image_url} alt="" loading="lazy" onError={() => setBroken(true)} />
  return <div className={`s-pic ph ${sm ? 'sm' : ''}`} aria-hidden="true"><FoodIcon kind={foodFor(item.name, cats?.find(c => c.id === item.category_id)?.name)} /></div>
}

/* ---------- small buttons ---------- */
export function Round({ className = '', children, ...p }: ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button type="button" className={`s-round ${className}`} {...p}>{children}</button>
}
export function Stepper({ qty, max, onChange, name, min = 0 }: { qty: number; max: number; onChange: (n: number) => void; name: string; min?: number }) {
  return (
    <div className="s-stepper" onClick={e => e.stopPropagation()}>
      <button type="button" className="s-sq" disabled={qty <= min} onClick={() => onChange(qty - 1)} aria-label={t('shop:a11y.less', { name })}><Minus /></button>
      <span aria-live="polite">{qty}</span>
      <button type="button" className="s-sq" disabled={qty >= max} onClick={() => onChange(qty + 1)} aria-label={t('shop:a11y.more', { name })}><Plus /></button>
    </div>
  )
}
/** Themed replacement for window.confirm: `const [ask, dialog] = useConfirm()`; render `{dialog}` and call `ask({...}, onYes)`. */
export type ConfirmOpts = { title: string; text?: string; yes: string; no: string; icon?: ReactNode; tone?: 'danger' | 'ok'; codeLabel?: string }
export function useConfirm(): [(o: ConfirmOpts, onYes: (code: string) => void) => void, ReactNode] {
  const [st, setSt] = useState<{ o: ConfirmOpts; onYes: (code: string) => void } | null>(null)
  const [code, setCode] = useState('')
  const close = () => { setSt(null); setCode('') }
  const needCode = !!st?.o.codeLabel
  const ok = !needCode || /^\d{4}$/.test(code)
  useEffect(() => {
    if (!st) return
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') setSt(null) }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [st])
  const node = st && createPortal(
    <div className="shop s-scrim s-confirm-wrap" onClick={close}>
      <div className="s-confirm" role="alertdialog" aria-modal="true" aria-label={st.o.title} onClick={e => e.stopPropagation()}>
        <span className={`ic ${st.o.tone === 'ok' ? 'ok' : ''}`}>{st.o.icon ?? <Trash2 />}</span>
        <h3>{st.o.title}</h3>
        {st.o.text && <p>{st.o.text}</p>}
        {needCode && <label className="s-code">{st.o.codeLabel}
          <input inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{4}" maxLength={4} value={code} autoFocus
            onChange={e => setCode(e.target.value.replace(/\D/g, '').slice(0, 4))} placeholder="••••" /></label>}
        <div className="acts">
          <button type="button" className="s-btn light" onClick={close} autoFocus={!needCode}>{st.o.no}</button>
          <button type="button" className={`s-btn ${st.o.tone === 'ok' ? 'ok' : 'danger'}`} disabled={!ok} onClick={() => { const f = st.onYes, c = code; close(); f(c) }}>{st.o.yes}</button>
        </div>
      </div>
    </div>, document.body)
  return [(o, onYes) => setSt({ o, onYes }), node]
}
/** In-app contact card for the restaurant's phone. Desktop browsers answer tel: / sms: links with an ugly "Pick an app" popup, so the number is
 *  shown and copyable here, and the real Call / Text link is offered only on touch devices (phones), where it opens the dialer directly. */
type ContactKind = 'call' | 'courier' | 'guest' | 'sms'
const contactTitle = (k: ContactKind) => t(k === 'courier' ? 'shop:track.callCourier' : k === 'guest' ? 'shop:track.callGuest' : k === 'call' ? 'shop:track.call' : 'shop:track.message')
export function useContact(): [(kind: ContactKind, phone: string) => void, ReactNode] {
  const [st, setSt] = useState<{ kind: ContactKind; phone: string } | null>(null)
  const [copied, setCopied] = useState(false)
  const close = () => { setSt(null); setCopied(false) }
  useEffect(() => {
    if (!st) return
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') close() }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [st])
  const touch = typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches
  const copy = async () => {
    if (!st) return
    try { await navigator.clipboard.writeText(st.phone) } catch { /* clipboard blocked: the number is still on screen */ }
    setCopied(true); setTimeout(() => setCopied(false), 1800)
  }
  const node = st && createPortal(
    <div className="shop s-scrim s-confirm-wrap" onClick={close}>
      <div className="s-confirm contact" role="dialog" aria-modal="true" aria-label={contactTitle(st.kind)} onClick={e => e.stopPropagation()}>
        <span className="ic">{st.kind === 'sms' ? <MessageSquareText /> : <Phone />}</span>
        <h3>{contactTitle(st.kind)}</h3>
        <div className="num">
          <span>{st.phone}</span>
          <button type="button" className={`cp ${copied ? 'on' : ''}`} onClick={() => void copy()} aria-label={copied ? t('shop:contact.copied') : t('shop:contact.copy')} title={copied ? t('shop:contact.copied') : t('shop:contact.copy')}>{copied ? <Check /> : <Copy />}</button>
        </div>
        {!touch && <p>{t('shop:contact.desktop')}</p>}
        <div className="acts">
          <button type="button" className="s-btn light" onClick={close}>{t('shop:contact.close')}</button>
          <a className="s-btn go" href={`${st.kind === 'sms' ? 'sms' : 'tel'}:${st.phone.replace(/[^\d+]/g, '')}`}>{st.kind === 'sms' ? <MessageSquareText /> : <Phone />}{t(st.kind === 'sms' ? 'shop:contact.textNow' : 'shop:contact.callNow')}</a>
        </div>
      </div>
    </div>, document.body)
  return [(kind, phone) => setSt({ kind, phone }), node]
}
export function Head({ title, onBack, right, left }: { title: string; onBack?: () => void; right?: ReactNode; left?: boolean }) {
  return (
    <header className={`s-head ${left ? 'left' : ''}`}>
      {!left && (onBack ? <Round onClick={onBack} aria-label={t('shop:a11y.back')}><ArrowLeft /></Round> : <span className="sp" />)}
      <h1>{title}</h1>
      {right ?? <span className="sp" />}
    </header>
  )
}
export function Empty({ art, title, text, action }: { art: ReactNode; title: string; text?: string; action?: ReactNode }) {
  return <div className="s-empty"><span className="em" aria-hidden="true">{art}</span><b>{title}</b>{text && <span>{text}</span>}{action}</div>
}

/* ---------- favourites (this device) ---------- */
const FAV_KEY = 'shop-favourites'
const readFavs = (): number[] => { try { const v = JSON.parse(localStorage.getItem(FAV_KEY) ?? '[]'); return Array.isArray(v) ? v.filter(Number.isFinite) : [] } catch { return [] } }
export function useFavourites() {
  const [ids, setIds] = useState<number[]>(readFavs)
  useEffect(() => {
    const sync = () => setIds(readFavs())
    window.addEventListener('shop-favs', sync); window.addEventListener('storage', sync)
    return () => { window.removeEventListener('shop-favs', sync); window.removeEventListener('storage', sync) }
  }, [])
  const toggle = useCallback((id: number) => {
    const cur = readFavs()
    const next = cur.includes(id) ? cur.filter(x => x !== id) : [id, ...cur]
    try { localStorage.setItem(FAV_KEY, JSON.stringify(next)) } catch { /* ignore */ }
    window.dispatchEvent(new Event('shop-favs'))
  }, [])
  return { ids, has: (id: number) => ids.includes(id), toggle }
}

/* ---------- orders placed on this device ---------- */
export function deviceOrderIds(): number[] {
  const out: number[] = []
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i)
      const m = k?.match(/^order-token:(\d+)$/)
      if (m) out.push(Number(m[1]))
    }
  } catch { /* ignore */ }
  return out.sort((a, b) => b - a).slice(0, 20)
}
export function forgetOrder(id: number) { try { localStorage.removeItem(`order-token:${id}`) } catch { /* ignore */ } }

const LIVE = ['pending', 'accepted', 'preparing', 'ready', 'out_for_delivery']
export function useDeviceOrders(channel?: 'dine_in' | 'online', poll = true) {
  const [ids, setIds] = useState(deviceOrderIds)
  useEffect(() => { const h = () => setIds(deviceOrderIds()); window.addEventListener('storage', h); return () => window.removeEventListener('storage', h) }, [])
  const qs = useQueries({
    queries: ids.map(id => ({
      queryKey: ['order', id], queryFn: () => Public.order(id, getToken(id)), retry: false,
      refetchInterval: (q: { state: { data?: Order } }) => (poll && (!q.state.data || LIVE.includes(q.state.data.status)) ? 8000 : false),
    })),
  })
  const orders = qs.map(q => q.data).filter((o): o is Order => !!o)
    .filter(o => !channel || (channel === 'dine_in' ? (o.channel ?? 'dine_in') === 'dine_in' : o.channel === 'pickup' || o.channel === 'delivery'))
  return { orders, loading: qs.some(q => q.isLoading), refresh: () => setIds(deviceOrderIds()) }
}

/* ---------- notification "seen" marker ---------- */
const SEEN = 'shop-notes-seen'
export const noteStamp = (o: Order) => `${o.id}:${o.status}`
export function readSeen(): string[] { try { return JSON.parse(localStorage.getItem(SEEN) ?? '[]') } catch { return [] } }
export function markSeen(stamps: string[]) { try { localStorage.setItem(SEEN, JSON.stringify(stamps.slice(0, 100))) } catch { /* ignore */ } }

/* ---------- in-page navigation kept in the URL, so Back works ---------- */
export type View = 'home' | 'favourites' | 'cart' | 'orders' | 'profile' | 'alerts'
const VIEWS: View[] = ['home', 'favourites', 'cart', 'orders', 'profile', 'alerts']
export function useShopNav() {
  const [sp, setSp] = useSearchParams()
  const nav = useNavigate(); const loc = useLocation()
  const raw = sp.get('view') as View | null
  const view: View = raw && VIEWS.includes(raw) ? raw : 'home'
  const dish = Number(sp.get('dish')) || null
  // screens opened from inside the shop are tagged, so Back only pops history when it returns to where we came from
  const set = (patch: Record<string, string | null>, replace = false) => {
    const next = new URLSearchParams(sp)
    for (const [k, v] of Object.entries(patch)) { if (v == null) next.delete(k); else next.set(k, v) }
    setSp(next, { replace, state: replace ? loc.state : { inShop: true } })
  }
  /** Go back inside the shop if we came from it, otherwise fall back to the menu. */
  const back = (fallback: Record<string, string | null>) => { if ((loc.state as { inShop?: boolean } | null)?.inShop) nav(-1); else set(fallback, true) }
  return {
    view, dish,
    go: (v: View) => { window.scrollTo({ top: 0 }); set({ view: v === 'home' ? null : v, dish: null }) },
    openDish: (id: number) => set({ dish: String(id) }),
    closeDish: () => back({ dish: null }),
    back: () => back({ view: null, dish: null }),
  }
}

/** Minutes left until an ISO time (never below 1). */
export const minsUntil = (iso: string | null | undefined, now = Date.now()) => iso ? Math.max(1, Math.round((new Date(iso).getTime() - now) / 60000)) : null
export function useNow(ms = 15000) {
  const [n, setN] = useState(Date.now())
  useEffect(() => { const i = setInterval(() => setN(Date.now()), ms); return () => clearInterval(i) }, [ms])
  return n
}
