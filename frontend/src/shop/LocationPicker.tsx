import { useEffect, useRef, useState } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { ArrowLeft, History, LoaderCircle, LocateFixed, MapPin } from 'lucide-react'
import { currentLang, t } from '../i18n'
import { useTheme } from '../theme/theme'
import { locate } from './AddressField'
import { themedTiles } from './mapTiles'

/** A delivery address the way couriers need it: a map point plus building details. Saved on this device. */
export interface DeliveryAddress {
  lat: number; lon: number
  line: string                    // street + house, from the map (editable)
  apt?: string; entrance?: string; floor?: string; intercom?: string
  note?: string                   // comment for the courier
}
const KEY = 'delivery-address'
const TASHKENT: [number, number] = [41.3111, 69.2797]

/** The last address this guest used (on this device). Only ever *suggested*; never applied silently. */
export function loadAddress(): DeliveryAddress | null {
  try { const v = localStorage.getItem(KEY); return v ? JSON.parse(v) as DeliveryAddress : null } catch { return null }
}
/** The address chosen for the order being built right now: kept for this tab only and dropped after a few hours or when switching to pickup,
 *  so every new delivery order asks "where are you today?" again. */
const CUR = 'delivery-current', CUR_TTL = 3 * 3600_000
export function loadCurrent(): DeliveryAddress | null {
  try { const v = JSON.parse(sessionStorage.getItem(CUR) ?? 'null') as { a: DeliveryAddress; at: number } | null; return v && Date.now() - v.at < CUR_TTL ? v.a : null } catch { return null }
}
export function clearCurrent() { try { sessionStorage.removeItem(CUR) } catch { /* ignore */ } }
export function saveAddress(a: DeliveryAddress) {
  try { localStorage.setItem(KEY, JSON.stringify(a)) } catch { /* ignore */ }
  try { sessionStorage.setItem(CUR, JSON.stringify({ a, at: Date.now() })) } catch { /* ignore */ }
}

/** One line for the header / cards: "Amir Temur 108, kv. 12". */
export function shortAddress(a: DeliveryAddress) {
  return [a.line, a.apt && t('shop:addr.aptShort', { v: a.apt })].filter(Boolean).join(', ')
}
/** Full text sent with the order (the courier reads this), within the 300-character limit, plus the map link. */
export function addressForOrder(a: DeliveryAddress) {
  const parts = [a.line,
    a.apt && t('shop:addr.aptShort', { v: a.apt }), a.entrance && t('shop:addr.entranceShort', { v: a.entrance }),
    a.floor && t('shop:addr.floorShort', { v: a.floor }), a.intercom && t('shop:addr.intercomShort', { v: a.intercom })]
  const head = parts.filter(Boolean).join(', ')
  const note = a.note?.trim() ? `\n${a.note.trim()}` : ''
  const link = `\nhttps://yandex.uz/maps/?pt=${a.lon.toFixed(6)},${a.lat.toFixed(6)}&z=17&l=map`
  return (head + note).slice(0, 300 - link.length) + link
}

interface Rev { road?: string; pedestrian?: string; house_number?: string; neighbourhood?: string; suburb?: string; city_district?: string; city?: string; town?: string }
/** Map point → "Amir Temur ko'chasi 108, Yunusobod" (OpenStreetMap Nominatim). */
async function lookup(lat: number, lon: number, signal: AbortSignal): Promise<string> {
  const r = await fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=18&addressdetails=1&lat=${lat}&lon=${lon}&accept-language=${currentLang()}`, { signal, headers: { Accept: 'application/json' } })
  if (!r.ok) throw new Error(String(r.status))
  const d = await r.json() as { display_name?: string; address?: Rev }
  const a = d.address ?? {}
  const street = [a.road ?? a.pedestrian, a.house_number].filter(Boolean).join(' ')
  const area = a.suburb ?? a.city_district ?? a.neighbourhood
  const parts = [street, area].filter(Boolean)
  return parts.length ? parts.join(', ') : (d.display_name ?? '').split(',').slice(0, 2).join(',')
}

/**
 * Step 1 – where to deliver: full-screen map with a fixed centre pin. Opens on the guest's detected position,
 * the address under the pin updates as they drag. Step 2 – flat, entrance, floor, intercom, courier note.
 */
export function LocationPicker({ initial, previous, onDone, onClose }: { initial?: DeliveryAddress | null; previous?: DeliveryAddress | null; onDone: (a: DeliveryAddress) => void; onClose: () => void }) {
  const el = useRef<HTMLDivElement>(null)
  const map = useRef<L.Map | null>(null)
  const { resolved } = useTheme()
  const [step, setStep] = useState<'map' | 'details'>('map')
  const [center, setCenter] = useState<[number, number]>(initial ? [initial.lat, initial.lon] : TASHKENT)
  const [line, setLine] = useState(initial?.line ?? '')
  const [looking, setLooking] = useState(false)
  const [moving, setMoving] = useState(false)
  const [locating, setLocating] = useState(false)
  const [locErr, setLocErr] = useState('')
  const [d, setD] = useState({ apt: initial?.apt ?? '', entrance: initial?.entrance ?? '', floor: initial?.floor ?? '', intercom: initial?.intercom ?? '', note: initial?.note ?? '' })
  const ctrl = useRef<AbortController | null>(null)
  const tiles = useRef<L.TileLayer | null>(null)

  // follow light / dark theme
  useEffect(() => {
    const m = map.current; if (!m) return
    tiles.current?.remove(); tiles.current = themedTiles(resolved).addTo(m)
  }, [resolved])

  // the map box changes height between the two steps: tell Leaflet, or the pin drifts off the real centre
  useEffect(() => {
    const m = map.current; if (!m) return
    const h = setTimeout(() => m.invalidateSize(), 280)
    return () => clearTimeout(h)
  }, [step])

  const detect = async (fly = true) => {
    setLocating(true); setLocErr('')
    try {
      const c = await locate()
      // a coarse network fix (accuracy in km) should not zoom to street level
      const zoom = !c.accuracy || c.accuracy < 150 ? 17 : c.accuracy < 1500 ? 16 : 14
      if (fly) map.current?.flyTo([c.lat, c.lon], zoom, { duration: .6 })
      if (c.accuracy && c.accuracy > 1500) setLocErr(t('shop:addr.rough'))
    } catch (e) {
      const c = (e as Error).message
      setLocErr(c === 'denied' ? t('shop:addr.denied') : c === 'unsupported' ? t('shop:addr.unsupported') : t('shop:addr.unavailable'))
    } finally { setLocating(false) }
  }

  useEffect(() => {
    if (!el.current || map.current) return
    const m = L.map(el.current, { zoomControl: false, center, zoom: initial ? 17 : 13 })
    m.attributionControl.setPrefix(false)
    m.on('movestart', () => setMoving(true))
    m.on('moveend', () => { setMoving(false); const c = m.getCenter(); setCenter([c.lat, c.lng]) })
    map.current = m
    tiles.current = themedTiles(resolved).addTo(m)
    if (!initial) void detect()        // auto-detect on first open
    return () => { m.remove(); map.current = null }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  // address under the pin (debounced; the latest request wins)
  useEffect(() => {
    if (initial && center[0] === initial.lat && center[1] === initial.lon && line) return
    const h = setTimeout(() => {
      ctrl.current?.abort(); const c = new AbortController(); ctrl.current = c
      setLooking(true)
      lookup(center[0], center[1], c.signal).then(setLine).catch(() => { if (!c.signal.aborted) setLine(`${center[0].toFixed(5)}, ${center[1].toFixed(5)}`) }).finally(() => { if (!c.signal.aborted) setLooking(false) })
    }, 450)
    return () => clearTimeout(h)
  }, [center]) // eslint-disable-line react-hooks/exhaustive-deps

  const done = () => onDone({ lat: center[0], lon: center[1], line: line.trim(), ...Object.fromEntries(Object.entries(d).map(([k, v]) => [k, v.trim()])) })
  const f = (k: keyof typeof d) => ({ value: d[k], onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setD({ ...d, [k]: e.target.value }) })

  return (
    <div className="shop s-loc" role="dialog" aria-modal="true" aria-label={t('shop:addr.title')}>
      <div className={`s-loc-map ${step === 'details' ? 'small' : ''}`}>
        <div ref={el} className="lm" />
        <div className={`s-loc-pin ${moving ? 'up' : ''}`} aria-hidden="true"><MapPin /><i /></div>
        <button type="button" className="s-round s-loc-back" onClick={step === 'details' ? () => setStep('map') : onClose} aria-label={t('shop:addr.back')}><ArrowLeft /></button>
        {step === 'map' && <button type="button" className="s-round s-loc-me" onClick={() => void detect()} disabled={locating} aria-label={t('shop:addr.locateMe')}>{locating ? <LoaderCircle className="spin" /> : <LocateFixed />}</button>}
      </div>

      <div className={`s-loc-sheet ${step}`}>
        {step === 'map' ? <>
          <div className="s-loc-bd">
            <h2>{t('shop:addr.where')}</h2>
            {previous && previous.line && !(initial && initial.lat === previous.lat && initial.lon === previous.lon) && (
              <button type="button" className="s-prev" onClick={() => onDone(previous)}>
                <span className="ic"><History /></span>
                <span className="tx"><small>{t('shop:addr.previous')}</small><b>{shortAddress(previous)}</b></span>
                <span className="go">{t('shop:addr.usePrevious')}</span>
              </button>
            )}
            <div className="s-loc-line">
              <MapPin />
              <span>{moving || looking ? <span className="s-loc-dim">{t('shop:addr.finding')}</span> : line || <span className="s-loc-dim">{t('shop:addr.dragHint')}</span>}</span>
            </div>
            {locErr && <p className="s-err" style={{ textAlign: 'left' }}>{locErr}</p>}
          </div>
          <div className="s-loc-ft"><button type="button" className="s-btn block" disabled={moving || looking || !line} onClick={() => setStep('details')}>{t('shop:addr.confirm')}</button></div>
        </> : <>
          <div className="s-loc-bd">
            <h2>{t('shop:addr.details')}</h2>
            <label className="s-field"><span>{t('shop:addr.street')}</span><input className="s-input" value={line} onChange={e => setLine(e.target.value)} autoComplete="street-address" /></label>
            <div className="s-loc-grid">
              <label className="s-field"><span>{t('shop:addr.apt')}</span><input className="s-input" inputMode="numeric" {...f('apt')} /></label>
              <label className="s-field"><span>{t('shop:addr.entrance')}</span><input className="s-input" inputMode="numeric" {...f('entrance')} /></label>
              <label className="s-field"><span>{t('shop:addr.floor')}</span><input className="s-input" inputMode="numeric" {...f('floor')} /></label>
              <label className="s-field"><span>{t('shop:addr.intercom')}</span><input className="s-input" {...f('intercom')} /></label>
            </div>
            <label className="s-field"><span>{t('shop:addr.note')}</span><input className="s-input" maxLength={120} placeholder={t('shop:addr.notePh')} {...f('note')} /></label>
          </div>
          <div className="s-loc-ft"><button type="button" className="s-btn block" disabled={!line.trim()} onClick={done}>{t('shop:addr.save')}</button></div>
        </>}
      </div>
    </div>
  )
}
