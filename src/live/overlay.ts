import type { Drive } from '../ui/Guidance'
import { distance } from '../navigation/geo'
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
  if (!lanes) return { indices: [markings.centerLane], highlight: false, side, exit }
  if (next.laneStart == null || progress < next.laneStart || lanes.length !== markings.lines.length - 1 ||
      (laneCount != null && laneCount !== lanes.length)) return
  const indices = lanes.flatMap((lane, i) => lane.valid && lane.recommended ? [i] : [])
  if (indices.length) return { indices, highlight: true, side, exit }
}
