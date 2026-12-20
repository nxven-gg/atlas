import type { Lane, Maneuver, Place, Point, RoadSegment, Route, VoiceEvent } from '../types'
import { cumulativeDistances, validPoint } from './geo'
import { estimateTolls, routeVia } from './tolls'

export type RawLane = { directions: number; active?: number; valid?: number }
type Sign = { text: string }
export type Instruction = {
  type: number
  begin_shape_index: number
  end_shape_index: number
  time: number
  instruction: string
  street_names?: string[]
  begin_street_names?: string[]
  roundabout_exit_count?: number
  sign?: { exit_number_elements?: Sign[]; exit_toward_elements?: Sign[] }
  lanes?: RawLane[]
  laneStartIndex?: number
  lanePreviewIndex?: number
  toll?: boolean
}
type Trip = {
  legs: { shape: string; maneuvers: Instruction[] }[]
  summary: { time: number; has_toll?: boolean }
}

const brokenRoute = 'Routing returned an incomplete path. Please choose another route.'

export function decodePolyline(encoded: string): Point[] {
  const points: Point[] = []
  let index = 0
  let lat = 0
  let lon = 0

  function delta() {
    let value = 0
    for (let shift = 0; shift <= 30 && index < encoded.length; shift += 5) {
      const chunk = encoded.charCodeAt(index++) - 63
      if (chunk < 0 || chunk > 63) throw new Error(brokenRoute)
      value += (chunk & 31) * 2 ** shift
      if (chunk < 32) return value % 2 ? -(value + 1) / 2 : value / 2
    }
    throw new Error(brokenRoute)
  }

  while (index < encoded.length) {
    lat += delta()
    lon += delta()
    const point = { lat: lat / 1e6, lon: lon / 1e6 }
    if (!validPoint(point)) throw new Error(brokenRoute)
    points.push(point)
  }
  return points
}

const directions = [
  'straight',
  'sharp-left',
  'left',
  'slight-left',
  'slight-right',
  'right',
  'sharp-right',
  'uturn',
  'merge-left',
  'merge-right',
]

export function lanesFor(lanes: RawLane[] | undefined, event: VoiceEvent): Lane[] | undefined {
  if (!Array.isArray(lanes) || !lanes.length || !lanes.every((lane) => Number.isInteger(lane?.directions)))
    return
  // Valhalla sends left-to-right masks in the direction of travel, also in Malaysia.
  // Never promote an arrow merely because it is on the expected side of the road.
  const allowed = event === 'right' ? 32 | 64 | 128 : event === 'left' ? 4 | 8 | 16 :
    event === 'uturn' ? 256 : 0
  const decoded = lanes.map((lane) => {
    const matches = (mask = 0) => !!mask && (!allowed || !!(allowed & mask & lane.directions))
    const recommended = matches(lane.active)
    return {
      directions: directions.filter((_, i) => Boolean(lane.directions & (2 << i))),
      valid: recommended || matches(lane.valid),
      recommended,
    }
  })
  return decoded.some(lane => lane.valid) ? decoded : undefined
}

const maneuvers: Record<number, [VoiceEvent, Maneuver['side']?]> = {
  9: ['keep-right', 'right'],
  10: ['right', 'right'],
  11: ['right', 'right'],
  12: ['uturn', 'right'],
  13: ['uturn', 'left'],
  14: ['left', 'left'],
  15: ['left', 'left'],
  16: ['keep-left', 'left'],
  17: ['enter-highway'],
  18: ['enter-highway', 'right'],
  19: ['enter-highway', 'left'],
  20: ['exit-highway', 'right'],
  21: ['exit-highway', 'left'],
  23: ['keep-right', 'right'],
  24: ['keep-left', 'left'],
  25: ['change-lane'],
  26: ['junction'],
  27: ['junction'],
  28: ['junction'],
  29: ['junction'],
  37: ['change-lane', 'right'],
  38: ['change-lane', 'left'],
}

function routeTimes(steps: Instruction[], distances: number[], seconds: number) {
  const times = [0]
  let elapsed = 0
  for (const step of steps) {
    const start = step.begin_shape_index
    const end = step.end_shape_index
    if (
      start !== times.length - 1 ||
      !Number.isInteger(end) ||
      end < start ||
      end >= distances.length ||
      !Number.isFinite(step.time) ||
      step.time < 0
    )
      return
    const length = distances[end] - distances[start]
    for (let i = start + 1; i <= end; i++) {
      const fraction = length ? (distances[i] - distances[start]) / length : 1
      times.push(elapsed + fraction * step.time)
    }
    elapsed += step.time
  }
  if (times.length !== distances.length || elapsed <= 0) return
  return times.map((t) => (t * seconds) / elapsed)
}

export function parseTrip(data: unknown, origin: Place, destination: Place): Route {
  const trip = (data as { trip?: Trip })?.trip
  const leg = trip?.legs?.[0]
  if (
    !trip ||
    !leg ||
    trip.legs.length !== 1 ||
    typeof leg.shape !== 'string' ||
    !Array.isArray(leg.maneuvers) ||
    !leg.maneuvers.length ||
    !Number.isFinite(trip.summary?.time) ||
    trip.summary.time < 0
  )
    throw new Error(brokenRoute)

  const points = decodePolyline(leg.shape)
  const distances = cumulativeDistances(points)
  const meters = distances[distances.length - 1]
  if (meters < 1) throw new Error('These places share a road access point. Try a different destination.')

  const steps: Maneuver[] = []
  const segments: RoadSegment[] = []
  const startRoad = leg.maneuvers[0]?.street_names?.[0] || leg.maneuvers[0]?.begin_street_names?.[0]
  let lastAt = 0
  for (const item of leg.maneuvers) {
    const at = distances[item?.begin_shape_index]
    if (!Number.isFinite(at) || at < lastAt || !Number.isInteger(item.type)) throw new Error(brokenRoute)
    const arrival = item.type >= 4 && item.type <= 6
    if (item.type < 4 || arrival || at >= meters) continue
    if (typeof item.instruction !== 'string' || !item.instruction.trim()) throw new Error(brokenRoute)
    const [event, side] = maneuvers[item.type] ?? ['straight']
    const road =
      item.street_names?.[0] || item.begin_street_names?.[0] || item.sign?.exit_toward_elements?.[0]?.text
    const lanes = lanesFor(item.lanes, event)
    const laneStart = lanes ? Math.max(lastAt, at - 120,
      item.laneStartIndex == null ? at - 65 : distances[item.laneStartIndex] ?? at) : undefined
    steps.push({
      at,
      instruction: item.instruction,
      road,
      roundabout: item.type === 26 ? 'enter' : item.type === 27 ? 'exit' : undefined,
      roundaboutExit: item.roundabout_exit_count || undefined,
      event,
      side,
      lanes,
      laneStart,
      lanePreviewStart: laneStart == null || item.lanePreviewIndex == null ? laneStart :
        Math.max(lastAt, at - 100, distances[item.lanePreviewIndex] ?? laneStart),
      // Slight turns (9/16) share the keep voice cue but do not imply a split.
      fork: item.type === 23 || item.type === 24,
      exit: item.sign?.exit_number_elements?.[0]?.text,
      toll: item.toll || undefined,
    })
    // Lane counts at a junction describe the approach only.
    if (lanes && laneStart != null && at > laneStart)
      segments.push({ start: laneStart, end: at, lanes: lanes.length })
    lastAt = at
  }
  const arrival = leg.maneuvers.find((item) => item.type >= 4 && item.type <= 6)
  if (!arrival || distances[arrival.begin_shape_index] !== meters) throw new Error(brokenRoute)
  steps.push({
    at: meters,
    instruction: arrival.instruction || 'You have reached your destination.',
    event: 'arrived',
    side: arrival.type === 5 ? 'right' : arrival.type === 6 ? 'left' : undefined,
    road: destination.name,
  })
  const seconds = trip.summary.time
  const times = routeTimes(leg.maneuvers, distances, seconds)
  const hasToll = Boolean(trip.summary.has_toll || leg.maneuvers.some((m) => m.toll))
  const route: Route = {
    origin,
    startRoad,
    destination,
    points,
    distances,
    times,
    meters,
    seconds,
    maneuvers: steps,
    segments,
    hasToll,
  }
  route.toll = estimateTolls(route)
  route.via = routeVia(route)
  return route
}

export function parseTrips(data: unknown, origin: Place, destination: Place): Route[] {
  const routes: Route[] = [parseTrip(data, origin, destination)]
  const alternates = (data as { alternates?: unknown[] })?.alternates
  if (Array.isArray(alternates)) {
    for (const alt of alternates) {
      try {
        routes.push(parseTrip(alt, origin, destination))
      } catch {
        /* ignore malformed alternate */
      }
    }
  }
  return routes
}
