import type { Map as MapLibre } from 'maplibre-gl'
import type { Route, Point, Road, Building, RoadSegment } from '../types'
import { matchPosition, distance } from '../navigation/geo'

export const styleURL = import.meta.env.VITE_MAP_STYLE || 'https://tiles.openfreemap.org/styles/liberty'
export const nightStyleURL = import.meta.env.VITE_MAP_STYLE || 'https://tiles.openfreemap.org/styles/dark'

const asPoint = ([lon, lat]: number[]): Point => ({ lat, lon })

export function enrich(route: Route, map: MapLibre, at: Point): Route {
  if (route.demo || !map.getSource('openmaptiles')) return route
  const roads: Road[] = [],
    buildings: Building[] = [],
    segments: RoadSegment[] = []
  const features = (sourceLayer: string) => map.querySourceFeatures('openmaptiles', { sourceLayer })
  const seen = new Set<string>()
  for (const { geometry: g, properties: p } of features('building')) {
    if (Number(p.render_min_height) > 2) continue
    const shapes = g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : []
    for (const shape of shapes) {
      const ring = shape[0]
      if (!ring?.length) continue
      const key = ring[0].join()
      if (seen.has(key) || distance(at, asPoint(ring[0])) > 390) continue
      seen.add(key)
      buildings.push({ points: ring.map(asPoint), height: Number(p.render_height) || undefined })
    }
  }
  const candidates: { points: Point[]; range: number; road: Omit<Road, 'points'> }[] = []
  for (const { geometry: g, properties: p } of features('transportation')) {
    if (
      !['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'minor', 'residential', 'service'].includes(
        p.class,
      )
    )
      continue
    const lines = g.type === 'LineString' ? [g.coordinates] : g.type === 'MultiLineString' ? g.coordinates : []
    for (const line of lines) {
      if (line.length < 2) continue
      const points: Point[] = line.map(asPoint)
      let range = Infinity
      for (const p of points) range = Math.min(range, distance(at, p))
      if (range > 395) continue
      const key = line[0].join() + '/' + line.at(-1)!.join()
      if (seen.has(key)) continue
      seen.add(key)
      const road = {
        bridge: p.brunnel === 'bridge',
        tunnel: p.brunnel === 'tunnel',
        layer: Number(p.layer) || undefined,
        lanes: Number(p.lanes) || undefined,
        width: Number(p.width) || undefined,
      }
      candidates.push({ points, range, road })
    }
  }
  for (const { points, road } of candidates.sort((a, b) => a.range - b.range).slice(0, 100)) {
    const first = matchPosition(route, points[0]),
      last = matchPosition(route, points.at(-1)!)
    const start = Math.min(first.progress, last.progress),
      end = Math.max(first.progress, last.progress)
    const onPath =
      first.offset < 5 &&
      last.offset < 5 &&
      end - start > 8 &&
      matchPosition(route, points[Math.floor(points.length / 2)]).offset < 5
    if (!onPath) roads.push({ points, ...road })
    else if (road.bridge || road.tunnel || road.layer || road.lanes || road.width)
      segments.push({ ...road, start, end })
  }
  buildings.sort((a, b) => distance(at, a.points[0]) - distance(at, b.points[0]))
  return {
    ...route,
    roads,
    buildings: buildings.slice(0, 175),
    segments: [...(route.segments || []), ...segments],
  }
}
