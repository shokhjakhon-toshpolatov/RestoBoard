import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Public, ApiError } from '../../api'
import { useMenu, cartTotals } from '../../components/menu/MenuBrowser'
import { useCart } from '../../components/menu/useCart'
import { saveToken } from '../../lib/orderTokens'
import { money } from '../../lib/format'
import { timeSlots, slotToIso } from '../../lib/hours'
import { useAuth } from '../../auth'
import { ArrowLeft } from 'lucide-react'
import { Button, Field, Input, Select, Textarea } from '../../components/ui'
import CustomerTop from '../../components/menu/CustomerTop'
import { useSettings } from './OnlinePage'
import { useMode } from './mode'

export default function Checkout() {
  const nav = useNavigate()
  const cart = useCart('online')
  const menu = useMenu()
  const s = useSettings()
  const { user } = useAuth()
  const [mode, setMode] = useMode()
  const [name, setName] = useState(user?.name ?? '')
  const [phone, setPhone] = useState(() => { try { return localStorage.getItem('online-phone') ?? '' } catch { return '' } })
  const [address, setAddress] = useState('')
  const [slot, setSlot] = useState('asap')
  const [pay, setPay] = useState<'later' | 'now'>('later')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const { total, lines, count } = cartTotals(cart, menu.data?.items)
  const cfg = s.data
  const fee = mode === 'delivery' ? Number(cfg?.delivery_fee ?? 0) : 0
  const min = mode === 'delivery' ? Number(cfg?.min_delivery_order ?? 0) : 0
  const slots = timeSlots(cfg?.opening_hours, mode === 'delivery' ? 45 : 20)
  const paused = cfg && !cfg.online_ordering_enabled
  const problem = paused ? 'Online ordering is paused right now.'
    : count === 0 ? 'Your order is empty.'
    : min && total < min ? `Delivery needs an order of at least ${money(min)}.`
    : !name.trim() ? 'Enter your name.'
    : phone.replace(/\D/g, '').length < 9 ? 'Enter a phone number we can call.'
    : mode === 'delivery' && !address.trim() ? 'Enter a delivery address.' : ''

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (problem) { setError(problem); return }
    setBusy(true); setError('')
    try {
      const r = await Public.placeOrder({
        channel: mode, customer_name: name.trim(), customer_phone: phone.trim(),
        delivery_address: mode === 'delivery' ? address.trim() : undefined,
        pickup_at: slot === 'asap' ? null : slotToIso(slot),
        note: cart.note,
        items: Object.entries(cart.lines).map(([id, qty]) => ({ menu_id: Number(id), qty })),
      })
      saveToken(r.order_id, r.guest_token)
      try { localStorage.setItem('online-phone', phone.trim()) } catch { /* ignore */ }
      cart.clear()
      nav(pay === 'now' ? `/online/pay/${r.order_id}` : `/online/track/${r.order_id}`)
    } catch (err) { setError(err instanceof ApiError || err instanceof Error ? err.message : 'Could not place the order') }
    finally { setBusy(false) }
  }

  return (
    <div className="customer"><div className="c-wrap" style={{ paddingBottom: 40 }}>
      <CustomerTop name={cfg?.name} right={<Link to="/online" className="btn btn-sm"><ArrowLeft />Menu</Link>} />
      <h1 className="c-title">Checkout</h1>
      <form className="stack" style={{ gap: 14, padding: '14px 16px 0' }} onSubmit={submit}>
        <div className="seg" role="group" aria-label="Order type">
          <button type="button" className={mode === 'pickup' ? 'on' : ''} onClick={() => setMode('pickup')}>Pickup</button>
          <button type="button" className={mode === 'delivery' ? 'on' : ''} onClick={() => setMode('delivery')}>Delivery</button>
        </div>
        <div className="card c-card stack" style={{ margin: 0 }}>
          <Field label="Name"><Input value={name} onChange={e => setName(e.target.value)} autoComplete="name" required /></Field>
          <Field label="Phone"><Input value={phone} onChange={e => setPhone(e.target.value)} type="tel" inputMode="tel" autoComplete="tel" placeholder="+998 90 123 45 67" required /></Field>
          {mode === 'delivery' && <Field label="Delivery address"><Textarea rows={2} value={address} onChange={e => setAddress(e.target.value)} autoComplete="street-address" required /></Field>}
          <Field label={mode === 'delivery' ? 'Deliver at' : 'Pick up at'}>
            <Select value={slot} onChange={e => setSlot(e.target.value)}>
              <option value="asap">As soon as possible</option>
              {slots.map(t => <option key={t} value={t}>Today, {t}</option>)}
            </Select>
          </Field>
        </div>
        <div className="card c-card stack" style={{ margin: 0 }}>
          <b style={{ fontSize: 16 }}>Your order</b>
          <div className="receipt">
            {lines.map(({ item, qty }) => <div key={item.id}><span>{qty} × {item.name}</span><span>{money(qty * Number(item.price))}</span></div>)}
            {mode === 'delivery' && <div><span>Delivery</span><span>{money(fee)}</span></div>}
            <div className="tot"><span>Total</span><span>{money(total + fee)}</span></div>
          </div>
          <div className="seg" role="group" aria-label="Payment">
            <button type="button" className={pay === 'later' ? 'on' : ''} onClick={() => setPay('later')}>{mode === 'delivery' ? 'Pay on delivery' : 'Pay at pickup'}</button>
            <button type="button" className={pay === 'now' ? 'on' : ''} onClick={() => setPay('now')}>Pay now (demo)</button>
          </div>
        </div>
        {(error || problem) && <p className="err-text">{error || problem}</p>}
        <Button variant="primary" size="lg" block type="submit" disabled={busy || !!problem}>{busy ? 'Placing order' : `Place ${mode} order · ${money(total + fee)}`}</Button>
      </form>
    </div></div>
  )
}
