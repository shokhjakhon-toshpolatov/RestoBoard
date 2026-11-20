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
import { Button, Field, Input, SegmentedControl, TimeSlotPicker, Textarea } from '../../components/ui'
import CustomerTop from '../../components/menu/CustomerTop'
import { useSettings } from './OnlinePage'
import { useMode } from './mode'
import { t, usePageTitle } from '../../i18n'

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

  usePageTitle(t('customer:checkout.title'), s.data?.name)
  const { total, lines, count } = cartTotals(cart, menu.data?.items)
  const cfg = s.data
  const fee = mode === 'delivery' ? Number(cfg?.delivery_fee ?? 0) : 0
  const min = mode === 'delivery' ? Number(cfg?.min_delivery_order ?? 0) : 0
  const slots = timeSlots(cfg?.opening_hours, mode === 'delivery' ? 45 : 20)
  const paused = cfg && !cfg.online_ordering_enabled
  const problem = paused ? t('customer:checkout.paused')
    : count === 0 ? t('customer:checkout.empty')
    : min && total < min ? t('customer:checkout.min', { min: money(min) })
    : !name.trim() ? t('customer:checkout.enterName')
    : phone.replace(/\D/g, '').length < 9 ? t('customer:checkout.enterPhone')
    : mode === 'delivery' && !address.trim() ? t('customer:checkout.enterAddress') : ''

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
    } catch (err) { setError(err instanceof ApiError || err instanceof Error ? err.message : t('customer:checkout.couldNot')) }
    finally { setBusy(false) }
  }

  return (
    <div className="customer"><div className="c-wrap" style={{ paddingBottom: 40 }}>
      <CustomerTop name={cfg?.name} right={<Link to="/online" className="btn btn-sm"><ArrowLeft />{t('common:actions.menu')}</Link>} />
      <h1 className="c-title">{t('customer:checkout.title')}</h1>
      <form className="stack" style={{ gap: 14, padding: '14px 16px 0' }} onSubmit={submit}>
        <SegmentedControl block aria-label={t('customer:online.orderType')} value={mode} onChange={setMode} options={[{ value: 'pickup', label: t('common:channel.pickup') }, { value: 'delivery', label: t('common:channel.delivery') }]} />
        <div className="card c-card stack" style={{ margin: 0 }}>
          <Field label={t('customer:checkout.name')}><Input value={name} onChange={e => setName(e.target.value)} autoComplete="name" required /></Field>
          <Field label={t('customer:checkout.phone')}><Input value={phone} onChange={e => setPhone(e.target.value)} type="tel" inputMode="tel" autoComplete="tel" placeholder="+998 90 123 45 67" required /></Field>
          {mode === 'delivery' && <Field label={t('customer:checkout.address')}><Textarea rows={2} value={address} onChange={e => setAddress(e.target.value)} autoComplete="street-address" required /></Field>}
          <Field label={mode === 'delivery' ? t('customer:checkout.deliverAt') : t('customer:checkout.pickupAt')}>
            <TimeSlotPicker value={slot} onChange={setSlot} slots={slots} labelPrefix={t('customer:checkout.today')} leading={[{ value: 'asap', label: t('customer:checkout.asap') }]} />
          </Field>
        </div>
        <div className="card c-card stack" style={{ margin: 0 }}>
          <b style={{ fontSize: 16 }}>{t('customer:checkout.yourOrder')}</b>
          <div className="receipt">
            {lines.map(({ item, qty }) => <div key={item.id}><span>{qty} × {item.name}</span><span>{money(qty * Number(item.price))}</span></div>)}
            {mode === 'delivery' && <div><span>{t('customer:checkout.delivery')}</span><span>{money(fee)}</span></div>}
            <div className="tot"><span>{t('customer:checkout.total')}</span><span>{money(total + fee)}</span></div>
          </div>
          <SegmentedControl block aria-label={t('customer:checkout.payment')} value={pay} onChange={setPay} options={[{ value: 'later', label: mode === 'delivery' ? t('customer:checkout.payDelivery') : t('customer:checkout.payPickup') }, { value: 'now', label: t('customer:checkout.payNow') }]} />
        </div>
        {(error || problem) && <p className="err-text">{error || problem}</p>}
        <Button variant="primary" size="lg" block type="submit" disabled={busy || !!problem}>{busy ? t('customer:checkout.placing') : t(mode === 'delivery' ? 'customer:checkout.placeDelivery' : 'customer:checkout.placePickup', { total: money(total + fee) })}</Button>
      </form>
    </div></div>
  )
}
