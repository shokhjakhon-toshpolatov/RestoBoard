import { useEffect, useState } from 'react'
import { CreditCard, LoaderCircle, MapPinCheck, MapPinOff, X } from 'lucide-react'
import { Public, ApiError } from '../api'
import type { CafeSettings, PlaceOrderBody, PlaceOrderResult } from '../api'
import { money } from '../lib/format'
import { t } from '../i18n'
import { locate } from './AddressField'
import type { Coords } from './AddressField'

type Body = Omit<PlaceOrderBody, 'location' | 'payment' | 'table_token'>

/** Metres between two points (haversine); mirrors the server's check so guests see the result before paying. */
function distanceM(a: [number, number], b: [number, number]) {
  const r = 6371000, rad = Math.PI / 180
  const dp = (b[0] - a[0]) * rad, dl = (b[1] - a[1]) * rad
  const h = Math.sin(dp / 2) ** 2 + Math.cos(a[0] * rad) * Math.cos(b[0] * rad) * Math.sin(dl / 2) ** 2
  return 2 * r * Math.asin(Math.sqrt(h))
}

/**
 * Centred pop-up that guards table (QR) orders: checks the guest is at the restaurant (when its location is set),
 * takes payment up front (when prepay is on), then places the order. The server enforces the same rules.
 */
export function TableGate({ settings, tableToken, body, total, onPlaced, onClose }: {
  settings?: CafeSettings; tableToken: string; body: Body; total: number
  onPlaced: (r: PlaceOrderResult) => void; onClose: () => void
}) {
  const needLoc = settings?.latitude != null && settings?.longitude != null
  const prepay = settings?.dine_in_prepay !== false && settings?.demo_payments !== false   // no online payment yet: the waiter takes it
  const [loc, setLoc] = useState<Coords | null>(null)
  const [locErr, setLocErr] = useState('')
  const [locating, setLocating] = useState(needLoc)
  const [card, setCard] = useState('4242 4242 4242 4242'); const [exp, setExp] = useState('12/30'); const [cvc, setCvc] = useState('123')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')

  const check = async () => {
    setLocating(true); setLocErr('')
    try { setLoc(await locate()) }
    catch (e) {
      const c = (e as Error).message
      setLocErr(c === 'denied' ? t('shop:gate.denied') : c === 'unsupported' ? t('shop:gate.unsupported') : t('shop:gate.unavailable'))
    } finally { setLocating(false) }
  }
  useEffect(() => { if (needLoc) void check() }, []) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const h = (e: KeyboardEvent) => { if (e.key === 'Escape' && !busy) onClose() }
    window.addEventListener('keydown', h); return () => window.removeEventListener('keydown', h)
  }, [busy, onClose])

  const radius = settings?.dine_in_radius_m ?? 150
  const away = needLoc && loc ? Math.round(distanceM([settings!.latitude!, settings!.longitude!], [loc.lat, loc.lon])) : 0
  const tooFar = needLoc && !!loc && away - Math.min(loc.accuracy ?? 0, 150) > radius
  const vague = needLoc && !!loc && (loc.accuracy ?? 0) > 1000
  const locOk = !!loc && !tooFar && !vague
  const ready = !needLoc || locOk
  const place = async (e?: React.FormEvent) => {
    e?.preventDefault()
    if (!ready) return
    setBusy(true); setErr('')
    try {
      const r = await Public.placeOrder({
        ...body, table_token: tableToken,
        location: loc ? { lat: loc.lat, lon: loc.lon, accuracy: loc.accuracy } : undefined,
        payment: prepay ? 'online_mock' : undefined,
      })
      onPlaced(r)
    } catch (x) { setErr(x instanceof ApiError || x instanceof Error ? x.message : t('customer:order.couldNot')) }
    finally { setBusy(false) }
  }

  return (
    <>
      <div className="s-scrim" onClick={() => { if (!busy) onClose() }} />
      <form className="s-dlg" role="dialog" aria-modal="true" aria-label={t('shop:gate.title')} onSubmit={e => void place(e)}>
        <div className="s-dlg-h">
          <h2>{prepay ? t('shop:gate.title') : t('shop:gate.titleNoPay')}</h2>
          <button type="button" className="s-round ghost" onClick={onClose} disabled={busy} aria-label={t('common:actions.close')}><X /></button>
        </div>

        {needLoc && (
          <div className={`s-gate-loc ${locOk ? 'ok' : locErr || tooFar || vague ? 'bad' : ''}`} aria-live="polite">
            <span className="ic">{locating ? <LoaderCircle className="spin" /> : locOk ? <MapPinCheck /> : <MapPinOff />}</span>
            <span className="tx">
              <b>{locating ? t('shop:gate.locating') : locOk ? t('shop:gate.locOk') : tooFar ? t('shop:gate.tooFar', { m: away }) : t('shop:gate.locNeeded')}</b>
              <small>{locErr || (tooFar ? t('shop:gate.tooFarHint') : vague ? t('shop:gate.vague') : t('shop:gate.locHint'))}</small>
            </span>
            {!locating && !locOk && <button type="button" className="s-btn sm" onClick={() => void check()}>{t('shop:gate.retry')}</button>}
          </div>
        )}

        {prepay && <>
          <div className="s-cardart sm" aria-hidden="true">
            <div className="r"><span className="chip" /><CreditCard /></div>
            <div className="n">{card || '•••• •••• •••• ••••'}</div>
            <div className="r"><span>{exp}</span><span>{money(total)}</span></div>
          </div>
          <label className="s-field"><span>{t('customer:pay.card')}</span><input className="s-input" value={card} onChange={e => setCard(e.target.value)} inputMode="numeric" autoComplete="cc-number" /></label>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <label className="s-field"><span>{t('customer:pay.expiry')}</span><input className="s-input" value={exp} onChange={e => setExp(e.target.value)} autoComplete="cc-exp" /></label>
            <label className="s-field"><span>{t('customer:pay.cvc')}</span><input className="s-input" value={cvc} onChange={e => setCvc(e.target.value)} inputMode="numeric" autoComplete="cc-csc" /></label>
          </div>
          <p className="s-demo">{t('customer:pay.demo')}</p>
        </>}

        {err && <p className="s-err">{err}</p>}
        <button type="submit" className="s-btn block" disabled={busy || !ready}>
          {busy ? t('customer:checkout.placing') : prepay ? t('shop:gate.pay', { amount: money(total) }) : t('shop:cart.placeOrder')}
        </button>
      </form>
    </>
  )
}
