/** Routing and geometry for the courier navigator. Routes come from the public OSRM servers on routing.openstreetmap.de
 *  (OpenStreetMap data, no API key, turn-by-turn steps); addresses without a map pin are looked up with Nominatim. */
import type { LatLon } from '../../api'
import { currentLang } from '../../i18n'

export type Mode = 'car' | 'bike' | 'foot'
export interface Step {
  type: string; modifier?: string; exit?: number; name: string
  loc: LatLon
  at: number                // metres from the route start to this manoeuvre
}
export interface Route {
  coords: [number, number][]           // [lat, lon] along the whole route
  cum: number[]                        // metres from the start to coords[i]
  distance: number; duration: number   // metres, seconds
  steps: Step[]
  stops: number[]                      // metres from the start to each intermediate stop (the restaurant, when picking up)
}

const R = 6371e3
const rad = (d: number) => d * Math.PI / 180
export function dist(a: LatLon, b: LatLon): number {
  const dLat = rad(b.lat - a.lat), dLon = rad(b.lon - a.lon)
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2
  return 2 * R * Math.asin(Math.sqrt(h))
}
/** Compass bearing a → b in degrees (0 = north). */
export function bearing(a: LatLon, b: LatLon): number {
  const y = Math.sin(rad(b.lon - a.lon)) * Math.cos(rad(b.lat))
  const x = Math.cos(rad(a.lat)) * Math.sin(rad(b.lat)) - Math.sin(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.cos(rad(b.lon - a.lon))
  return (Math.atan2(y, x) * 180 / Math.PI + 360) % 360
}

interface OsrmStep { maneuver: { type: string; modifier?: string; exit?: number; location: [number, number] }; name: string; ref?: string; distance: number }
interface OsrmRoute { distance: number; duration: number; geometry: { coordinates: [number, number][] }; legs: { distance: number; steps: OsrmStep[] }[] }

/** fetch that gives up after `ms` (a slow public server must not leave the courier staring at a spinner). */
async function fetchT(url: string, ms: number, signal?: AbortSignal, init?: RequestInit): Promise<Response> {
  const c = new AbortController(); const h = setTimeout(() => c.abort(), ms)
  signal?.addEventListener('abort', () => c.abort(), { once: true })
  try { return await fetch(url, { ...init, signal: c.signal }) } finally { clearTimeout(h) }
}

export async function fetchRoute(points: LatLon[], mode: Mode, signal?: AbortSignal): Promise<Route> {
  const path = points.map(p => `${p.lon.toFixed(6)},${p.lat.toFixed(6)}`).join(';')
  const r = await fetchT(`https://routing.openstreetmap.de/routed-${mode}/route/v1/driving/${path}?overview=full&geometries=geojson&steps=true`, 15_000, signal)
  if (!r.ok) throw new Error(`route ${r.status}`) // i18n-ignore
  const d = await r.json() as { code: string; routes?: OsrmRoute[] }
  const o = d.routes?.[0]
  if (d.code !== 'Ok' || !o) throw new Error(d.code)
  const coords = o.geometry.coordinates.map(([lon, lat]) => [lat, lon] as [number, number])
  const cum = [0]
  for (let i = 1; i < coords.length; i++) cum.push(cum[i - 1] + dist({ lat: coords[i - 1][0], lon: coords[i - 1][1] }, { lat: coords[i][0], lon: coords[i][1] }))
  // OSRM's own distances and the polyline's can differ slightly; place every step by summing step lengths, then rescale onto the polyline
  const k = o.distance > 0 ? cum[cum.length - 1] / o.distance : 1
  const steps: Step[] = []; const stops: number[] = []
  let at = 0
  o.legs.forEach((leg, li) => {
    for (const s of leg.steps) {
      if (s.maneuver.type === 'arrive' && li < o.legs.length - 1) { stops.push(at * k); continue }   // a waypoint, not the end
      if (s.maneuver.type === 'depart' && li > 0) continue
      steps.push({ type: s.maneuver.type, modifier: s.maneuver.modifier, exit: s.maneuver.exit, name: s.name || s.ref || '',
        loc: { lat: s.maneuver.location[1], lon: s.maneuver.location[0] }, at: at * k })
      at += s.distance
    }
  })
  return { coords, cum, distance: cum[cum.length - 1], duration: o.duration, steps, stops }
}

/** Where the courier is on the route: metres travelled along it and how far off it they are. */
export function locate(route: Route, p: LatLon): { along: number; off: number } {
  // local flat projection in metres around p is precise enough at city scale
  const kx = R * Math.cos(rad(p.lat)) * Math.PI / 180, ky = R * Math.PI / 180
  let best = { along: 0, off: Infinity }
  const c = route.coords
  for (let i = 0; i < c.length - 1; i++) {
    const ax = (c[i][1] - p.lon) * kx, ay = (c[i][0] - p.lat) * ky
    const bx = (c[i + 1][1] - p.lon) * kx, by = (c[i + 1][0] - p.lat) * ky
    const dx = bx - ax, dy = by - ay, len2 = dx * dx + dy * dy
    const tt = len2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len2)) : 0
    const off = Math.hypot(ax + tt * dx, ay + tt * dy)
    if (off < best.off) best = { off, along: route.cum[i] + tt * (route.cum[i + 1] - route.cum[i]) }
  }
  return best
}

/** The point `m` metres from the start, with the heading there (for the demo ride). */
export function pointAt(route: Route, m: number): { p: LatLon; heading: number } {
  const c = route.cum; let i = 1
  while (i < c.length - 1 && c[i] < m) i++
  const a = { lat: route.coords[i - 1][0], lon: route.coords[i - 1][1] }, b = { lat: route.coords[i][0], lon: route.coords[i][1] }
  const t = c[i] > c[i - 1] ? Math.max(0, Math.min(1, (m - c[i - 1]) / (c[i] - c[i - 1]))) : 0
  return { p: { lat: a.lat + (b.lat - a.lat) * t, lon: a.lon + (b.lon - a.lon) * t }, heading: bearing(a, b) }
}

/** Address text → map point, only inside Tashkent city (the same street name exists in nearby towns); cached on this device.
 *  This is a guess: the navigator labels it as approximate and lets the courier move it. */
export async function geocode(q: string, signal?: AbortSignal): Promise<LatLon | null> {
  if (!q.trim()) return null
  const key = `geo2:${q}`
  try { const v = localStorage.getItem(key); if (v) return JSON.parse(v) as LatLon | null } catch { /* ignore */ }
  const r = await fetchT(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&countrycodes=uz&bounded=1&viewbox=69.12,41.42,69.42,41.22&q=${encodeURIComponent(q)}&accept-language=${currentLang()}`, 8000, signal, { headers: { Accept: 'application/json' } })
  if (!r.ok) throw new Error(String(r.status))
  const d = await r.json() as { lat: string; lon: string }[]
  const out = d[0] ? { lat: Number(d[0].lat), lon: Number(d[0].lon) } : null
  try { localStorage.setItem(key, JSON.stringify(out)) } catch { /* ignore */ }
  return out
}
/** First address line without flat / entrance / floor details, which only confuse the geocoder. */
export function streetOnly(address: string): string {
  return address.split('\n')[0].split(',').filter(p => !/\b(kv|kvartira|кв|apt|flat|podyezd|подъезд|entrance|qavat|этаж|floor|domofon|домофон|intercom)\b/i.test(p)).join(',').trim()
}

/** Opens the Yandex Navigator app (phones) with the route already built. */
export const yandexNavi = (to: LatLon) => `yandexnavi://build_route_on_map?lat_to=${to.lat}&lon_to=${to.lon}`
/** The same route in Yandex Maps on the web, for when the app is not installed. */
export const yandexMaps = (to: LatLon, from?: LatLon | null) =>
  `https://yandex.uz/maps/?rtext=${from ? `${from.lat},${from.lon}` : ''}~${to.lat},${to.lon}&rtt=auto`

/** Yandex Maps text search: it reads Uzbek addresses ("Amir Temur ko'chasi 54") better than OpenStreetMap does. */
export const yandexSearch = (address: string) => `https://yandex.uz/maps/10335/tashkent/?text=${encodeURIComponent(streetOnly(address))}`

/** Rounded distance in the units a navigator speaks: 50 m steps below 1 km, then 0.1 km. */
export function roundDist(m: number): { v: number; km: boolean } {
  if (m < 1000) return { v: m < 100 ? Math.max(10, Math.round(m / 10) * 10) : Math.round(m / 50) * 50, km: false }
  return { v: Math.round(m / 100) / 10, km: true }
}
