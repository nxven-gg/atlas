import type { Map as MapLibre } from 'maplibre-gl'
import type { Route, Point, Road, RoadSegment } from '../types'
import { matchPosition, distance } from '../navigation/geo'

export const styleURL = import.meta.env.VITE_MAP_STYLE || 'https://tiles.openfreemap.org/styles/liberty'
export const nightStyleURL = import.meta.env.VITE_MAP_STYLE || 'https://tiles.openfreemap.org/styles/dark'

const asPoint = ([lon, lat]: number[]): Point => ({ lat, lon })

const roadClasses = new Set([
  'motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'minor', 'residential',
  'service', 'unclassified', 'living_street', 'road', 'link', 'ramp', 'track',
])

// Check spans as well as vertices. A long straight road can cross the entire scene.
function nearby(points: Point[], at: Point) {
  const dx = 111195 * Math.cos(at.lat * Math.PI / 180)
  const radius = 600
  let x = (points[0].lon - at.lon) * dx, y = (points[0].lat - at.lat) * 111195
  for (let i = 1; i < points.length; i++) {
    const u = (points[i].lon - at.lon) * dx, v = (points[i].lat - at.lat) * 111195
    const a = u-x, b = v-y
    const t = Math.max(0, Math.min(1, -(x*a + y*b) / (a*a + b*b || 1)))
    if ((x+t*a)**2 + (y+t*b)**2 <= radius**2) return true
    x = u
    y = v
  }
  return false
}

function onRoute(route: Route, points: Point[]) {
  const first = matchPosition(route, points[0])
  if (first.offset > 2) return
  const last = matchPosition(route, points.at(-1)!)
  if (last.offset > 2) return
  // A slip road can leave and rejoin the same road. Check the interior too.
  let length = 0
  for (let i = 1; i < points.length; i++) {
    const a = points[i-1], b = points[i]
    if (i > 1 && matchPosition(route, a).offset > 2) return
    const span = distance(a, b)
    if (span > 8 && matchPosition(route, { lat: (a.lat+b.lat)/2, lon: (a.lon+b.lon)/2 }).offset > 2) return
    length += span
  }
  const start = Math.min(first.progress, last.progress), end = Math.max(first.progress, last.progress)
  if (end > start && Math.abs(end-start-length) < 3) return { start, end }
}

export function enrich(route: Route, map: MapLibre, at: Point): Route {
  const layers = map.getStyle().layers
  const sources = new Set<string>()
  for (const layer of layers) {
    if ('source-layer' in layer && layer['source-layer'] === 'transportation') sources.add(layer.source)
  }
  if (!sources.size && map.getSource('openmaptiles')) sources.add('openmaptiles')
  const roads: Road[] = [], segments: RoadSegment[] = []
  const seen = new Set<string>()
  for (const source of sources) {
    if (!map.getSource(source)) continue
    for (const { geometry: g, properties: p } of map.querySourceFeatures(source, { sourceLayer: 'transportation' })) {
      if (!roadClasses.has(String(p.class ?? p.highway).replace(/_link$/, ''))) continue
      const lines = g.type === 'LineString' ? [g.coordinates] : g.type === 'MultiLineString' ? g.coordinates : []
      for (const line of lines) {
        if (line.length < 2) continue
        const points = line.map(asPoint)
        if (!nearby(points, at)) continue
        const road = {
          bridge: p.brunnel === 'bridge',
          tunnel: p.brunnel === 'tunnel',
          layer: Number(p.layer) || undefined,
          width: Number(p.width) || undefined,
        }
        // Duplicate tiles share geometry. Different forks can share endpoints.
        const key = [p.brunnel, p.layer, ...line].join('|')
        if (seen.has(key)) continue
        seen.add(key)
        const span = onRoute(route, points)
        if (!span) roads.push({ points, ...road })
        else if (road.bridge || road.tunnel || road.layer || road.width) segments.push({ ...road, ...span })
      }
    }
  }
  if (!seen.size) return route
  return { ...route, roads, segments: [...(route.segments || []), ...segments] }
}

export function offlineContext(route: Route, roads: Road[], here: Point): Route {
  const branches: Road[] = []
  const sections = [...(route.segments ?? [])]
  for (const road of roads) {
    if (!nearby(road.points, here)) continue
    const span = onRoute(route, road.points)
    if (!span) branches.push(road)
    else if (road.bridge || road.tunnel) sections.push({ ...span, bridge: road.bridge, tunnel: road.tunnel })
  }
  return { ...route, roads: branches, segments: sections }
}
