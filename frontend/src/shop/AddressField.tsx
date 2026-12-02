import { useState } from 'react'
import { LoaderCircle, LocateFixed, MapPin } from 'lucide-react'
import { currentLang, t } from '../i18n'

export interface Coords { lat: number; lon: number; accuracy?: number }

/** Map link for the courier, appended to the delivery address when the location was detected. */
export const mapLink = (c: Coords) => `https://yandex.uz/maps/?pt=${c.lon.toFixed(6)},${c.lat.toFixed(6)}&z=17&l=map`

interface NominatimAddress { road?: string; pedestrian?: string; house_number?: string; neighbourhood?: string; suburb?: string; city_district?: string; district?: string; city?: string; town?: string; village?: string; county?: string }

/** Coordinates → "Amir Temur ko'chasi 12, Yunusobod, Toshkent" via OpenStreetMap Nominatim. */
async function reverseGeocode({ lat, lon }: Coords): Promise<string> {
  const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=18&addressdetails=1&lat=${lat}&lon=${lon}&accept-language=${currentLang()}`
  const r = await fetch(url, { headers: { Accept: 'application/json' } })
  if (!r.ok) throw new Error(String(r.status))
  const d = await r.json() as { display_name?: string; address?: NominatimAddress }
  const a = d.address ?? {}
  const street = [a.road ?? a.pedestrian, a.house_number].filter(Boolean).join(' ')
  const area = a.suburb ?? a.city_district ?? a.district ?? a.neighbourhood
  const city = a.city ?? a.town ?? a.village ?? a.county
  const parts = [street, area, city].filter((x, i, all) => x && all.indexOf(x) === i)
  return parts.length >= 2 ? parts.join(', ') : d.display_name ?? `${lat.toFixed(5)}, ${lon.toFixed(5)}`
}

/** Themed "why we need your location" card shown before the browser's own (unstyleable) permission prompt. Resolves true on Allow. */
function locationPrimer(): Promise<boolean> {
  return new Promise(resolve => {
    const wrap = document.createElement('div')
    wrap.className = 'shop s-scrim s-confirm-wrap'
    const card = document.createElement('div')
    card.className = 's-confirm loc'
    card.setAttribute('role', 'alertdialog'); card.setAttribute('aria-modal', 'true')
    const ic = document.createElement('span'); ic.className = 'ic'
    ic.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M20 10c0 4.993-5.539 10.193-7.399 11.799a1 1 0 0 1-1.202 0C9.539 20.193 4 14.993 4 10a8 8 0 0 1 16 0"/><circle cx="12" cy="10" r="3"/></svg>'
    const h = document.createElement('h3'); h.textContent = t('shop:address.primerTitle')
    const p = document.createElement('p'); p.textContent = t('shop:address.primerText')
    const acts = document.createElement('div'); acts.className = 'acts'
    const no = document.createElement('button'); no.type = 'button'; no.className = 's-btn light'; no.textContent = t('shop:address.primerLater')
    const yes = document.createElement('button'); yes.type = 'button'; yes.className = 's-btn'; yes.textContent = t('shop:address.primerAllow')
    acts.append(no, yes); card.append(ic, h, p, acts); wrap.append(card); document.body.append(wrap)
    const done = (v: boolean) => { window.removeEventListener('keydown', key); wrap.remove(); resolve(v) }
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') done(false) }
    window.addEventListener('keydown', key)
    wrap.addEventListener('click', e => { if (e.target === wrap) done(false) })
    no.onclick = () => done(false); yes.onclick = () => done(true); yes.focus()
  })
}

/** Current position (rejects with 'denied' | 'unavailable' | 'unsupported'). */
export async function locate(): Promise<Coords> {
  if (!('geolocation' in navigator) || !window.isSecureContext) throw new Error('unsupported')
  let state: PermissionState | 'unknown' = 'unknown'
  try { state = (await navigator.permissions.query({ name: 'geolocation' })).state } catch { /* Permissions API missing: just show the primer */ }
  if (state === 'prompt' || state === 'unknown') { if (!await locationPrimer()) throw new Error('denied') }
  // GPS first (fresh fix); on desktops without GPS that times out, so fall back to a coarse Wi-Fi / network fix
  const attempt = (o: PositionOptions) => new Promise<Coords>((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(
      p => resolve({ lat: p.coords.latitude, lon: p.coords.longitude, accuracy: p.coords.accuracy }),
      e => reject(new Error(e.code === e.PERMISSION_DENIED ? 'denied' : 'unavailable')),
      o,
    )
  })
  try { return await attempt({ enableHighAccuracy: true, timeout: 7000, maximumAge: 0 }) }
  catch (e) {
    if ((e as Error).message === 'denied') throw e
    return attempt({ enableHighAccuracy: false, timeout: 12000, maximumAge: 300000 })
  }
}

export function AddressField({ value, onChange, coords, onCoords }: { value: string; onChange: (v: string) => void; coords: Coords | null; onCoords: (c: Coords | null) => void }) {
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const detect = async () => {
    setBusy(true); setErr('')
    try {
      const c = await locate()
      onCoords(c)
      try { onChange(await reverseGeocode(c)) }
      catch { onChange(`${c.lat.toFixed(5)}, ${c.lon.toFixed(5)}`); setErr(t('shop:address.lookupFailed')) }
    } catch (e) {
      const code = (e as Error).message
      setErr(code === 'denied' ? t('shop:address.denied') : code === 'unsupported' ? t('shop:address.unsupported') : t('shop:address.unavailable'))
    } finally { setBusy(false) }
  }
  const d = 0.0025
  return (
    <div className="s-field">
      <span>{t('customer:checkout.address')}</span>
      <button type="button" className="s-locate" onClick={() => void detect()} disabled={busy}>
        {busy ? <LoaderCircle className="spin" /> : <LocateFixed />}
        <span><b>{busy ? t('shop:address.locating') : coords ? t('shop:address.again') : t('shop:address.use')}</b><small>{t('shop:address.hint')}</small></span>
      </button>
      {coords && (
        <div className="s-minimap">
          <iframe title={t('shop:address.map')} loading="lazy"
            src={`https://www.openstreetmap.org/export/embed.html?bbox=${coords.lon - d},${coords.lat - d},${coords.lon + d},${coords.lat + d}&layer=mapnik&marker=${coords.lat},${coords.lon}`} />
          <span className="tag"><MapPin />{t('shop:address.pinned')}</span>
        </div>
      )}
      <textarea className="s-input" rows={2} value={value} onChange={e => onChange(e.target.value)} autoComplete="street-address" required
        placeholder={t('shop:address.placeholder')} aria-label={t('customer:checkout.address')} />
      {err && <small className="s-field-err">{err}</small>}
    </div>
  )
}
