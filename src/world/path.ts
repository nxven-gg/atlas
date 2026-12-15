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
  const lanes = Math.min(10, Math.max(1, Math.round(road?.lanes || 2)))
  const width = road?.width || lanes * 3.65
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
  private route: Route

  constructor(route: Route, anchor: number) {
    this.route = route
    this.origin = sampleRoute(route, anchor)
    this.sections = route.segments?.filter((s) => s.end > anchor - 620 && s.start < anchor + 820) || []
  }

  private point(at: number) {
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
    return y * clamp(distance / Math.min(72, (road.end - road.start) * 0.22))
  }

  private guidanceOffset(d: number, lanes: number, width: number) {
    const laneWidth = width / lanes
    const base = lanes % 2 === 0 ? -0.5 * laneWidth : 0
    if (!this.route.demo) return base
    const step = this.route.maneuvers.find((step) => step.at >= d - 55 && step.at <= d + 110)
    if (!step?.lanes || step.lanes.length !== lanes) return base
    const target = step.lanes.findIndex((lane) => lane.recommended)
    if (target < 0) return base
    const delta = step.at - d
    const factor = clamp(delta > 0 ? (110 - delta) / 66 : (55 + delta) / 46)
    const eased = factor * factor * (3 - 2 * factor)
    return base + ((target - (lanes - 1) / 2) * laneWidth - base) * eased
  }

  at(d: number): CrossSection {
    const p = this.point(d),
      prior = this.point(d - 2.5),
      next = this.point(d + 2.5)
    const y = this.elevation(d),
      road = this.section(d)
    const size = roadSize(road)
    let lane = 0,
      width = 0
    for (let t = -6; t <= 6; t += 2) {
      const sample = roadSize(this.section(d + t))
      lane += this.guidanceOffset(d + t, sample.lanes, sample.width) / 7
      width += sample.width / 7
    }
    return {
      x: (prior.x + 2 * p.x + next.x) / 4,
      z: (prior.z + 2 * p.z + next.z) / 4,
      y,
      at: d,
      angle: Math.atan2(next.x - prior.x, prior.z - next.z),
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
