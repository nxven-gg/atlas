import type { Map as MapLibre, StyleSpecification, GeoJSONSource } from 'maplibre-gl'
import { distance } from '../navigation/geo'
import type { Point } from '../types'
import { roadsNear, type Street } from './regional'

export function offlineStyle(night: boolean): StyleSpecification {
  return {
    version: 8,
    sources: { streets: { type: 'geojson', data: { type: 'FeatureCollection', features: [] } } },
    layers: [
      { id: 'paper', type: 'background', paint: { 'background-color': night ? '#142337' : '#e1eceb' } },
      {
        id: 'streets', type: 'line', source: 'streets',
        layout: { 'line-join': 'round', 'line-cap': 'round', 'line-sort-key': ['get', 'rank'] },
        paint: {
          'line-color': ['match', ['get','rank'], 3, night ? '#b8905e' : '#e5ae54',
            2, night ? '#829eba' : '#a1b4c8', night ? '#485f79' : '#fefefe'],
          'line-width': ['interpolate', ['linear'], ['zoom'], 10, 0.6, 16, ['+', 3, ['get', 'rank']], 20, 20],
        },
      },
    ],
  }
}

export function followOfflineMap(view: MapLibre, show: (roads: Street[]) => void) {
  let last: Point | undefined
  let generation = 0
  const refresh = () => {
    const { lat, lng: lon } = view.getCenter()
    const center = { lat, lon }
    if (last && distance(last, center) < 250) return
    last = center
    const token = ++generation
    void roadsNear(center, 2100).then(roads => {
      if (token !== generation) return
      const source = view.getSource('streets') as GeoJSONSource | undefined
      source?.setData({
        type: 'FeatureCollection',
        features: roads.map(road => ({
          type: 'Feature', properties: { rank: road.rank, name: road.name },
          geometry: { type: 'LineString', coordinates: road.points.map(p => [p.lon, p.lat]) },
        })),
      })
      show(roads)
    })
  }
  const changed = () => { last = undefined; refresh() }
  window.addEventListener('atlas-maps', changed)
  view.on('moveend', refresh)
  view.once('remove', () => {
    generation++
    window.removeEventListener('atlas-maps', changed)
  })
  refresh()
}
