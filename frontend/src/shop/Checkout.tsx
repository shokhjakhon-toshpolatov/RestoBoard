import { useState } from 'react'
import { useLocation, useNavigate, useParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Banknote, Bike, CreditCard, MapPin, Store } from 'lucide-react'
import { Public, ApiError } from '../api'
import { useMenu, cartTotals } from '../components/menu/MenuBrowser'
import { useCart } from '../components/menu/useCart'
import { useMode } from '../pages/online/mode'
import { useAuth } from '../auth'
import { saveToken, getToken } from '../lib/orderTokens'
import { money } from '../lib/format'
import { timeSlots, slotToIso } from '../lib/hours'
import { t, usePageTitle } from '../i18n'
import { Head, Pic, useSettings } from './kit'
import { LocationPicker, clearCurrent, loadAddress, loadCurrent, saveAddress, shortAddress, addressForOrder } from './LocationPicker'
import type { DeliveryAddress } from './LocationPicker'
import { usePromo } from './promo'
import './shop.css'

const CC = '+998'
/** Local part of an Uzbek number, grouped "90 123 45 67". Pasted "+998 …" numbers lose the country code. */
export function formatLocalPhone(raw: string): string {
  let d = raw.replace(/\D/g, '')
  if (d.startsWith('998') && d.length > 9) d = d.slice(3)
  d = d.slice(0, 9)
  return [d.slice(0, 2), d.slice(2, 5), d.slice(5, 7), d.slice(7, 9)].filter(Boolean).join(' ')
}

export function Checkout() {
  const nav = useNavigate()
  const loc = useLocation()
  /** Back returns to the cart: pop history if we came from it, otherwise replace (never push, or Back would loop). */
  const back = () => (loc.state as { fromCart?: boolean } | null)?.fromCart ? nav(-1) : nav('/online?view=cart', { replace: true })
  const cart = useCart('online')
  const menu = useMenu()
  const s = useSettings()
  const { user } = useAuth()
  const [mode, setMode] = useMode()
  const [name, setName] = useState(user?.name ?? '')
  const [phone, setPhone] = useState(() => { try { return formatLocalPhone(localStorage.getItem('online-phone') ?? '') } catch { return '' } })
  const [addr, setAddr] = useState<DeliveryAddress | null>(loadCurrent)
  const [picking, setPicking] = useState(() => mode === 'delivery' && !loadCurrent())
  const [slot, setSlot] = useState('asap')
  const [pay, setPay] = useState<'later' | 'now'>('later')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  usePageTitle(t('shop:checkout.title'), s.data?.name)

  const { total, lines, count } = cartTotals(cart, menu.data?.items)
  const promo = usePromo(cart, mode)
  const cfg = s.data
  const fee = mode === 'delivery' ? Number(cfg?.delivery_fee ?? 0) : 0
  const min = mode === 'delivery' ? Number(cfg?.min_delivery_order ?? 0) : 0
  const slots = timeSlots(cfg?.opening_hours, mode === 'delivery' ? 45 : 20)
  const problem = cfg && !cfg.online_ordering_enabled ? t('customer:checkout.paused')
    : count === 0 ? t('customer:checkout.empty')
    : min && total < min ? t('customer:checkout.min', { min: money(min) })
    : !name.trim() ? t('customer:checkout.enterName')
    : phone.replace(/\D/g, '').length !== 9 ? t('customer:checkout.enterPhone')
    : mode === 'delivery' && !addr ? t('shop:addr.needed') : ''

  const submit = async (e?: React.FormEvent) => {
    e?.preventDefault()
    if (problem) { setError(problem); return }
    setBusy(true); setError('')
    try {
      const r = await Public.placeOrder({
        channel: mode, customer_name: name.trim(), customer_phone: `${CC} ${phone}`,
        delivery_address: mode === 'delivery' && addr ? addressForOrder(addr) : undefined,
        pickup_at: slot === 'asap' ? null : slotToIso(slot), note: cart.note, promo_code: promo.send,
        items: Object.entries(cart.lines).map(([id, qty]) => ({ menu_id: Number(id), qty })),
      })
      saveToken(r.order_id, r.guest_token)
      try { localStorage.setItem('online-phone', `${CC} ${phone}`) } catch { /* ignore */ }
      cart.clear()
      nav(pay === 'now' ? `/online/pay/${r.order_id}` : `/online/track/${r.order_id}`, { replace: true })
    } catch (err) { setError(err instanceof ApiError || err instanceof Error ? err.message : t('customer:checkout.couldNot')) }
    finally { setBusy(false) }
  }

  return (
    <div className="shop"><div className="s-screen" style={{ paddingBottom: 210 }}>
      {picking && <LocationPicker initial={addr} previous={loadAddress()} onClose={() => { setPicking(false); if (!addr) { setMode('pickup'); clearCurrent() } }} onDone={a => { saveAddress(a); setAddr(a); setPicking(false) }} />}
      <Head title={t('shop:checkout.title')} onBack={back} />
      <form className="s-form" onSubmit={e => void submit(e)} id="checkout">
        <div className="s-mode" role="radiogroup" aria-label={t('shop:cart.orderType')} style={{ margin: 0 }}>
          <button type="button" role="radio" aria-checked={mode === 'pickup'} className={mode === 'pickup' ? 'on' : ''} onClick={() => { setMode('pickup'); clearCurrent(); setAddr(null) }}><Store />{t('common:channel.pickup')}</button>
          <button type="button" role="radio" aria-checked={mode === 'delivery'} className={mode === 'delivery' ? 'on' : ''} onClick={() => { setMode('delivery'); if (!addr) setPicking(true) }}><Bike />{t('common:channel.delivery')}</button>
        </div>
        {mode === 'delivery' && (
          <div className="s-field">
            <span>{t('shop:addr.title')}</span>
            <button type="button" className={`s-addr ${addr ? '' : 'empty'}`} onClick={() => setPicking(true)}>
              <span className="ic"><MapPin /></span>
              <span className="tx"><b>{addr ? shortAddress(addr) : t('shop:addr.add')}</b>{addr && <small>{[addr.entrance && t('shop:addr.entranceShort', { v: addr.entrance }), addr.floor && t('shop:addr.floorShort', { v: addr.floor }), addr.note].filter(Boolean).join(' · ') || t('shop:addr.title')}</small>}</span>
              {addr && <span className="ch">{t('shop:addr.change')}</span>}
            </button>
          </div>
        )}
        <label className="s-field"><span>{t('customer:checkout.name')}</span><input className="s-input" value={name} onChange={e => setName(e.target.value)} autoComplete="name" required /></label>
        <label className="s-field"><span>{t('customer:checkout.phone')}</span>
          <span className="s-input s-phone"><b aria-hidden="true">{CC}</b>
            <input value={phone} onChange={e => setPhone(formatLocalPhone(e.target.value))} type="tel" inputMode="numeric" autoComplete="tel-national" spellCheck={false} maxLength={12} placeholder="90 123 45 67" aria-label={t('customer:checkout.phone')} required />
          </span>
        </label>
        <div className="s-field">
          <span>{mode === 'delivery' ? t('customer:checkout.deliverAt') : t('customer:checkout.pickupAt')}</span>
          <div className="s-chips" role="radiogroup" aria-label={mode === 'delivery' ? t('customer:checkout.deliverAt') : t('customer:checkout.pickupAt')}>
            {['asap', ...slots].map(v => <button key={v} type="button" role="radio" aria-checked={slot === v} className={slot === v ? 'on' : ''} onClick={() => setSlot(v)}>{v === 'asap' ? t('customer:checkout.asap') : v}</button>)}
          </div>
        </div>

        <div className="s-field">
          <span>{t('customer:checkout.yourOrder')}</span>
          <div className="s-od" style={{ margin: 0 }}>
            <div className="s-od-items">
              {lines.map(({ item, qty }) => (
                <div key={item.id} className="s-od-item">
                  <span className="im"><Pic item={item} cats={menu.data?.categories} sm /></span>
                  <span className="t"><b>{item.name}</b><small>{t('shop:order.qtyEach', { qty, price: money(item.price) })}</small></span>
                  <span>{money(qty * Number(item.price))}</span>
                </div>
              ))}
            </div>
            <div className="s-od-tot">
              <div><span>{t('shop:cart.subtotal')}</span><span>{money(total)}</span></div>
              {promo.valid && <div className="disc"><span>{t('shop:promo.line', { code: promo.code })}</span><span>−{money(promo.discount)}</span></div>}
              {mode === 'delivery' && <div><span>{t('shop:cart.delivery')}</span><span>{fee ? money(fee) : t('shop:cart.free')}</span></div>}
              <div className="tot"><span>{t('shop:cart.total')}</span><span>{money(total - promo.discount + fee)}</span></div>
            </div>
            {promo.error && <p className="s-od-note" style={{ color: 'var(--s-danger)' }}>{t('shop:promo.notApplied', { code: promo.code, reason: promo.error })}</p>}
          </div>
        </div>

        <div className="s-field">
          <span>{t('customer:checkout.payment')}</span>
          <div className="s-mode" role="radiogroup" aria-label={t('customer:checkout.payment')} style={{ margin: 0 }}>
            <button type="button" role="radio" aria-checked={pay === 'later'} className={pay === 'later' ? 'on' : ''} onClick={() => setPay('later')}><Banknote />{mode === 'delivery' ? t('shop:checkout.onDelivery') : t('shop:checkout.atPickup')}</button>
            {s.data?.demo_payments !== false && <button type="button" role="radio" aria-checked={pay === 'now'} className={pay === 'now' ? 'on' : ''} onClick={() => setPay('now')}><CreditCard />{t('shop:checkout.card')}</button>}
          </div>
        </div>
      </form>
      <div className="s-cta">
        {(error || problem) && <p className={error ? 's-err' : 's-hint'}>{error || problem}</p>}
        <button type="submit" form="checkout" className="s-btn block" disabled={busy || !!problem}>
          {busy ? t('customer:checkout.placing') : <>{t('shop:checkout.place')}<span className="sep" />{money(total - promo.discount + fee)}</>}
        </button>
      </div>
    </div></div>
  )
}

export function Pay() {
  const id = Number(useParams().id); const token = getToken(id); const nav = useNavigate()
  const o = useQuery({ queryKey: ['order', id], queryFn: () => Public.order(id, token), enabled: !!token })
  usePageTitle(t('customer:pay.pageTitle'))
  const [card, setCard] = useState('4242 4242 4242 4242'); const [exp, setExp] = useState('12/30'); const [cvc, setCvc] = useState('123')
  const [busy, setBusy] = useState(false); const [err, setErr] = useState('')
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setErr('')
    try { await Public.payMock(id, token); nav(`/online/track/${id}`, { replace: true }) }
    catch (x) { setErr((x as Error).message) } finally { setBusy(false) }
  }
  return (
    <div className="shop"><div className="s-screen" style={{ paddingBottom: 170 }}>
      <Head title={t('customer:pay.pageTitle')} onBack={() => nav(`/online/track/${id}`)} />
      <div className="s-cardart" aria-hidden="true">
        <div className="r"><span className="chip" /><span>{t('shop:order.id', { id })}</span></div>
        <div className="n">{card || '•••• •••• •••• ••••'}</div>
        <div className="r"><span>{exp}</span><span>{o.data ? money(o.data.total) : ''}</span></div>
      </div>
      <p className="s-demo" style={{ marginTop: 14 }}>{t('customer:pay.demo')}</p>
      <form className="s-form" onSubmit={e => void submit(e)} id="pay" style={{ paddingTop: 14 }}>
        <label className="s-field"><span>{t('customer:pay.card')}</span><input className="s-input" value={card} onChange={e => setCard(e.target.value)} inputMode="numeric" /></label>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
          <label className="s-field"><span>{t('customer:pay.expiry')}</span><input className="s-input" value={exp} onChange={e => setExp(e.target.value)} /></label>
          <label className="s-field"><span>{t('customer:pay.cvc')}</span><input className="s-input" value={cvc} onChange={e => setCvc(e.target.value)} inputMode="numeric" /></label>
        </div>
      </form>
      <div className="s-cta">
        {err && <p className="s-err">{err}</p>}
        <button type="submit" form="pay" className="s-btn block" disabled={busy || !token}>{busy ? t('customer:pay.processing') : t('customer:pay.pay', { amount: o.data ? money(o.data.total) : '' })}</button>
        <button type="button" className="s-btn block light" onClick={() => nav(`/online/track/${id}`, { replace: true })}>{t('customer:pay.later')}</button>
      </div>
    </div></div>
  )
}
