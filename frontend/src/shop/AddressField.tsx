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

/** Current position (rejects with 'denied' | 'unavailable' | 'unsupported'). */
export function locate(): Promise<Coords> {
  return new Promise((resolve, reject) => {
    if (!('geolocation' in navigator) || !window.isSecureContext) { reject(new Error('unsupported')); return }
    navigator.geolocation.getCurrentPosition(
      p => resolve({ lat: p.coords.latitude, lon: p.coords.longitude, accuracy: p.coords.accuracy }),
      e => reject(new Error(e.code === e.PERMISSION_DENIED ? 'denied' : 'unavailable')),
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 },
    )
  })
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
