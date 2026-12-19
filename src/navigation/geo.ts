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

// Keep the observed stretch on the actual route, including intermediate bends.
export function routeSection(route: Route, from: number, to: number): Point[] {
  if (to <= from) return []
  const first = interval(route.distances, from).high
  const last = interval(route.distances, to).high
  const inside = route.points.slice(first, last)
  if (route.distances[last - 1] === to) inside.pop()
  return [sampleRoute(route, from), ...inside, sampleRoute(route, to)]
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

// One map update can match hundreds of nearby roads against a long journey.
// Index contiguous edges once, then descend into the nearest bounds first.
type Bounds = {
  start: number
  end: number
  west: number
  east: number
  south: number
  north: number
  children?: [Bounds, Bounds]
}
const indexes = new WeakMap<Point[], Bounds>()

function bounds(points: Point[], start: number, end: number): Bounds {
  if (end - start > 32) {
    const mid = (start + end) >>> 1
    const left = bounds(points, start, mid)
    const right = bounds(points, mid, end)
    return {
      start,
      end,
      west: Math.min(left.west, right.west),
      east: Math.max(left.east, right.east),
      south: Math.min(left.south, right.south),
      north: Math.max(left.north, right.north),
      children: [left, right],
    }
  }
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
  return { start, end, west, east, south, north }
}

export function matchPosition(route: Route, fix: Point, previous?: number, heading?: number) {
  const scaleX = METERS_PER_DEGREE * Math.cos(fix.lat * RAD)
  const travel = heading == null ? null : { x: Math.sin(heading * RAD), y: Math.cos(heading * RAD) }
  let best = Infinity
  let progress = 0
  let offset = Infinity
  let bestAlignment = 1
  let root = indexes.get(route.points)
  if (!root) {
    root = bounds(route.points, 0, route.points.length - 1)
    indexes.set(route.points, root)
  }
  function minimum({ west, east, south, north }: Bounds) {
    const dx =
      east - west > 180 ? 0 : Math.max(0, Math.abs(wrap(fix.lon - (west + east) / 2)) - (east - west) / 2)
    const dy = Math.max(0, fix.lat - north, south - fix.lat)
    return Math.hypot(dx * scaleX, dy * METERS_PER_DEGREE)
  }
  function visit(group: Bounds, lower: number) {
    if (lower > best) return
    if (group.children) {
      const [left, right] = group.children
      const a = minimum(left)
      const b = minimum(right)
      if (a <= b) {
        visit(left, a)
        visit(right, b)
      } else {
        visit(right, b)
        visit(left, a)
      }
      return
    }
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
      // Prefer continuity and forward motion at intersections; a distant segment still wins after a GPS gap.
      const jump = previous === undefined ? 0 : Math.abs(previous - at)
      const backwardPenalty = previous !== undefined && at < previous - 8 ? Math.min(12, (previous - at) * 0.15) : 0
      // A reliable moving heading strongly disambiguates parallel roads, slip roads, and return legs.
      const alignment = travel ? (dx * travel.x + dy * travel.y) / Math.hypot(dx, dy) : 1
      const cost = error + Math.min(26, jump * 0.048) + backwardPenalty + 16 * (1 - Math.min(1, alignment))
      if (cost < best) {
        best = cost
        progress = at
        offset = error
        bestAlignment = alignment
      }
    }
  }
  visit(root, 0)
  return { progress, offset, alignment: bestAlignment }
}
