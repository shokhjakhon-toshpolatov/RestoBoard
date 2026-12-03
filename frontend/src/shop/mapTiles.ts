import L from 'leaflet'

/** Full-colour OpenStreetMap tiles (no API key). Dark mode recolours the same tiles with a CSS filter that keeps greens / blues (see .lm-tiles.dark). */
export function themedTiles(theme: 'light' | 'dark'): L.TileLayer {
  return L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19, className: `lm-tiles ${theme}`,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>', // i18n-ignore
  })
}
