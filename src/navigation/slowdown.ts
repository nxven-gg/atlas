import type { Route } from '../types'
import { remainingSeconds } from './geo'
import type { Fix } from './geolocation'

export type Slowdown = {
  since: number
  last: number
  from: number
  progress: number
  enteredMoving: boolean
  recovering?: number
  lost: number
}

// Compare elapsed time with the planned time over the same stretch.
// A phone alone cannot tell how far ahead the queue extends.
export function observeSlowdown(
  route: Route, progress: number, fix: Fix, previous?: Slowdown, priorFix?: Fix | null,
): Slowdown | undefined {
  const now = fix.timestamp
  if (fix.accuracy > 20 || progress < 35 || route.meters - progress < 60) return
  const gap = now - (previous?.last ?? now)
  if (gap > 15000 || gap < 0 || (previous && progress < previous.progress - 5)) previous = undefined
  const speed = fix.speed ?? (previous && gap > 0 ? (progress - previous.progress) * 1000 / gap : 0)
  // Scale the threshold to the expected road speed. Brief accelerations
  // in stop-and-go traffic should not restart the timer.
  const end = Math.min(progress + 300, route.meters)
  const expected = (end - progress) / Math.max(1, remainingSeconds(route, progress) - remainingSeconds(route, end))
  const threshold = Math.min(8, Math.max(3, expected * 0.45))
  if (!previous && speed > threshold) return
  const enteredMoving = !!priorFix && priorFix.accuracy <= 20 && now - priorFix.timestamp <= 5000 &&
    (priorFix.speed ?? 0) >= 8 && expected >= 12
  const slow = previous ?? { since: now, last: now, from: progress, progress, lost: 0, enteredMoving }
  const recovering = speed > threshold ? slow.recovering ?? now : undefined
  if (recovering != null && now - recovering >= 10000) return
  const elapsed = (now - slow.since) / 1000
  const planned = remainingSeconds(route, slow.from) - remainingSeconds(route, progress)
  const lost = elapsed - planned
  // Require real movement, and wait longer at a mapped signal. A parked
  // start or a routine red light should not be reported as a queue.
  const signal = route.signals?.some(at => at >= slow.from - 10 && at <= progress + 65)
  const moved = progress - slow.from
  const standstill = slow.enteredMoving && elapsed >= 90
  const sustained = recovering == null && elapsed >= (signal ? 150 : 60) && (moved >= 15 || standstill) &&
    moved / elapsed < threshold && lost > elapsed * 0.45
  return { ...slow, last: now, progress, recovering,
    lost: sustained ? Math.max(slow.lost, Math.round(lost)) : slow.lost }
}

export function delayTime(seconds: number) {
  if (seconds < 60) return seconds + 's'
  const rest = seconds % 60
  return Math.floor(seconds / 60) + 'm' + (rest ? ' ' + rest + 's' : '')
}
