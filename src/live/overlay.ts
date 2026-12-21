import type { Drive } from '../ui/Guidance'
import type { Maneuver } from '../types'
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

export type TurnPreview = { step: Maneuver; side: 'left' | 'right'; angle: number; fork: boolean }

// Use the outgoing branch of this maneuver, stopping before any second turn.
// A numbered roundabout entrance is not itself a turn across the island.
export function upcomingTurn({ route, next, speed }: Pick<Drive, 'route' | 'next' | 'speed'>, progress: number): TurnPreview | undefined {
  const fork = !!next.fork || !!next.exit || next.event.includes('highway') || next.event.startsWith('keep-')
  const remaining = next.at - progress
  if (remaining < 0 || remaining > Math.max(fork ? 35 : 16, (speed ?? 0) * 2) ||
      next.roundabout === 'enter' || ['uturn', 'arrived', 'change-lane'].includes(next.event)) return
  const at = sampleRoute(route, next.at)
  const following = route.maneuvers.find(step => step.at > next.at)
  const beyond = Math.min(next.at + (fork ? 28 : 14), following?.at ?? route.meters)
  const incoming = bearing(sampleRoute(route, next.at - 10), at)
  const outgoing = bearing(at, sampleRoute(route, beyond))
  const delta = (outgoing - incoming + 540) % 360 - 180
  let side = next.side
  if (!side && (fork || next.roundabout === 'exit' || next.event === 'junction') &&
      next.at >= 3 && beyond - next.at >= 3 && Math.abs(delta) >= 15) side = delta < 0 ? 'left' : 'right'
  if (!side) return
  const angle = (side === 'left' ? -1 : 1) * delta
  return { step: next, side, angle: angle > 5 ? angle : fork ? 28 : 90, fork }
}

// Route coordinates use a 320 × 120 view box, ordered far to near.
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
    const bend = remaining < 1 ? 0 : Math.sin(angle) * 175 * (1 - y / 120)
    const x = 160 + Math.max(-68, Math.min(68, bend))
    points.push({ x, y, half: 4 + y * 0.23 })
  }
  return points
}

// A matching opening locates the bend vertically in the camera crop. When
// markings or contrast are missing, keep the close-range map cue shorter.
export function turnShape(turn: TurnPreview, remaining: number, openingY?: number) {
  const sign = turn.side === 'left' ? -1 : 1
  const mappedY = Math.min(48, 210 / Math.max(4, remaining))
  const angle = Math.min(turn.fork ? 55 : 100, Math.max(turn.fork ? 18 : 40, turn.angle))
  const rise = Math.cos(angle * Math.PI / 180) * (turn.fork ? 55 : 34)
  // Convert the vertical fraction of the camera frame into preview units.
  // Inset from the far edge to leave the road boundary visible above the path.
  const centerY = openingY == null ? mappedY : (openingY - 0.53) * 120 / 0.16 + 7
  const y = Math.min(68, Math.max(12, 12 + rise, centerY))
  const lateral = Math.sin(angle * Math.PI / 180)
  const reach = (openingY == null ? 102 : 150) * lateral
  const corner = Math.min(62, reach * 0.65)
  const points = []
  // Round the corner and continue along the chosen exit. Taper the ribbon
  // across the turn so the far edge of the road remains visible.
  for (let i = 0; i <= 12; i++) {
    const t = i / 12
    const along = t < 1 / 3 ? 1 - t * 3 : 0
    const down = Math.max(0, (t * 3 - 1) / 2)
    const x = corner * (1 - down) ** 2 + (reach - corner) * along
    const height = y + (120 - y) * down ** 2 - rise * (x / reach)
    points.push({ x: 160 + sign * x, y: height, half: 9 + 5 * t + 17 * down ** 2 })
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
