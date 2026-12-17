import type { Maneuver, Point as Location, Route, Road, RoadSegment } from '../types'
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
  if (!road?.lanes) {
    const width = Math.max(3, Math.min(36, road?.width || 6.5))
    return { lanes: 1, width, half: width * 0.5 + 0.93 }
  }
  const lanes = Math.min(10, Math.max(1, Math.round(road.lanes)))
  const width = Math.max(lanes * 2.95, Math.min(lanes * 4.6, road?.width || lanes * 3.65))
  return { lanes, width, half: width * 0.5 + 0.93 }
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
  lanes: number
  half: number
  width: number
  shift: number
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
  readonly approaches: Maneuver[]
  private route: Route
  private measurements = new Map<number, { width: number; lane: number }>()
  private positions = new Map<number, { x: number; z: number }>()

  constructor(route: Route, anchor: number) {
    this.route = route
    this.origin = sampleRoute(route, anchor)
    this.sections = route.segments?.filter((s) => s.end > anchor - 620 && s.start < anchor + 820) || []
    this.approaches = route.maneuvers.filter(
      (s) => s.lanes?.length && s.at > anchor - 620 && s.at < anchor + 820,
    )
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

  private layout(d: number) {
    const road = this.section(d)
    if (road?.lanes) return roadSize(road)
    const detail = this.sections.find((s) => s.lanes && d >= s.start && d <= s.end)
    return roadSize(detail ?? road)
  }

  private measurement(at: number) {
    let sample = this.measurements.get(at)
    if (!sample) {
      const { width, lanes } = this.layout(at)
      sample = { width, lane: this.guidanceOffset(at, lanes, width) }
      this.measurements.set(at, sample)
    }
    return sample
  }

  private guidanceOffset(d: number, lanes: number, width: number) {
    const laneWidth = width / lanes
    const step = this.approaches.find((step) => step.at >= d &&
      d >= (step.lanePreviewStart ?? step.laneStart ?? step.at - 75))
    if (!step?.lanes || step.lanes.length !== lanes) return 0
    let target = -1
    const center = (lanes - 1) / 2
    for (const [i, lane] of step.lanes.entries()) {
      if (lane.recommended && (target < 0 || Math.abs(i - center) < Math.abs(target - center))) target = i
    }
    if (target < 0) return 0
    const start = step.lanePreviewStart ?? step.laneStart ?? step.at - 75
    const factor = clamp((d - start) / Math.max(1, Math.min(26, (step.at - start) * 0.44)))
    const eased = factor * factor * (3 - 2 * factor)
    return (target - center) * laneWidth * eased
  }

  at(d: number): CrossSection {
    const y = this.elevation(d),
      road = this.section(d)
    const size = this.layout(d)
    // Blend widths across short lane transitions independently from the route's turn radius.
    let lane = 0,
      width = 0
    const first = Math.floor(d) - 11
    for (let at = first; at < first + 24; at++) {
      const weight = (12 - Math.abs(at - d)) / 144
      const sample = this.measurement(at)
      // Taper the selected lane with the road width as the junction opens.
      lane += sample.lane * weight
      width += sample.width * weight
    }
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
      lanes: size.lanes,
      width,
      half: width * 0.5 + 0.93,
      shift: lane,
      bridge: !!road?.bridge,
      tunnel: !!road?.tunnel,
    }
  }
}
