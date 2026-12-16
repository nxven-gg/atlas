import type { MultiPolygon } from 'geojson'
import type { Point } from '../types'
import geometry from './malaysia.geojson?raw'

// © OpenStreetMap contributors, ODbL 1.0. See docs/MALAYSIA.md for the source
// and simplification. The administrative boundary includes Malaysian waters.
export const malaysiaGeoJSON: MultiPolygon = JSON.parse(geometry)
export const malaysiaBounds: [number, number, number, number] = [98.73, 0.85, 119.47, 8.39]

// Bucket edges into 0.01° bands once. A route or a page of search results
// then needs just a few dozen edge comparisons per coordinate.
const band = (lat: number) => Math.floor(lat * 100)
const edges: number[][] = []
for (const polygon of malaysiaGeoJSON.coordinates) {
  for (const ring of polygon) {
    for (let i = 1; i < ring.length; i++) {
      const [ax, ay] = ring[i - 1]
      const [bx, by] = ring[i]
      const last = band(Math.max(ay, by))
      for (let row = band(Math.min(ay, by)); row <= last; row++) {
        const values = (edges[row] ??= [])
        values.push(ax, ay, bx, by)
      }
    }
  }
}

export function inMalaysia(point: Point): boolean {
  if (!Number.isFinite(point?.lat) || !Number.isFinite(point?.lon)) return false
  const { lat, lon } = point
  const [west, south, east, north] = malaysiaBounds
  if (lon < west || lon > east || lat < south || lat > north) return false
  const row = edges[band(lat)]
  if (!row) return false
  let inside = false
  // Count crossings to the east, including only one end of each edge.
  // Rings in this MultiPolygon are disjoint, so a single parity test suffices.
  for (let i = 0; i < row.length; i += 4) {
    const ax = row[i],
      ay = row[i + 1],
      bx = row[i + 2],
      by = row[i + 3]
    if (lat === ay && (lon === ax || (ay === by && lon >= Math.min(ax, bx) && lon <= Math.max(ax, bx))))
      return true
    if ((ay > lat && by > lat) || (ay <= lat && by <= lat)) continue
    const crossing = ax + ((lat - ay) * (bx - ax)) / (by - ay)
    if (crossing === lon) return true
    if (crossing > lon) inside = !inside
  }
  return inside
}
