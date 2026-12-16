import type { Maneuver, Route, RoutePreferences, VoiceEvent } from '../types'
import { bearing, distance, matchPosition, remainingSeconds, sampleRoute, validPoint } from './geo'
import { watchLocation, type Fix, type GpsState } from './geolocation'
import { inMalaysia } from './malaysia'
import { calculateRoute } from './providers'

export type NavigationOptions = {
  preferences: RoutePreferences
  highAccuracy: boolean
  onCue: (event: VoiceEvent, instruction: string) => void
}
type State = {
  route: Route
  mode: 'preview' | 'live' | 'arrived'
  waitingForStart: boolean
  progress: number
  gps: GpsState
  fix: Fix | null
  error: string | null
  offRoute: boolean
  rerouting: boolean
}

function preview(route: Route): State {
  return {
    route,
    mode: 'preview',
    waitingForStart: false,
    progress: 0,
    fix: null,
    gps: 'idle',
    error: null,
    offRoute: false,
    rerouting: false,
  }
}

function goingBackwards(route: Route, meters: number, heading: number) {
  const course = bearing(sampleRoute(route, meters - 8), sampleRoute(route, meters + 8))
  const difference = Math.abs(((heading - course + 540) % 360) - 180)
  return difference > 130
}

export function guidance(state: State) {
  const { route, progress, mode, fix } = state
  const nextIndex = route.maneuvers.findIndex((step) => step.at >= progress)
  const next = route.maneuvers[nextIndex] ?? route.maneuvers[route.maneuvers.length - 1]
  const candidateAfter = nextIndex >= 0 ? route.maneuvers[nextIndex + 1] : undefined
  const afterNext =
    candidateAfter &&
    candidateAfter.event !== 'arrived' &&
    candidateAfter.at - next.at <= 350 &&
    next.at - progress <= 450
      ? candidateAfter
      : undefined
  const section = route.segments?.find((part) => part.start <= progress && part.end > progress)
  const onRoute =
    mode === 'preview' || (state.gps === 'tracking' && !state.offRoute && !state.waitingForStart)
  const currentRoad =
    section && 'name' in section
      ? section.name
      : nextIndex === 0
        ? route.startRoad
        : route.maneuvers[nextIndex - 1]?.road
  const remaining = Math.max(0, route.meters - progress)
  const sample = sampleRoute(route, progress)
  const liveFix = mode === 'live' && state.gps === 'tracking' ? fix : null
  const position = liveFix ?? sample
  const course = bearing(sampleRoute(route, progress - 3), sampleRoute(route, progress + 5))
  const speed = mode === 'live' ? (liveFix?.speed ?? null) : 0
  return {
    ...state,
    position,
    speed,
    fixTimestamp: liveFix?.timestamp ?? null,
    remaining,
    next,
    afterNext,
    currentRoad: onRoute ? currentRoad : undefined,
    laneCount: onRoute ? section?.lanes : undefined,
    speedLimit: onRoute ? section?.speedLimit : undefined,
    seconds: remainingSeconds(route, progress),
    nextDistance: Math.max(0, next.at - progress),
    heading: liveFix?.speed === 0 ? course : (liveFix?.heading ?? course),
  }
}

export class Navigator {
  options: NavigationOptions
  private state: State | null = null
  private listeners = new Set<() => void>()
  private stopWatch?: () => void
  private timeout?: ReturnType<typeof setTimeout>
  private request?: AbortController
  private generation = 0
  private misses = 0
  private attempts = 0
  private lastRecalculation = -Infinity
  private firstFix = true
  private cues = new Set<string>()

  constructor(options: NavigationOptions) {
    this.options = options
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  snapshot = () => this.state

  private setState(state: State | null) {
    this.state = state
    this.listeners.forEach((listener) => listener())
  }

  private update(fields: Partial<State>) {
    if (this.state) this.setState({ ...this.state, ...fields })
  }

  private cancelRouteRequest() {
    this.request?.abort()
    this.request = undefined
  }

  dispose = () => {
    this.generation++
    this.stopWatch?.()
    this.stopWatch = undefined
    clearTimeout(this.timeout)
    this.cancelRouteRequest()
    this.firstFix = true
    this.lastRecalculation = -Infinity
    this.misses = 0
    this.attempts = 0
    this.cues.clear()
  }

  preview = (route: Route) => {
    this.dispose()
    this.setState(preview(route))
  }

  stop = () => {
    this.dispose()
    this.setState(null)
  }

  start = () => {
    if (this.state?.mode !== 'preview') return
    this.dispose()
    this.update({ mode: 'live', gps: 'requesting', error: null })
    const token = this.generation
    let lastTimestamp = -Infinity
    const fail = (gps: 'denied' | 'unavailable', error: string) => {
      if (token !== this.generation || !this.state) return
      clearTimeout(this.timeout)
      this.cancelRouteRequest()
      if (gps === 'denied') {
        this.dispose()
        this.update({ ...preview(this.state.route), gps, error })
      } else if (this.state.gps !== 'outside') {
        this.update({ gps, error, rerouting: false, fix: null })
      }
    }
    try {
      const stopWatch = watchLocation(
        this.options.highAccuracy,
        (fix) => {
          if (token !== this.generation) return
          if (!Number.isFinite(fix.timestamp) || fix.timestamp <= lastTimestamp) return
          if (Date.now() - fix.timestamp > 20_000) {
            fail('unavailable', 'GPS position expired. Waiting for a new position.')
            return
          }
          lastTimestamp = fix.timestamp
          clearTimeout(this.timeout)
          this.timeout = setTimeout(
            () => fail('unavailable', 'GPS signal lost. Waiting for a new position.'),
            20000,
          )
          this.positionChanged(fix)
        },
        fail,
      )
      if (token === this.generation) this.stopWatch = stopWatch
      else stopWatch()
    } catch (error) {
      this.update({ mode: 'preview', gps: 'unavailable', error: (error as Error).message })
    }
  }

  private positionChanged(fix: Fix) {
    if (!this.state) return
    if (!validPoint(fix) || !Number.isFinite(fix.accuracy) || fix.accuracy < 0 || fix.accuracy > 60) {
      if (this.state.gps === 'outside') return
      this.cancelRouteRequest()
      this.update({
        gps: 'inaccurate',
        fix: null,
        error: 'Weak GPS accuracy. Waiting for a better position.',
        rerouting: false,
      })
      return
    }
    // Keep the selected trip and progress while away. Resume on a reliable
    // Malaysian fix without ever sending a foreign position for rerouting.
    if (!inMalaysia(fix)) {
      this.cancelRouteRequest()
      this.misses = 0
      this.update({
        gps: 'outside',
        fix: null,
        waitingForStart: false,
        rerouting: false,
        offRoute: false,
        error: 'GPS guidance paused. Your position is outside Malaysia.',
      })
      return
    }
    const { route, progress, rerouting } = this.state
    const manualStart = this.firstFix && !route.origin.device
    const heading = fix.accuracy <= 20 && (fix.speed ?? 0) > 3 ? (fix.heading ?? undefined) : undefined
    const match = matchPosition(route, fix, this.firstFix && !manualStart ? undefined : progress, heading)
    // A manually planned trip may start in another city. Never overwrite it with
    // a route from the device, even if GPS happens to be on a later leg.
    if (
      manualStart &&
      (distance(fix, route.points[0]) > 100 ||
        match.progress > 150 ||
        match.offset > Math.max(30, fix.accuracy * 1.35))
    ) {
      this.update({
        gps: 'tracking',
        fix,
        waitingForStart: true,
        error: 'Go to the selected start or change your starting point to your current location.',
      })
      return
    }
    const tracking = { gps: 'tracking' as const, fix, waitingForStart: false }
    const reversing =
      !this.firstFix &&
      heading !== undefined &&
      progress - match.progress > Math.max(20, fix.accuracy * 1.8) &&
      goingBackwards(route, match.progress, heading)
    const diverging =
      !this.firstFix &&
      heading !== undefined &&
      (fix.speed ?? 0) > 4 &&
      match.offset > 20 &&
      match.alignment < 0.35
    const offThreshold = Math.max(26, fix.accuracy * 1.25)
    if (reversing || diverging || match.offset > offThreshold) {
      this.misses++
      const due = this.attempts < 10 && performance.now() - this.lastRecalculation >= 5_000
      const shouldRoute = !rerouting && due && (this.misses >= 2 || match.offset > 85)
      this.update({
        ...tracking,
        offRoute: true,
        error: !due && !rerouting ? this.state.error : null,
      })
      if (shouldRoute) void this.recalculate(fix)
      return
    }
    this.cancelRouteRequest()
    this.misses = 0
    this.attempts = 0
    const remaining = route.meters - match.progress
    const arrived =
      remaining <= 18 && fix.accuracy <= 30 && distance(fix, route.points[route.points.length - 1]) <= 22
    const matched =
      this.firstFix || progress - match.progress > 25 ? match.progress : Math.max(progress, match.progress)
    this.firstFix = false
    this.advance(arrived ? route.meters : Math.min(route.meters - 0.01, matched), {
      ...tracking,
      rerouting: false,
      offRoute: false,
      error: null,
    })
  }

  private async recalculate(fix: Fix) {
    if (!this.state) return
    const request = new AbortController()
    this.request = request
    this.lastRecalculation = performance.now()
    this.attempts++
    this.update({ rerouting: true, error: null })
    this.options.onCue('recalculating', 'Recalculating route.')
    try {
      const movingHeading =
        fix.accuracy <= 25 && (fix.speed ?? 0) > 2.5 && fix.heading != null ? fix.heading : undefined
      const route = await calculateRoute(
        { lat: fix.lat, lon: fix.lon, name: 'Current location', device: true },
        this.state.route.destination,
        this.options.preferences,
        request.signal,
        movingHeading,
      )
      if (request.signal.aborted) return
      this.request = undefined
      this.cues.clear()
      this.firstFix = true
      this.misses = 0
      this.update({
        route,
        progress: 0,
        offRoute: false,
        rerouting: false,
        error: null,
      })
      this.positionChanged(this.state.fix ?? fix)
    } catch (error) {
      if (request.signal.aborted) return
      this.request = undefined
      const detail = this.attempts >= 10 ? ' Automatic retries paused. Restart navigation to retry.' : ''
      this.update({ rerouting: false, error: (error as Error).message + detail })
    }
  }

  private advance(progress: number, fields: Partial<State>) {
    if (!this.state) return
    const { route } = this.state
    if (progress >= route.meters) {
      this.dispose()
      this.update({ ...fields, progress: route.meters, mode: 'arrived', gps: 'idle', rerouting: false })
      this.options.onCue('arrived', route.maneuvers[route.maneuvers.length - 1].instruction)
      return
    }
    this.update({ ...fields, progress })
    const { next, nextDistance } = guidance(this.state)
    this.announce(next, nextDistance)
  }

  private announce(step: Maneuver, meters: number) {
    const key = String(step.at)
    if (step.event === 'arrived') {
      if (meters <= 150 && !this.cues.has(key)) {
        this.cues.add(key)
        this.options.onCue('approaching', 'Approaching your destination.')
      }
      return
    }
    if (this.cues.has(key)) return
    const speed = Math.min(40, this.state?.fix?.speed ?? 0)
    if (meters <= Math.max(85, speed * 6.5)) {
      this.cues.add(key)
      this.options.onCue(step.event, step.instruction)
    } else if (meters <= Math.max(300, speed * 20) && !this.cues.has(key + '-ahead')) {
      this.cues.add(key + '-ahead')
      this.options.onCue('junction', 'Ahead. ' + step.instruction)
    }
  }
}
