import type { Point, Route } from '../types'

const EARTH_RADIUS = 6371008.8
const RAD = Math.PI / 180
const METERS_PER_DEGREE = EARTH_RADIUS * RAD
const wrap = (longitude: number) => ((longitude + 540) % 360) - 180

export function validPoint(point: Point): boolean {
  return (
    Number.isFinite(point?.lat) &&
    Number.isFinite(point?.lon) &&
    Math.abs(point.lat) <= 90 &&
    Math.abs(point.lon) <= 180
  )
}

export function distance(a: Point, b: Point): number {
  const haversine =
    Math.sin(((b.lat - a.lat) * RAD) / 2) ** 2 +
    Math.cos(a.lat * RAD) * Math.cos(b.lat * RAD) * Math.sin(((b.lon - a.lon) * RAD) / 2) ** 2
  return 2 * EARTH_RADIUS * Math.asin(Math.sqrt(Math.min(1, haversine)))
}

export function bearing(a: Point, b: Point): number {
  const dLon = (b.lon - a.lon) * RAD
  const y = Math.sin(dLon) * Math.cos(b.lat * RAD)
  const x =
    Math.cos(a.lat * RAD) * Math.sin(b.lat * RAD) -
    Math.sin(a.lat * RAD) * Math.cos(b.lat * RAD) * Math.cos(dLon)
  return (Math.atan2(y, x) / RAD + 360) % 360
}

export function cumulativeDistances(points: Point[]): number[] {
  const distances = [0]
  for (let i = 1; i < points.length; i++) {
    distances.push(distances[i - 1] + distance(points[i - 1], points[i]))
  }
  return distances
}

function interval(distances: number[], meters: number) {
  let low = 0
  let high = distances.length - 1
  while (low + 1 < high) {
    const mid = (low + high) >>> 1
    if (distances[mid] <= meters) low = mid
    else high = mid
  }
  const fraction = (meters - distances[low]) / (distances[high] - distances[low])
  return { low, high, fraction }
}

export function remainingSeconds(route: Route, meters: number) {
  const { times, seconds } = route
  if (!times) return Math.round(seconds * (1 - meters / route.meters))
  if (meters >= route.meters) return 0
  const { low, high, fraction } = interval(route.distances, meters)
  return Math.round(seconds - times[low] - fraction * (times[high] - times[low]))
}

export function sampleRoute(route: Route, meters: number): Point {
  const { points } = route
  if (meters <= 0) return points[0]
  if (meters >= route.meters) return points[points.length - 1]
  const { low, high, fraction } = interval(route.distances, meters)
  const a = points[low]
  const b = points[high]
  return {
    lat: a.lat + fraction * (b.lat - a.lat),
    lon: wrap(a.lon + fraction * wrap(b.lon - a.lon)),
  }
}

// Context tiles may require hundreds of matches per update. Bound groups
// of consecutive edges once, then skip distant parts of long journeys.
type Bounds = { start: number; end: number; west: number; east: number; south: number; north: number }
const indexes = new WeakMap<Point[], Bounds[]>()

function groups(points: Point[]) {
  const cached = indexes.get(points)
  if (cached) return cached
  const bounds: Bounds[] = []
  for (let start = 0; start + 1 < points.length; start += 128) {
    const end = Math.min(start + 128, points.length - 1)
    let west = 180,
      east = -180,
      south = 90,
      north = -90
    for (let i = start; i <= end; i++) {
      const point = points[i]
      west = Math.min(west, point.lon)
      east = Math.max(east, point.lon)
      south = Math.min(south, point.lat)
      north = Math.max(north, point.lat)
    }
    bounds.push({ start, end, west, east, south, north })
  }
  indexes.set(points, bounds)
  return bounds
}

export function matchPosition(route: Route, fix: Point, previous?: number, heading?: number) {
  const scaleX = METERS_PER_DEGREE * Math.cos(fix.lat * RAD)
  const travel = heading == null ? null : { x: Math.sin(heading * RAD), y: Math.cos(heading * RAD) }
  let best = Infinity
  let progress = 0
  let offset = Infinity
  const candidates = groups(route.points)
    .map((group) => {
      const { west, east, south, north } = group
      const dx =
        east - west > 180 ? 0 : Math.max(0, Math.abs(wrap(fix.lon - (west + east) / 2)) - (east - west) / 2)
      const dy = Math.max(0, fix.lat - north, south - fix.lat)
      return { group, minimum: Math.hypot(dx * scaleX, dy * METERS_PER_DEGREE) }
    })
    .sort((a, b) => a.minimum - b.minimum)
  for (const { group, minimum } of candidates) {
    if (minimum > best) break
    let nextX = wrap(route.points[group.start].lon - fix.lon) * scaleX
    let nextY = (route.points[group.start].lat - fix.lat) * METERS_PER_DEGREE
    for (let index = group.start + 1; index <= group.end; index++) {
      const next = route.points[index]
      const x = nextX,
        y = nextY
      nextX = wrap(next.lon - fix.lon) * scaleX
      nextY = (next.lat - fix.lat) * METERS_PER_DEGREE
      const dx = nextX - x
      const dy = nextY - y
      if (Math.abs(dx) >= 180 * scaleX || (!dx && !dy)) continue
      const t = Math.min(1, Math.max(0, -(x * dx + y * dy) / (dx * dx + dy * dy)))
      const error = Math.hypot(x + dx * t, y + dy * t)
      const start = route.distances[index - 1]
      const at = start + (route.distances[index] - start) * t
      // Prefer continuity at intersections. A distant segment still wins after a GPS gap.
      const jump = previous === undefined ? 0 : Math.abs(previous - at)
      // A reliable moving heading can disambiguate parallel roads or an overlapping return leg.
      const alignment = travel ? (dx * travel.x + dy * travel.y) / Math.hypot(dx, dy) : 1
      const cost = error + Math.min(26, jump * 0.048) + 5 * (1 - Math.min(1, alignment))
      if (cost < best) {
        best = cost
        progress = at
        offset = error
      }
    }
  }
  return { progress, offset }
}
