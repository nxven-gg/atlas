import type { Maneuver, Route, RoutePreferences, VoiceEvent } from '../types'
import { bearing, distance, matchPosition, remainingSeconds, sampleRoute, validPoint } from './geo'
import { locate, watchLocation, type Fix, type GpsState } from './geolocation'
import { inMalaysia } from './malaysia'
import { calculateRoute } from './providers'
import { observeSlowdown, type Slowdown } from './slowdown'
import { displayProgress, routeCourse, travelFix } from './motion'

export type TripRecord = {
  started: number
  seconds: number
  meters: number
  delay: number
  toll?: number
  from: string
  to: string
  completed: boolean
}

export type NavigationOptions = {
  sharedStart?: boolean
  onTrip?: (record: TripRecord) => void
  preferences: RoutePreferences
  highAccuracy: boolean
  onCue: (event: VoiceEvent, instruction: string) => void
}
type State = {
  route: Route
  mode: 'preview' | 'live' | 'arrived'
  waitingForStart: boolean
  joiningStart: boolean
  progress: number
  slowdown?: Slowdown
  timeLost: number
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
    joiningStart: false,
    progress: 0,
    timeLost: 0,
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
    mode === 'preview' || (state.gps === 'tracking' && !state.offRoute && !state.waitingForStart && !state.joiningStart)
  const currentRoad =
    section && 'name' in section
      ? section.name
      : nextIndex === 0
        ? route.startRoad
        : route.maneuvers[nextIndex - 1]?.road
  const remaining = Math.max(0, route.meters - progress)
  const sample = sampleRoute(route, progress)
  const liveFix = mode === 'live' && state.gps === 'tracking' ? fix : null
  const position = onRoute ? sample : liveFix ?? sample
  const course = routeCourse(route, progress)
  const speed = mode === 'live' ? (liveFix?.speed ?? null) : 0
  const fixTimestamp = onRoute && liveFix && liveFix.accuracy <= 25 ? liveFix.timestamp : null
  const motion = { progress, fixTimestamp, speed, nextManeuverAt: next.at }
  const nextSignal = onRoute ? route.signals?.find(at =>
    at >= progress && at <= Math.min(next.at + 15, progress + 250)) : undefined
  return {
    ...state,
    position,
    startDistance: state.joiningStart && liveFix ? distance(liveFix, route.points[0]) : undefined,
    speed,
    fixTimestamp,
    motion,
    nextSignal,
    slowdown: onRoute && liveFix && state.slowdown?.lost ? state.slowdown : undefined,
    remaining,
    next,
    afterNext,
    currentRoad: onRoute ? currentRoad : undefined,
    laneCount: onRoute ? section?.lanes : undefined,
    speedLimit: onRoute ? section?.speedLimit : undefined,
    seconds: remainingSeconds(route, progress),
    nextDistance: Math.max(0, next.at - progress),
    heading: liveFix?.heading ?? course,
  }
}

export class Navigator {
  options: NavigationOptions
  private state: State | null = null
  private listeners = new Set<() => void>()
  private stopWatch?: () => void
  private timeout?: ReturnType<typeof setTimeout>
  private refresh?: ReturnType<typeof setTimeout>
  private retryTimer?: ReturnType<typeof setTimeout>
  private request?: AbortController
  private generation = 0
  private misses = 0
  private attempts = 0
  private lastRecalculation = -Infinity
  private firstFix = true
  private journey?: { started: number; from: string; meters: number; last: number; toll?: number }

  private finishJourney(completed: boolean) {
    const journey = this.journey
    const state = this.state
    this.journey = undefined
    if (!state || !journey || journey.meters < 1) return
    this.options.onTrip?.({
      started: journey.started, from: journey.from,
      seconds: Math.max(1, Math.round((Date.now() - journey.started) / 1000)),
      meters: journey.meters, delay: state.timeLost, toll: journey.toll,
      to: state.route.following?.at(-1)?.destination.name ?? state.route.destination.name,
      completed,
    })
  }
  private cues = new Set<string>()

  constructor(options: NavigationOptions) {
    this.options = options
  }

  continueTrip = () => {
    if (this.state?.mode !== 'arrived') return
    const [next, ...following] = this.state.route.following ?? []
    if (!next) return
    const timeLost = this.state.timeLost
    if (this.journey) this.journey.last = 0
    this.setState({ ...preview({ ...next, following }), timeLost })
    this.start()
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
    clearTimeout(this.retryTimer)
    this.retryTimer = undefined
    this.request?.abort()
    this.request = undefined
  }

  dispose = () => {
    this.generation++
    this.stopWatch?.()
    this.stopWatch = undefined
    clearTimeout(this.timeout)
    clearTimeout(this.refresh)
    globalThis.removeEventListener?.('online', this.retryRoute)
    globalThis.removeEventListener?.('offline', this.disconnected)
    this.cancelRouteRequest()
    this.firstFix = true
    this.lastRecalculation = -Infinity
    this.misses = 0
    this.attempts = 0
    this.cues.clear()
  }

  preview = (route: Route) => {
    this.finishJourney(false)
    this.dispose()
    this.setState(preview(route))
  }

  stop = () => {
    this.finishJourney(false)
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
      clearTimeout(this.refresh)
      this.cancelRouteRequest()
      if (gps === 'denied') {
        this.dispose()
        this.update({ ...preview(this.state.route), gps, error })
      } else if (this.state.gps !== 'outside') {
        this.update({ gps, error, rerouting: false, fix: null })
      }
    }
    const receive = (fix: Fix) => {
      if (token !== this.generation || !Number.isFinite(fix.timestamp) || fix.timestamp <= lastTimestamp) return
      const age = Math.max(0, Date.now() - fix.timestamp)
      if (age >= 20_000) {
        fail('unavailable', 'GPS position expired. Waiting for a new position.')
        return
      }
      lastTimestamp = fix.timestamp
      clearTimeout(this.timeout)
      clearTimeout(this.refresh)
      this.timeout = setTimeout(
        () => fail('unavailable', 'GPS signal lost. Waiting for a new position.'),
        20_000 - age,
      )
      this.positionChanged(travelFix(fix, this.state?.fix ?? null))
      // A stationary browser may stop sending watchPosition events. Ask for a
      // fresh position before the old one expires. Never invent a new timestamp.
      if (token === this.generation && this.state?.gps === 'tracking' && (fix.speed ?? 0) < 1.5) {
        this.refresh = setTimeout(() => {
          void locate(this.options.highAccuracy).then(receive, () => {})
        }, Math.max(1000, 12_000 - age))
      }
    }
    try {
      globalThis.addEventListener?.('online', this.retryRoute)
      globalThis.addEventListener?.('offline', this.disconnected)
      const stopWatch = watchLocation(this.options.highAccuracy, receive, fail)
      if (token === this.generation) this.stopWatch = stopWatch
      else stopWatch()
    } catch (error) {
      this.dispose()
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
        joiningStart: false,
        rerouting: false,
        offRoute: false,
        error: 'GPS guidance paused. Your position is outside Malaysia.',
      })
      return
    }
    const { route, progress, rerouting } = this.state
    const manualStart = this.firstFix && !route.origin.device
    const heading = fix.accuracy <= 20 && (fix.speed ?? 0) > 3 ? (fix.heading ?? undefined) : undefined
    const previous = this.firstFix && (!manualStart || this.options.sharedStart) ? undefined : progress
    let match = matchPosition(route, fix, previous, heading)
    // A phone can still report the incoming bearing on the first fix after a corner.
    // Prefer an accurate position on the outgoing arm over a stale heading.
    if (heading != null && fix.accuracy <= 12 && match.offset > Math.max(4, fix.accuracy)) {
      const nearest = matchPosition(route, fix, previous)
      if (nearest.offset < Math.max(3, fix.accuracy * 0.7) && nearest.progress >= progress &&
          nearest.progress - progress < 90 && nearest.offset + 3 < match.offset) {
        match = nearest
        fix = { ...fix, heading: routeCourse(route, match.progress) }
      }
    }
    // Valhalla starts on a drivable edge. A parked phone can be several
    // metres away on an unmapped driveway even with excellent GPS accuracy.
    const offThreshold = Math.max(17, fix.accuracy * 1.35)
    const toStart = distance(fix, route.points[0])
    const originGap = distance(route.origin, route.points[0])
    const atOrigin = distance(fix, route.origin) <= Math.max(12, Math.min(25, fix.accuracy))
    const parkedNearStart = (fix.speed ?? 0) < 1.5 && toStart <= 35
    const approachingStart = this.state.joiningStart && toStart <= Math.max(35, originGap + 8) &&
      (heading === undefined || Math.cos((heading - bearing(fix, route.points[0])) * Math.PI / 180) > 0)
    // Require a closer match once we show the starting road to avoid bouncing
    // between the driving and parking views on successive readings.
    const joining = this.state.joiningStart
    if ((this.firstFix || progress < 5) && match.offset > (joining ? 12 : offThreshold) && toStart <= 120 &&
        (parkedNearStart || approachingStart || (this.firstFix && atOrigin))) {
      this.cancelRouteRequest()
      this.misses = 0
      this.update({
        gps: 'tracking', fix, waitingForStart: false, joiningStart: true,
        rerouting: false, offRoute: false, error: null,
      })
      return
    }
    // A manually planned trip may start in another city. Never overwrite it with
    // a route from the device, even if GPS happens to be on a later leg.
    if (
      manualStart && !(this.options.sharedStart && match.offset <= offThreshold) &&
      (toStart > 100 ||
        match.progress > 150 ||
        match.offset > offThreshold)
    ) {
      this.update({
        gps: 'tracking',
        fix,
        waitingForStart: true,
        joiningStart: false,
        error: 'Go to the selected start or change your starting point to your current location.',
      })
      return
    }
    const tracking = { gps: 'tracking' as const, fix, waitingForStart: false, joiningStart: false }
    const reversing =
      !this.firstFix &&
      heading !== undefined &&
      progress - match.progress > Math.max(20, fix.accuracy * 1.8) &&
      goingBackwards(route, match.progress, heading)
    // Driving straight past a turn projects onto the very end of the incoming
    // segment. Its own heading still matches, so compare the outgoing arm too.
    const atTurn = heading !== undefined && route.maneuvers.some(step =>
      step.event !== 'arrived' && Math.abs(step.at - match.progress) < 3 &&
      Math.cos((heading - routeCourse(route, step.at + 7)) * Math.PI / 180) < 0.35)
    // Catch a missed fork while the through road still runs beside the ramp.
    const decision = route.maneuvers.find(step => step.at >= progress - 55 && step.at <= match.progress &&
      (step.fork || step.event === 'exit-highway' || step.event === 'enter-highway'))
    const missedSplit = decision && !this.firstFix && heading != null && fix.accuracy <= 8 &&
      (fix.speed ?? 0) > 8 && match.progress - decision.at < 65 &&
      match.offset > Math.max(7, fix.accuracy * 1.5) && this.state.fix &&
      match.offset > matchPosition(route, this.state.fix, progress).offset + 1.5 &&
      Math.cos((heading - routeCourse(route, decision.at - 8)) * Math.PI / 180) > 0.985 &&
      Math.cos((heading - routeCourse(route, match.progress + 5)) * Math.PI / 180) < 0.955
    const diverging =
      !this.firstFix &&
      heading !== undefined &&
      (fix.speed ?? 0) > 4 &&
      match.offset > Math.max(10, fix.accuracy * 1.45) &&
      (match.alignment < 0.35 || atTurn)
    if (missedSplit || reversing || diverging || match.offset > offThreshold) {
      this.misses++
      const previousFix = this.state.fix
      const delta = previousFix ? (fix.timestamp - previousFix.timestamp) / 1000 : 0
      const missedTurn = previousFix && delta > 0.2 && delta < 4 && fix.accuracy <= 10 &&
        previousFix.accuracy <= 12 && distance(previousFix, fix) < delta * 55 &&
        heading !== undefined && Math.cos((bearing(previousFix, fix) - heading) * Math.PI / 180) > 0.8 &&
        (diverging || match.offset > Math.max(20, fix.accuracy * 2.5))
      this.update({
        ...tracking,
        offRoute: true,
        error: this.state.offRoute && this.state.gps === 'tracking' ? this.state.error : null,
      })
      if (!rerouting) this.scheduleRetry(missedSplit || missedTurn || this.misses >= 2 || match.offset > 85 ? 0 : 600)
      return
    }
    this.cancelRouteRequest()
    this.misses = 0
    this.attempts = 0
    this.lastRecalculation = -Infinity
    const remaining = route.meters - match.progress
    const arrived =
      remaining <= 18 && fix.accuracy <= 30 && distance(fix, route.points[route.points.length - 1]) <= 22
    const matched =
      this.firstFix || progress - match.progress > 25 ? match.progress : Math.max(progress, match.progress)
    const continuous = !this.firstFix && !this.state.offRoute && this.state.gps === 'tracking'
    const previousSlowdown = continuous ? this.state.slowdown : undefined
    const slowdown = observeSlowdown(route, matched, fix, previousSlowdown, continuous ? this.state.fix : null)
    const counted = previousSlowdown && previousSlowdown.since === slowdown?.since ? previousSlowdown.lost : 0
    const added = (slowdown?.lost ?? 0) - counted
    this.firstFix = false
    this.advance(arrived ? route.meters : Math.min(route.meters - 0.01, matched), {
      ...tracking,
      slowdown,
      timeLost: this.state.timeLost + added,
      rerouting: false,
      offRoute: false,
      error: null,
    })
  }

  private disconnected = () => {
    if (!this.state?.offRoute || this.state.gps !== 'tracking') return
    this.cancelRouteRequest()
    this.update({ rerouting: false, error: 'Reconnect for a new route.' })
  }

  private scheduleRetry(confirmationMs = 0) {
    if (globalThis.navigator?.onLine === false) return this.disconnected()
    const cooldown = Math.min(30_000, 1500 * 2 ** Math.min(this.attempts, 5))
    const wait = Math.max(confirmationMs, this.lastRecalculation + cooldown - performance.now())
    if (wait <= 0) return this.retryRoute()
    // One deadline per attempt, even if no second GPS callback arrives.
    this.retryTimer ??= setTimeout(this.retryRoute, wait)
  }

  retryRoute = () => {
    clearTimeout(this.retryTimer)
    this.retryTimer = undefined
    const state = this.state
    if (!state || state.mode !== 'live' || state.gps !== 'tracking' || state.rerouting ||
        !state.offRoute || !state.fix || Date.now() - state.fix.timestamp >= 20_000) return
    if (globalThis.navigator?.onLine === false) return this.disconnected()
    void this.recalculate(state.fix)
  }

  private async recalculate(fix: Fix) {
    if (!this.state) return
    const request = new AbortController()
    this.request = request
    this.lastRecalculation = performance.now()
    this.attempts++
    this.update({ rerouting: true, error: null })
    if (this.attempts === 1) this.options.onCue('recalculating', 'Finding a new route.')
    try {
      const movingHeading =
        fix.accuracy <= 25 && (fix.speed ?? 0) > 2.5 && fix.heading != null ? fix.heading : undefined
      const route = await calculateRoute(
        { lat: fix.lat, lon: fix.lon, name: 'Current location', device: true },
        this.state.route.destination,
        this.options.preferences,
        request.signal,
        movingHeading,
        true,
      )
      if (request.signal.aborted) return
      this.request = undefined
      if (this.journey) this.journey.last = 0
      this.cues.clear()
      this.firstFix = true
      this.misses = 0
      this.update({
        route: { ...route, following: this.state.route.following },
        slowdown: undefined,
        progress: 0,
        offRoute: false,
        rerouting: false,
        error: null,
      })
      this.positionChanged(this.state.fix ?? fix)
    } catch (error) {
      if (request.signal.aborted) return
      this.request = undefined
      this.update({ rerouting: false, error: (error as Error).message })
      this.scheduleRetry()
    }
  }

  private advance(progress: number, fields: Partial<State>) {
    if (!this.state) return
    const { route } = this.state
    if (this.options.onTrip) {
      const parts = [route, ...(route.following ?? [])]
      this.journey ??= {
        started: Date.now(), meters: 0, last: progress, from: route.origin.name,
        toll: parts.every(part => part.toll) ? parts.reduce((sum, part) => sum + part.toll!.estimatedRM, 0) : undefined,
      }
      this.journey.meters += Math.max(0, progress - this.journey.last)
      this.journey.last = Math.max(progress, this.journey.last)
    } else this.journey = undefined
    if (progress >= route.meters) {
      this.dispose()
      this.update({ ...fields, progress: route.meters, mode: 'arrived', gps: 'idle', rerouting: false })
      if (!route.following?.length) this.finishJourney(true)
      this.options.onCue('arrived', route.maneuvers[route.maneuvers.length - 1].instruction)
      return
    }
    this.update({ ...fields, progress })
    const { next, motion } = guidance(this.state)
    this.announce(next, Math.max(0, next.at - displayProgress(motion)))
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
    const advance = step.event === 'exit-highway' ? Math.max(800, speed * 35) : Math.max(300, speed * 20)
    if (meters <= Math.max(85, speed * 6.5)) {
      this.cues.add(key)
      this.options.onCue(step.event, step.instruction)
    } else if (meters <= advance && !this.cues.has(key + '-ahead')) {
      this.cues.add(key + '-ahead')
      this.options.onCue('junction', 'Ahead. ' + step.instruction)
    }
  }
}
