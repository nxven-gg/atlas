import type { Drive } from '../ui/Guidance'
import { bearing, distance, sampleRoute } from '../navigation/geo'
import { routeCourse } from '../navigation/motion'
import type { Markings } from './markings'

type Position = Pick<Drive, 'fix' | 'fixTimestamp' | 'position' | 'route' | 'progress' | 'rerouting'>

export function reliablePosition(nav: Position, now: number) {
  const { fix, fixTimestamp, position } = nav
  if (!fix || !fixTimestamp || nav.rerouting || now - fixTimestamp > 3000 || now < fixTimestamp - 500 ||
      fix.accuracy > 15 || distance(fix, position) > Math.max(8, fix.accuracy)) return false
  if (fix.heading == null) return true
  const course = routeCourse(nav.route, nav.progress)
  return Math.abs((fix.heading - course + 540) % 360 - 180) <= 35
}

type Approach = Pick<Drive, 'next' | 'laneCount' | 'progress' | 'speed'>

export function approachLanes({ next, progress }: Approach) {
  const start = next.lanePreviewStart ?? next.laneStart
  if (start == null || progress < start || progress >= next.at || !next.lanes?.some(lane => lane.valid)) return
  return next.lanes
}

// The blue route preview is a diagram of the approach. Project the shape of
// the next 50 m relative to the road course, ending at the next maneuver.
// Camera orientation and the car's lane are unknown without visible stripes.
export function approachShape({ route, next }: Pick<Drive, 'route' | 'next'>, progress: number) {
  const remaining = Math.max(0, next.at - progress)
  const origin = sampleRoute(route, progress)
  const heading = bearing(sampleRoute(route, progress - 4), sampleRoute(route, Math.min(next.at, progress + 4)))
  const far = Math.min(50, Math.max(8, remaining))
  const tipY = 120 * (4 / far - 0.08) / 0.92
  const points = []
  for (let i = 0; i <= 12; i++) {
    const y = tipY + (120 - tipY) * i / 12
    const ahead = 4 / (0.08 + 0.92 * y / 120)
    const point = sampleRoute(route, Math.min(progress + ahead, next.at))
    const angle = (bearing(origin, point) - heading) * Math.PI / 180
    const bend = remaining < 8 ? 0 : Math.sin(angle) * 175 * (1 - y / 120)
    const x = 160 + Math.max(-68, Math.min(68, bend))
    points.push({ x, y, half: 6 + y * 0.31 })
  }
  return points
}

export function paintBounds(road: Markings, index: number) {
  const left = road.lines[index], right = road.lines[index + 1]
  const span = Math.min(road.width, road.height)
  const top = Math.max(left.top, right.top, road.horizon + span * 0.035)
  const bottom = Math.min(left.bottom, right.bottom, road.height * 0.83)
  return { top, bottom, visible: bottom - top >= span * 0.055 }
}

// A direction symbol on the observed road is distinct from a lane recommendation.
// Only paint lane boundaries inside the mapped approach, with a complete match.
export function roadCue(nav: Approach, markings: Markings, displayProgress: number) {
  const { next, progress, speed, laneCount } = nav
  const remaining = next.at - displayProgress
  const exit = next.event.includes('highway') || next.fork || !!next.exit
  const near = remaining <= Math.max(exit ? 180 : 85, (speed ?? 0) * 7)
  if (remaining < Math.max(6, (speed ?? 0) * 0.6)) return
  if (near && (next.roundabout || ['uturn', 'junction', 'arrived'].includes(next.event))) return
  const side = near ? next.side : undefined
  if (near && !side && next.event !== 'straight') return
  const lanes = approachLanes(nav)
  if (!lanes) {
    if (!paintBounds(markings, markings.centerLane).visible) return
    return { indices: [markings.centerLane], highlight: false, side, exit }
  }
  if (next.laneStart == null || progress < next.laneStart || lanes.length !== markings.lines.length - 1 ||
      (laneCount != null && laneCount !== lanes.length)) return
  const indices = lanes.flatMap((lane, i) => lane.valid && lane.recommended ? [i] : [])
  if (indices.length && indices.every(index => paintBounds(markings, index).visible))
    return { indices, highlight: true, side, exit }
}
