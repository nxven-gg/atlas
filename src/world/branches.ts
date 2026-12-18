import * as T from 'three'
import type { Road, Route } from '../types'
import { matchPosition } from '../navigation/geo'
import { type CrossSection, RoadPath, level, roadSize, toLocal } from './path'

function branchSections(path: RoadPath, route: Route, road: Road) {
  const source = road.points.map((p) => toLocal(path.origin, p))
  const points = [source[0]]
  // Round corners within the adjacent spans. Keep junction endpoints fixed.
  for (let i = 1; i < source.length - 1; i++) {
    const a = source[i-1], b = source[i], c = source[i+1]
    const before = Math.hypot(a.x-b.x, a.z-b.z), after = Math.hypot(c.x-b.x, c.z-b.z)
    const trim = Math.min(9, before * 0.46, after * 0.46)
    if (trim < 0.1) continue
    const turn = Math.acos(T.MathUtils.clamp(
      ((b.x-a.x)*(c.x-b.x)+(b.z-a.z)*(c.z-b.z))/(before*after), -1, 1))
    const count = Math.ceil(turn * 7)
    if (count < 2) {
      points.push(b)
      continue
    }
    for (let j = 0; j <= count; j++) {
      const t = j/count
      const u = (1-t)**2*trim/before, v = t*t*trim/after
      points.push({ x: b.x+(a.x-b.x)*u+(c.x-b.x)*v, z: b.z+(a.z-b.z)*u+(c.z-b.z)*v })
    }
  }
  points.push(source.at(-1)!)
  const size = roadSize(road)
  // Join ramp endpoints to the route deck even when bridge tags change at a fork.
  const height = level(road)
  const endpoints = [road.points[0], road.points.at(-1)!].map(point => {
    const match = matchPosition(route, point)
    return match.offset < 2.5 ? path.at(match.progress).y : height
  })
  const total = points.reduce((sum, p, i) => i ? sum + Math.hypot(p.x-points[i-1].x, p.z-points[i-1].z) : 0, 0)
  const ramp = Math.max(0.01, Math.min(total / 2, 55))
  let d = 0
  return points.map((point, i): CrossSection => {
    const before = points[Math.max(0, i - 1)],
      after = points[Math.min(i + 1, points.length - 1)]
    const incoming = Math.hypot(point.x - before.x, point.z - before.z)
    const outgoing = Math.hypot(after.x - point.x, after.z - point.z)
    d += incoming
    // Bisect unit directions so a long straight does not twist the first
    // cross-section of a tightly sampled curve.
    const dx = (point.x-before.x)/(incoming || 1) + (after.x-point.x)/(outgoing || 1)
    const dz = (point.z-before.z)/(incoming || 1) + (after.z-point.z)/(outgoing || 1)
    return {
      ...point,
      ...size,
      y: height - 0.035 + (endpoints[0]-height)*Math.max(0, 1-d/ramp)
        + (endpoints[1]-height)*Math.max(0, 1-(total-d)/ramp),
      at: d,
      angle: Math.atan2(dx, -dz),
      bridge: !!road.bridge,
      tunnel: !!road.tunnel,
      slope: 0,
    }
  })
}

// Spatially index the pavement so curbs, rails and lamps leave openings at
// junctions. Sample long straight segments too, including tile-spanning roads.
export function branchesFor(route: Route, path: RoadPath, start: number, end: number) {
  const chains = (route.roads ?? []).map(road => branchSections(path, route, road))
  type Sample = { x: number; z: number; y: number; half: number }
  const cells = new Map<number, Sample[]>()
  const key = (x: number, z: number) => Math.floor(x / 12) * 10000 + Math.floor(z / 12)
  function index(chain: CrossSection[]) {
    for (let i = 1; i < chain.length; i++) {
      const a = chain[i-1], b = chain[i]
      const steps = Math.max(1, Math.ceil((b.at-a.at)/3))
      for (let j = i === 1 ? 0 : 1; j <= steps; j++) {
        const t = j / steps
        const x = a.x + (b.x-a.x)*t, z = a.z + (b.z-a.z)*t
        if (Math.abs(x) > 700 || Math.abs(z) > 700) continue
        const cell = key(x, z)
        let list = cells.get(cell)
        if (!list) cells.set(cell, list = [])
        list.push({ x, z, y: a.y + (b.y-a.y)*t, half: a.half })
      }
    }
  }
  function occupied(x: number, y: number, z: number, margin = 0.6) {
    const center = key(x, z)
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      const list = cells.get(center + i*10000 + j)
      if (list?.some(p => Math.abs(p.y-y) < 1.6 && (p.x-x)**2 + (p.z-z)**2 < (p.half+margin)**2))
        return true
    }
    return false
  }
  for (const chain of chains) index(chain)
  // The router supplies an initial bearing only. Show a short approach where
  // tile geometry is missing, without extrapolating an entire road or route.
  const approaches: CrossSection[][] = []
  for (const { at, headings } of route.junctions ?? []) {
    if (at < start || at > end) continue
    const p = path.at(at)
    for (const heading of headings) {
      const angle = heading * Math.PI / 180
      const point = (d: number) => ({
        ...p, angle, at: d, x: p.x + d*Math.sin(angle), z: p.z - d*Math.cos(angle),
        y: p.y - 0.035, half: 3.5, bridge: false, tunnel: false, slope: 0,
      })
      const q = point(13)
      if (!occupied(q.x, q.y, q.z, 1.5)) approaches.push([point(0), point(40)])
    }
  }
  for (const chain of approaches) index(chain)
  return { chains: [...chains, ...approaches], occupied }
}
