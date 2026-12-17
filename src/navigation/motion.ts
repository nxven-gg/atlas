import type { Route } from '../types'
import { bearing, distance, sampleRoute } from './geo'
import type { Fix } from './geolocation'

export type Motion = {
  progress: number
  speed?: number | null
  fixTimestamp?: number | null
  nextManeuverAt?: number
}

// The displayed car, strip map and distance all use the same GPS clock.
// Prediction is visual only. Only a new fix can confirm a turn or arrival.
export function displayProgress(motion: Motion, now = Date.now()) {
  const { progress, speed, fixTimestamp, nextManeuverAt } = motion
  if (fixTimestamp == null || !speed || speed < 0.8) return progress
  const age = Math.max(0, (now - fixTimestamp) / 1000)
  const forward = Math.min(30, speed * Math.min(age, 1.25))
  return Math.max(progress, Math.min(progress + forward, nextManeuverAt ?? Infinity))
}

export function travelFix(fix: Fix, previous: Fix | null): Fix {
  const elapsed = previous ? (fix.timestamp - previous.timestamp) / 1000 : 0
  const moved = previous ? distance(previous, fix) : 0
  const reliable = previous && elapsed >= 0.25 && elapsed < 4 &&
    moved > Math.max(4, (previous.accuracy + fix.accuracy) * 0.6) && moved / elapsed < 55
  const speed = fix.speed ?? (reliable ? moved / elapsed : null)
  const heading = fix.accuracy > 25 || speed == null || speed < 1.2
    ? null
    : fix.heading ?? (reliable ? bearing(previous, fix) : null)
  return { ...fix, speed, heading }
}

export function routeCourse(route: Route, progress: number) {
  return bearing(sampleRoute(route, progress - 1.5), sampleRoute(route, progress + 3))
}
