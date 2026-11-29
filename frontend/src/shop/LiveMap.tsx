import { useEffect, useRef, useState } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import type { Order } from '../api'
import { useTheme } from '../theme/theme'
import { t } from '../i18n'

type LatLon = [number, number]
const TASHKENT: LatLon = [41.3111, 69.2797]

/** Coordinates saved at checkout: the delivery address ends with a map link "…?pt=<lon>,<lat>…". */
export function coordsFromAddress(addr?: string | null): LatLon | null {
  const m = addr?.match(/[?&]pt=(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/)
  return m ? [Number(m[2]), Number(m[1])] : null
}
/** The address text without the appended map link. */
export const addressText = (addr?: string | null) => (addr ?? '').split('\n').filter(l => !/^https?:\/\//.test(l.trim())).join(', ').trim()

/** Address → coordinates via OpenStreetMap Nominatim, cached on this device. */
async function geocode(q: string): Promise<LatLon | null> {
  const key = `geo:${q}`
  try { const c = localStorage.getItem(key); if (c) return JSON.parse(c) as LatLon } catch { /* ignore */ }
  try {
    const r = await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&countrycodes=uz&q=${encodeURIComponent(q)}`, { headers: { Accept: 'application/json' } })
    if (!r.ok) return null
    const d = await r.json() as { lat: string; lon: string }[]
    if (!d[0]) return null
    const ll: LatLon = [Number(d[0].lat), Number(d[0].lon)]
    try { localStorage.setItem(key, JSON.stringify(ll)) } catch { /* ignore */ }
    return ll
  } catch { return null }
}

/** Road route between two points (OSRM); straight line if routing is unavailable. */
async function route(a: LatLon, b: LatLon): Promise<LatLon[]> {
  try {
    const r = await fetch(`https://router.project-osrm.org/route/v1/driving/${a[1]},${a[0]};${b[1]},${b[0]}?overview=full&geometries=geojson`)
    if (r.ok) {
      const d = await r.json() as { routes?: { geometry: { coordinates: [number, number][] } }[] }
      const c = d.routes?.[0]?.geometry.coordinates
      if (c?.length) return c.map(([lon, lat]) => [lat, lon])
    }
  } catch { /* fall through */ }
  return [a, b]
}

const pin = (cls: string, svg: string, label: string) => L.divIcon({
  className: '', iconSize: [44, 44], iconAnchor: [22, cls === 'dest' ? 42 : 22],
  html: `<div class="lm-pin ${cls}" role="img" aria-label="${label.replace(/"/g, '&quot;')}">${svg}</div>`, // i18n-ignore
})
const CHEF = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M17 21a1 1 0 0 0 1-1v-5.35c0-.46.32-.85.74-1.03a4 4 0 0 0-2.17-7.6 5 5 0 0 0-9.14 0 4 4 0 0 0-2.17 7.6c.42.18.74.57.74 1.03V20a1 1 0 0 0 1 1Z"/><path d="M6 17h12"/></svg>'
const DEST = '<svg viewBox="0 0 24 32" width="30" height="40"><path d="M12 31C5 21.5 2 17 2 11.5a10 10 0 0 1 20 0C22 17 19 21.5 12 31Z" fill="var(--s-card)" stroke="var(--s-acc)" stroke-width="2"/><circle cx="12" cy="11.5" r="4" fill="var(--s-acc)"/></svg>'

/** Real street map: restaurant, delivery address and the road route between them. */
export function LiveMap({ order, restaurantAddress, cafeName }: { order: Order; restaurantAddress?: string; cafeName: string }) {
  const el = useRef<HTMLDivElement>(null)
  const map = useRef<L.Map | null>(null)
  const tiles = useRef<L.TileLayer | null>(null)
  const layer = useRef<L.LayerGroup | null>(null)
  const { resolved } = useTheme()
  const [pts, setPts] = useState<{ from: LatLon | null; to: LatLon | null; path: LatLon[] } | null>(null)
  const ch = order.channel ?? 'dine_in'
  const delivery = ch === 'delivery'

  // resolve coordinates once per order
  useEffect(() => {
    let off = false
    void (async () => {
      const from = restaurantAddress ? await geocode(restaurantAddress) : null
      let to: LatLon | null = null
      if (delivery) to = coordsFromAddress(order.delivery_address) ?? (addressText(order.delivery_address) ? await geocode(addressText(order.delivery_address)) : null)
      const path = from && to ? await route(from, to) : []
      if (!off) setPts({ from, to, path })
    })()
    return () => { off = true }
  }, [order.id, order.delivery_address, restaurantAddress, delivery])

  // create the map
  useEffect(() => {
    if (!el.current || map.current) return
    const m = L.map(el.current, { zoomControl: false, attributionControl: true, center: TASHKENT, zoom: 13 })
    m.attributionControl.setPrefix(false)
    layer.current = L.layerGroup().addTo(m)
    map.current = m
    return () => { m.remove(); map.current = null; tiles.current = null }
  }, [])

  // light / dark tiles
  useEffect(() => {
    const m = map.current; if (!m) return
    tiles.current?.remove()
    tiles.current = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19, className: `lm-tiles ${resolved}`,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>', // i18n-ignore
    }).addTo(m)
  }, [resolved])

  // markers + route; the route turns solid and animated once the food is on its way
  useEffect(() => {
    const m = map.current, g = layer.current; if (!m || !g || !pts) return
    g.clearLayers()
    const onWay = order.status === 'out_for_delivery'
    const done = order.status === 'served'
    if (pts.path.length > 1) {
      L.polyline(pts.path, { className: `lm-route ${onWay ? 'live' : ''} ${done ? 'done' : ''}`, weight: 4, interactive: false }).addTo(g)
    }
    if (pts.from) L.marker(pts.from, { icon: pin('home', CHEF, cafeName), keyboard: false }).addTo(g)
    if (pts.to) L.marker(pts.to, { icon: pin('dest', DEST, t('shop:track.destination')), keyboard: false }).addTo(g)
    const all = [pts.from, pts.to, ...pts.path].filter(Boolean) as LatLon[]
    if (all.length > 1) m.fitBounds(L.latLngBounds(all), { paddingTopLeft: [40, 90], paddingBottomRight: [40, 110], maxZoom: 16 })
    else if (all.length === 1) m.setView(all[0], 16)
  }, [pts, order.status, cafeName])

  return <div ref={el} className="lm" role="region" aria-label={t('shop:track.map')} />
}
