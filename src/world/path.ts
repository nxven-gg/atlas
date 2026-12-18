import type { Point as Location, Route, Road, RoadSegment } from '../types'
import { sampleRoute } from '../navigation/geo'
import type { Point } from './geometry'

const unit = 111195.08
const clamp = (n: number) => Math.max(0, Math.min(1, n))

export function toLocal(origin: Location, point: Location) {
  return {
    x: (((point.lon - origin.lon + 540) % 360) - 180) * unit * Math.cos((origin.lat * Math.PI) / 180),
    z: (origin.lat - point.lat) * unit,
  }
}

export function roadSize(road?: RoadSegment | Road) {
  // Keep adjacent ramps distinct even when a provider counts both directions.
  const width = Math.max(4.8, Math.min(8, road?.width || 6.5))
  return { half: width / 2 + 0.75 }
}

export function level(road?: Road | RoadSegment) {
  const layer = Math.max(-3, Math.min(3, road?.layer || (road?.tunnel ? -1 : road?.bridge ? 1 : 0)))
  return layer * (layer < 0 ? 9.4 : 6)
}

export type CrossSection = {
  x: number
  y: number
  z: number
  angle: number
  slope: number
  at: number
  half: number
  bridge: boolean
  tunnel: boolean
}

export function offset(p: CrossSection, side: number, up: number, forward = 0): Point {
  return [
    p.x + side * Math.cos(p.angle) + forward * Math.sin(p.angle),
    p.y + up + forward * p.slope,
    p.z + side * Math.sin(p.angle) - forward * Math.cos(p.angle),
  ]
}

export class RoadPath {
  readonly origin: Location
  private sections: RoadSegment[]
  private route: Route
  private positions = new Map<number, { x: number; z: number }>()

  constructor(route: Route, anchor: number) {
    this.route = route
    this.origin = sampleRoute(route, anchor)
    this.sections = route.segments?.filter((s) => s.end > anchor - 620 && s.start < anchor + 820) || []
  }

  private point(at: number) {
    const cached = this.positions.get(at)
    if (cached) return cached
    const position = this.source(at)
    if (Number.isInteger(at)) this.positions.set(at, position)
    return position
  }

  private source(at: number) {
    const d = clamp(at / this.route.meters) * this.route.meters
    const current = toLocal(this.origin, sampleRoute(this.route, d))
    if (at >= 0 && at <= this.route.meters) return current
    const next = d === 0 ? Math.min(4, this.route.meters) : Math.max(0, d - 4)
    const other = toLocal(this.origin, sampleRoute(this.route, next))
    const t = (at - d) / (next - d || 1)
    return { x: current.x + t * (other.x - current.x), z: current.z + t * (other.z - current.z) }
  }

  private section(at: number) {
    const d = Math.max(0, Math.min(this.route.meters, at))
    return this.sections.find((s) => s.start <= d && s.end >= d)
  }

  private elevation(at: number) {
    const road = this.section(at)
    const y = level(road)
    if (!road || !y) return 0
    const ascending = level(this.section(road.start - 0.1)) !== y && road.start > 0
    const descending = level(this.section(road.end + 0.1)) !== y && road.end < this.route.meters
    const distance = Math.min(ascending ? at - road.start : Infinity, descending ? road.end - at : Infinity)
    const ramp = Math.max(0.01, Math.min(80, (road.end - road.start) * 0.48))
    const grade = Math.min(Math.abs(y), ramp * 0.11)
    const t = clamp(distance / ramp)
    return Math.sign(y) * grade * t * t * (3 - 2 * t)
  }

  at(d: number): CrossSection {
    const y = this.elevation(d),
      road = this.section(d)
    let x = 0,
      z = 0,
      dx = 0,
      dz = 0
    const center = this.point(d)
    // A compact, smooth kernel gives the centreline and its tangent the same
    // radius. The GPS polyline and all distances remain unchanged.
    let total = 0
    for (let i = Math.floor(d) - 10; i <= Math.floor(d) + 11; i++) {
      const sample = this.point(i)
      const delta = i - d
      const falloff = 1 - (delta / 11) ** 2
      const weight = falloff ** 3
      total += weight
      x += sample.x * weight
      z += sample.z * weight
      dx += (sample.x - center.x) * falloff ** 2 * delta
      dz += (sample.z - center.z) * falloff ** 2 * delta
    }
    return {
      x: x / total,
      z: z / total,
      y,
      at: d,
      angle: Math.atan2(dx, -dz),
      slope: (this.elevation(d + 2) - this.elevation(d - 2)) / 4,
      ...roadSize(road),
      bridge: !!road?.bridge,
      tunnel: !!road?.tunnel,
    }
  }
}
