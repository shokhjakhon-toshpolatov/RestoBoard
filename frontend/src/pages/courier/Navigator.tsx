import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import {
  ArrowUp, ArrowUpLeft, ArrowUpRight, Banknote, Bike, Car, CornerUpLeft, CornerUpRight, Flag, Footprints, LoaderCircle, LocateFixed,
  MapPin, Maximize2, MessageSquareText, Navigation, PackageCheck, Phone, Play, RefreshCw, RotateCcw, Square, Store, Volume2, VolumeX, X,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import type { CourierCard, LatLon } from '../../api'
import { localeTag, t } from '../../i18n'
import { money, time } from '../../lib/format'
import { useTheme } from '../../theme/theme'
import { themedTiles } from '../../shop/mapTiles'
import { bearing, dist, fetchRoute, geocode, locate, pointAt, roundDist, streetOnly, yandexMaps, yandexNavi, yandexSearch } from './geo'
import type { Mode, Route, Step } from './geo'

interface Props {
  card: CourierCard; cafe: LatLon; busy: boolean
  onClose: () => void; onCall: () => void; onChat: () => void; onPickup: () => void; onDeliver: () => void
}
interface Fix { p: LatLon; heading: number | null }

const GPS_WAIT_MS = 3000, FAR_M = 60_000, OFF_ROUTE_M = 45, REROUTE_MS = 8000, ARRIVED_M = 35, DEMO_STEP_M = 14, DEMO_TICK_MS = 200
const load = <T,>(k: string, d: T): T => { try { const v = localStorage.getItem(k); return v === null ? d : JSON.parse(v) as T } catch { return d } }
const save = (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)) } catch { /* ignore */ } }

function stepKey(s: Step): string {
  if (s.type === 'arrive') return 'arrive'
  if (s.type === 'depart') return 'depart'
  if (s.type.startsWith('roundabout') || s.type.startsWith('rotary')) return 'roundabout'
  return ({ left: 'left', right: 'right', 'slight left': 'slightLeft', 'slight right': 'slightRight', 'sharp left': 'sharpLeft',
    'sharp right': 'sharpRight', uturn: 'uturn' } as Record<string, string>)[s.modifier ?? ''] ?? 'straight'
}
const ICON: Record<string, LucideIcon> = { left: CornerUpLeft, sharpLeft: CornerUpLeft, right: CornerUpRight, sharpRight: CornerUpRight,
  slightLeft: ArrowUpLeft, slightRight: ArrowUpRight, uturn: RotateCcw, roundabout: RefreshCw, arrive: Flag, depart: ArrowUp, straight: ArrowUp }
const action = (s: Step) => t(`courier:nav.m.${stepKey(s)}`, { n: s.exit ?? 1 })
function distText(m: number) { const d = roundDist(m); return d.km ? t('courier:nav.km', { v: d.v.toLocaleString(localeTag()) }) : t('courier:nav.meters', { v: d.v }) }
function durText(s: number) { const m = Math.max(1, Math.round(s / 60)); return m < 60 ? t('courier:nav.min', { n: m }) : t('courier:nav.hm', { h: Math.floor(m / 60), m: m % 60 }) }

const svg = (body: string, size = 22) => `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`
const ME_ICON = L.divIcon({ className: 'cn-me', iconSize: [46, 46], iconAnchor: [23, 23],
  html: `<span class="halo"></span><span class="arrow">${svg('<path d="M12 2 19 21 12 17 5 21Z" fill="currentColor"/>', 24)}</span>` })
const CAFE_ICON = L.divIcon({ className: 'cn-pin cafe', iconSize: [40, 40], iconAnchor: [20, 20],
  html: svg('<path d="m2 7 4.41-4.41A2 2 0 0 1 7.83 2h8.34a2 2 0 0 1 1.42.59L22 7"/><path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8"/><path d="M15 22v-4a2 2 0 0 0-2-2h-2a2 2 0 0 0-2 2v4"/><path d="M2 7h20"/><path d="M22 7v3a2 2 0 0 1-2 2a2.7 2.7 0 0 1-1.59-.63.7.7 0 0 0-.82 0A2.7 2.7 0 0 1 16 12a2.7 2.7 0 0 1-1.59-.63.7.7 0 0 0-.82 0A2.7 2.7 0 0 1 12 12a2.7 2.7 0 0 1-1.59-.63.7.7 0 0 0-.82 0A2.7 2.7 0 0 1 8 12a2.7 2.7 0 0 1-1.59-.63.7.7 0 0 0-.82 0A2.7 2.7 0 0 1 4 12a2 2 0 0 1-2-2V7"/>', 20) })
const DEST_ICON = L.divIcon({ className: 'cn-pin dest', iconSize: [40, 40], iconAnchor: [20, 20],
  html: svg('<path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z"/><line x1="4" x2="4" y1="22" y2="15"/>', 20) })

/**
 * Turn-by-turn navigation for one delivery, in the spirit of Yandex Navigator: the route from the courier's live position
 * (through the restaurant while the order still has to be picked up) to the guest, the next manoeuvre with its distance,
 * time and distance left, arrival time, spoken prompts, automatic re-routing, and a follow-me camera.
 * Without GPS the route starts at the restaurant; "Demo ride" drives it so the screen can be shown on a laptop.
 */
/** Phones: open the Yandex Navigator app, falling back to Yandex Maps on the web when it is not installed. Desktop: the web map. */
function openYandex(to: LatLon, from?: LatLon) {
  const web = yandexMaps(to, from)
  if (!/Android|iPhone|iPad/i.test(navigator.userAgent)) { window.open(web, '_blank', 'noopener'); return }
  const fallback = setTimeout(() => { window.location.href = web }, 1500)
  document.addEventListener('visibilitychange', () => clearTimeout(fallback), { once: true })     // the app opened
  window.location.href = yandexNavi(to)
}

export default function Navigator({ card, cafe, busy, onClose, onCall, onChat, onPickup, onDeliver }: Props) {
  const { resolved } = useTheme()
  const el = useRef<HTMLDivElement>(null)
  const map = useRef<L.Map | null>(null)
  const layers = useRef<{ done: L.Polyline; casing: L.Polyline; todo: L.Polyline; me: L.Marker; cafe: L.Marker; dest: L.Marker } | null>(null)
  const tiles = useRef<L.TileLayer | null>(null)

  const [mode, setModeState] = useState<Mode>(() => load('courier-mode', 'car'))
  const [voice, setVoiceState] = useState<boolean>(() => load('courier-voice', true))
  const [dest, setDest] = useState<LatLon | null | 'missing'>(card.dest ?? null)
  // where the point came from: the customer's own pin, our guess from the typed address, or the courier's correction
  const [destSrc, setDestSrc] = useState<'pin' | 'guess' | 'courier'>('pin')
  const [placing, setPlacing] = useState(false)               // "tap the map where the customer is"
  const placingRef = useRef(false); placingRef.current = placing
  const [fix, setFix] = useState<Fix | null>(null)
  const [gpsOff, setGpsOff] = useState(false)
  const [waited, setWaited] = useState(false)             // no GPS fix after a few seconds: don't keep the courier waiting
  const [route, setRoute] = useState<Route | null>(null)
  const [routeErr, setRouteErr] = useState(false)
  const [follow, setFollow] = useState(true)
  const [demo, setDemo] = useState<number | null>(null)          // metres travelled in the demo ride, null = off
  const lastRoute = useRef(0)
  const spoken = useRef(new Set<string>())
  const picking = card.status === 'ready'

  const setMode = (m: Mode) => { setModeState(m); save('courier-mode', m) }
  const setVoice = (v: boolean) => { setVoiceState(v); save('courier-voice', v); if (!v) speechSynthesis?.cancel() }

  // where the customer is: their map pin; else a point the courier set earlier (this device); else the typed address looked up (a guess)
  const destKey = `courier-dest:${card.id}`
  useEffect(() => {
    if (card.dest) { setDest(card.dest); setDestSrc('pin'); return }
    const own = load<LatLon | null>(destKey, null)
    if (own) { setDest(own); setDestSrc('courier'); return }
    setDest(null)
    const ctrl = new AbortController()
    geocode(streetOnly(card.address ?? ''), ctrl.signal).then(p => { setDest(p ?? 'missing'); setDestSrc('guess') })
      .catch(() => { if (!ctrl.signal.aborted) setDest('missing') })
    return () => ctrl.abort()
  }, [card.id, card.dest, card.address]) // eslint-disable-line react-hooks/exhaustive-deps
  const setPoint = useCallback((p: LatLon) => { setDest(p); setDestSrc('courier'); save(destKey, p); setPlacing(false) }, [destKey])
  const setPointRef = useRef(setPoint); setPointRef.current = setPoint

  // live position
  useEffect(() => {
    if (!('geolocation' in navigator)) { setGpsOff(true); return }
    let prev: LatLon | null = null
    const id = navigator.geolocation.watchPosition(pos => {
      const p = { lat: pos.coords.latitude, lon: pos.coords.longitude }
      const h = pos.coords.heading != null && !Number.isNaN(pos.coords.heading) ? pos.coords.heading : prev && dist(prev, p) > 4 ? bearing(prev, p) : null
      prev = p; setGpsOff(false); setFix(f => ({ p, heading: h ?? f?.heading ?? null }))
    }, () => setGpsOff(true), { enableHighAccuracy: true, maximumAge: 2000, timeout: 20000 })
    return () => navigator.geolocation.clearWatch(id)
  }, [])

  const target = dest && dest !== 'missing' ? dest : null
  useEffect(() => { const h = setTimeout(() => setWaited(true), GPS_WAIT_MS); return () => clearTimeout(h) }, [])
  // a fix far outside the city (a laptop, a VPN) is useless for this delivery: route from the restaurant instead
  const far = !!fix && dist(fix.p, cafe) > FAR_M
  const gps = demo == null && !!fix && !far
  const noGps = gpsOff || far || (waited && !fix)
  const origin: LatLon | null = gps ? fix!.p : noGps || demo != null ? cafe : null
  const originKind = origin == null ? null : gps ? 'gps' : 'cafe'

  // build the route once the start is known, and again after pick-up or a change of travel mode (`build` changes then)
  const build = useCallback(async (from: LatLon) => {
    if (!target) return
    lastRoute.current = Date.now()
    const via = picking && dist(from, cafe) > 80 ? [cafe] : []
    try { setRoute(await fetchRoute([from, ...via, target], mode)); setRouteErr(false); spoken.current.clear() }
    catch { setRouteErr(true) }
  }, [target, picking, cafe.lat, cafe.lon, mode]) // eslint-disable-line react-hooks/exhaustive-deps
  // first route as soon as a start is known; again when GPS arrives after starting from the restaurant
  useEffect(() => { if (origin && demo == null) void build(origin) }, [originKind, build]) // eslint-disable-line react-hooks/exhaustive-deps

  // demo ride: drive along the current route
  useEffect(() => {
    if (demo == null || !route) return
    const h = setInterval(() => setDemo(d => d == null ? d : Math.min(route.distance, d + DEMO_STEP_M)), DEMO_TICK_MS)
    return () => clearInterval(h)
  }, [demo != null, route]) // eslint-disable-line react-hooks/exhaustive-deps

  // progress along the route
  const here = useMemo(() => {
    if (!route) return null
    if (demo != null) { const a = pointAt(route, demo); return { p: a.p, heading: a.heading, along: demo, off: 0 } }
    if (!gps) return { p: route.coords.length ? { lat: route.coords[0][0], lon: route.coords[0][1] } : cafe, heading: null, along: 0, off: 0 }
    const l = locate(route, fix!.p)
    return { p: fix!.p, heading: fix!.heading, ...l }
  }, [route, fix, demo, gps, cafe])

  // off the route for real (GPS, not the demo): ask for a new one, at most every few seconds
  useEffect(() => {
    if (!here || !gps || here.off < OFF_ROUTE_M || Date.now() - lastRoute.current < REROUTE_MS) return
    void build(fix!.p)
  }, [here, gps, fix, build])

  const along = here?.along ?? 0
  const left = route ? Math.max(0, route.distance - along) : 0
  const secsLeft = route && route.distance > 0 ? route.duration * left / route.distance : 0
  const nextIdx = route ? route.steps.findIndex(s => s.at > along + 3) : -1
  const next = route && nextIdx >= 0 ? route.steps[nextIdx] : null
  const then = route && nextIdx >= 0 ? route.steps[nextIdx + 1] : null
  const toNext = next ? next.at - along : 0
  const stopAhead = route?.stops.find(s => s > along + ARRIVED_M)
  const toCafe = picking && stopAhead != null ? stopAhead - along : null
  const atCafe = picking && !!route && toCafe == null && (here ? dist(here.p, cafe) < 120 || !route.stops.length : false)
  const arrived = !!route && left < ARRIVED_M

  // spoken prompts: once when the turn comes up, once right before it
  useEffect(() => {
    if (!voice || !next || typeof speechSynthesis === 'undefined') return
    const say = (text: string) => { const u = new SpeechSynthesisUtterance(text); u.lang = localeTag(); speechSynthesis.cancel(); speechSynthesis.speak(u) }
    const k = `${nextIdx}:${next.at.toFixed(0)}`
    if (toNext <= 60 && !spoken.current.has(k + 'n')) { spoken.current.add(k + 'n'); spoken.current.add(k + 'f'); say(action(next)) }
    else if (toNext <= 400 && toNext > 120 && !spoken.current.has(k + 'f')) { spoken.current.add(k + 'f'); say(t('courier:nav.voiceIn', { dist: distText(toNext), action: action(next) })) }
  }, [voice, next, nextIdx, toNext])
  useEffect(() => () => { if (typeof speechSynthesis !== 'undefined') speechSynthesis.cancel() }, [])

  // ---- map
  useEffect(() => {
    if (!el.current) return
    const m = L.map(el.current, { zoomControl: false, center: [cafe.lat, cafe.lon], zoom: 14 })
    m.attributionControl.setPrefix(false)
    const acc = getComputedStyle(el.current).getPropertyValue('--s-acc').trim() || '#4F5FE0'
    layers.current = {
      done: L.polyline([], { color: '#9AA0B4', weight: 7, opacity: .55, lineCap: 'round', lineJoin: 'round' }).addTo(m),
      casing: L.polyline([], { color: '#1B2266', weight: 11, opacity: .35, lineCap: 'round', lineJoin: 'round' }).addTo(m),
      todo: L.polyline([], { color: acc, weight: 7, lineCap: 'round', lineJoin: 'round' }).addTo(m),
      cafe: L.marker([cafe.lat, cafe.lon], { icon: CAFE_ICON, keyboard: false }).addTo(m),
      dest: L.marker([cafe.lat, cafe.lon], { icon: DEST_ICON, keyboard: false, opacity: 0, draggable: true, autoPan: true }).addTo(m),
      me: L.marker([cafe.lat, cafe.lon], { icon: ME_ICON, keyboard: false, zIndexOffset: 1000, opacity: 0 }).addTo(m),
    }
    m.on('dragstart', () => setFollow(false))
    m.on('click', e => { if (placingRef.current) setPointRef.current({ lat: e.latlng.lat, lon: e.latlng.lng }) })
    layers.current.dest.on('dragend', e => { const ll = (e.target as L.Marker).getLatLng(); setPointRef.current({ lat: ll.lat, lon: ll.lng }) })
    map.current = m
    const h = setTimeout(() => m.invalidateSize(), 250)
    return () => { clearTimeout(h); m.remove(); map.current = null; layers.current = null }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const m = map.current; if (!m) return
    tiles.current?.remove(); tiles.current = themedTiles(resolved).addTo(m); tiles.current.bringToBack()
  }, [resolved])

  useEffect(() => { if (target) layers.current?.dest.setLatLng([target.lat, target.lon]).setOpacity(1) }, [target])
  // the customer's own pin stays put; a guessed or courier-set point can be dragged to the right building
  useEffect(() => { const d = layers.current?.dest.dragging; if (d) { if (destSrc === 'pin') d.disable(); else d.enable() } }, [destSrc, target])
  useEffect(() => { if (placing) { setFollow(false); map.current?.getContainer().classList.add('placing') } else map.current?.getContainer().classList.remove('placing') }, [placing])

  // the route line, split into the travelled (grey) and the remaining part
  useEffect(() => {
    const ly = layers.current; if (!ly) return
    if (!route) { ly.done.setLatLngs([]); ly.casing.setLatLngs([]); ly.todo.setLatLngs([]); return }
    let i = 0; while (i < route.cum.length - 1 && route.cum[i + 1] <= along) i++
    const cut: [number, number] = here ? [here.p.lat, here.p.lon] : route.coords[i]
    ly.done.setLatLngs([...route.coords.slice(0, i + 1), cut])
    const rest = [cut, ...route.coords.slice(i + 1)]
    ly.casing.setLatLngs(rest); ly.todo.setLatLngs(rest)
  }, [route, along, here])

  useEffect(() => {
    const ly = layers.current, m = map.current; if (!ly || !m || !here) return
    ly.me.setLatLng([here.p.lat, here.p.lon]).setOpacity(1)
    const a = ly.me.getElement()?.querySelector<HTMLElement>('.arrow')
    if (a) a.style.transform = `rotate(${here.heading ?? 0}deg)`
    if (follow) m.setView([here.p.lat, here.p.lon], Math.max(m.getZoom(), 16), { animate: true, duration: .4 } as L.ZoomPanOptions)
  }, [here, follow])

  const overview = () => {
    const m = map.current; if (!m || !route) return
    setFollow(false); m.fitBounds(L.latLngBounds(route.coords), { paddingTopLeft: [24, 150], paddingBottomRight: [24, 300] })
  }
  const recenter = () => { setFollow(true); if (here) map.current?.setView([here.p.lat, here.p.lon], 17) }
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }; window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k) }, [onClose])

  const NextIcon = next ? ICON[stepKey(next)] : Navigation
  const goal = toCafe != null ? cafe : target
  const arrive = new Date(Date.now() + secsLeft * 1000).toISOString()

  return (
    <div className="shop cn" role="dialog" aria-modal="true" aria-label={t('courier:nav.title')}>
      <div className="cn-map" ref={el} />

      {/* manoeuvre banner */}
      <div className="cn-top">
        {placing ? (
          <div className="cn-turn wait"><MapPin /><div><b>{t('courier:nav.place')}</b><small>{card.address}</small>
            <button type="button" className="cn-link" onClick={() => setPlacing(false)}>{t('courier:nav.placeCancel')}</button></div></div>
        ) : dest === 'missing' ? (
          <div className="cn-turn warn"><Flag /><div><b>{t('courier:nav.noPin')}</b><small>{card.address}</small>
            <span className="cn-btns">
              <button type="button" onClick={() => setPlacing(true)}><MapPin />{t('courier:nav.setOnMap')}</button>
              <a href={yandexSearch(card.address ?? '')} target="_blank" rel="noreferrer"><Navigation />{t('courier:nav.findYandex')}</a>
            </span></div></div>
        ) : !route ? (
          <div className="cn-turn wait">{routeErr ? <RefreshCw /> : <LoaderCircle className="spin" />}<div><b>{routeErr ? t('courier:nav.routeErr') : t('courier:nav.routing')}</b>
            {routeErr && <button type="button" className="cn-link" onClick={() => origin && void build(origin)}>{t('shop:common.retry')}</button>}</div></div>
        ) : arrived ? (
          <div className="cn-turn done"><Flag /><div><b>{t('courier:nav.arrived')}</b><small>{card.address}</small></div></div>
        ) : next && (
          <div className="cn-turn">
            <NextIcon className="big" aria-hidden="true" />
            <div><b className="d">{distText(toNext)}</b><span>{action(next)}</span>{next.name && <small>{next.name}</small>}</div>
            {then && then.at - next.at < 250 && (() => { const I = ICON[stepKey(then)]; return <span className="then" title={action(then)}>{t('courier:nav.then')}<I /></span> })()}
          </div>
        )}
        {!placing && target && destSrc === 'guess' && (
          <p className="cn-gps guess"><MapPin /><span>{t('courier:nav.guess')}</span>
            <button type="button" className="cn-link" onClick={() => setPlacing(true)}>{t('courier:nav.setOnMap')}</button></p>)}
        {noGps && demo == null && route && <p className="cn-gps"><LocateFixed />{t(far ? 'courier:nav.gpsFar' : 'courier:nav.gpsOff')}</p>}
      </div>

      {/* map buttons */}
      <div className="cn-side">
        <button type="button" className="s-round" onClick={onClose} aria-label={t('courier:nav.close')} title={t('courier:nav.close')}><X /></button>
        <button type="button" className="s-round" onClick={() => setVoice(!voice)} aria-pressed={voice} aria-label={t('courier:nav.voice')} title={t('courier:nav.voice')}>{voice ? <Volume2 /> : <VolumeX />}</button>
        <button type="button" className="s-round" onClick={overview} disabled={!route} aria-label={t('courier:nav.overview')} title={t('courier:nav.overview')}><Maximize2 /></button>
        <button type="button" className={`s-round${demo != null ? ' on' : ''}`} disabled={!route} onClick={() => setDemo(d => d == null ? (here?.along ?? 0) : null)}
          aria-label={demo != null ? t('courier:nav.demoStop') : t('courier:nav.demo')} title={demo != null ? t('courier:nav.demoStop') : t('courier:nav.demo')}>{demo != null ? <Square /> : <Play />}</button>
      </div>
      {!follow && here && <button type="button" className="cn-recenter s-btn light" onClick={recenter}><LocateFixed />{t('courier:nav.recenter')}</button>}

      {/* bottom sheet */}
      <section className="cn-sheet">
        <div className="cn-eta">
          <div><b>{route ? durText(secsLeft) : '–'}</b><span>{route ? `${distText(left)} · ${t('courier:nav.arriveAt', { time: time(arrive) })}` : ' '}</span></div>
          <div className="modes" role="radiogroup" aria-label={t('courier:nav.mode')}>
            {([['car', Car], ['bike', Bike], ['foot', Footprints]] as [Mode, LucideIcon][]).map(([k, I]) => (
              <button key={k} type="button" role="radio" aria-checked={mode === k} className={mode === k ? 'on' : ''} onClick={() => setMode(k)} title={t(`courier:nav.modes.${k}`)} aria-label={t(`courier:nav.modes.${k}`)}><I /></button>
            ))}
          </div>
        </div>

        <div className={`cn-goal${picking ? ' cafe' : ''}`}>
          <span className="ic">{picking ? <Store /> : <Flag />}</span>
          <div>
            <small>{toCafe != null ? t('courier:nav.toCafe', { dist: distText(toCafe) }) : atCafe ? t('courier:nav.atCafe') : picking ? t('courier:card.waiting') : t('courier:nav.toCustomer')}</small>
            <b>{picking ? t('courier:nav.cafePickup', { code: `#${card.id}` }) : card.customer_name}</b>
            {!picking && <span>{card.address}</span>}
          </div>
        </div>
        {!card.paid && !picking && <p className="cash"><Banknote />{t('courier:card.collect', { amount: money(card.total) })}</p>}

        <div className="acts">
          <button type="button" className="s-btn light" onClick={onCall} disabled={!card.customer_phone}><Phone />{t('courier:card.call')}</button>
          <button type="button" className="s-btn light chat" onClick={onChat}><MessageSquareText />{t('courier:card.chat')}{!!card.unread && <i>{card.unread}</i>}</button>
          {goal && <button type="button" className="s-btn light" onClick={() => openYandex(goal, here?.p)}><Navigation />{t('courier:nav.yandex')}</button>}
        </div>
        {picking
          ? <button type="button" className="s-btn block big" disabled={busy} onClick={onPickup}><PackageCheck />{t('courier:card.pickup')}</button>
          : <button type="button" className={`s-btn block big done${arrived ? ' pulse' : ''}`} disabled={busy} onClick={onDeliver}><PackageCheck />{t('courier:card.deliver')}</button>}
      </section>
    </div>
  )
}
