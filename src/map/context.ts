import type { Map as MapLibre } from 'maplibre-gl'
import type { Route, Point, Road, RoadSegment } from '../types'
import { matchPosition, distance } from '../navigation/geo'

export const styleURL = import.meta.env.VITE_MAP_STYLE || 'https://tiles.openfreemap.org/styles/liberty'
export const nightStyleURL = import.meta.env.VITE_MAP_STYLE || 'https://tiles.openfreemap.org/styles/dark'

const asPoint = ([lon, lat]: number[]): Point => ({ lat, lon })

export function enrich(route: Route, map: MapLibre, at: Point): Route {
  if (!map.getSource('openmaptiles')) return route
  const roads: Road[] = [],
    segments: RoadSegment[] = []
  const features = (sourceLayer: string) => map.querySourceFeatures('openmaptiles', { sourceLayer })
  const seen = new Set<string>()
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
  return {
    ...route,
    roads,
    segments: [...(route.segments || []), ...segments],
  }
}
