import { PbfReader, PbfWriter } from 'pbf'
import type { Place, Point, RoadSegment, Route, RoutePreferences } from '../types'
import { estimateTolls, routeVia } from './tolls'
import { parseTrip, type Instruction, type RawLane } from './valhalla'

// Wire numbers follow https://github.com/valhalla/valhalla/tree/master/proto/descriptors.
// Select both the Trip graph and Directions in a single route response.
const auto = 10

type RouteLocation = Point & { heading?: number }

function writeLocation(point: RouteLocation, location: PbfWriter) {
  location.writeMessage(
    1,
    (coordinates, ll) => {
      ll.writeDoubleField(1, coordinates.lat)
      ll.writeDoubleField(2, coordinates.lon)
    },
    point,
  )
  if (point.heading !== undefined && Number.isFinite(point.heading)) {
    location.writeVarintField(3, Math.round(((point.heading % 360) + 360) % 360) % 360)
    location.writeVarintField(14, 45) // heading_tolerance (degrees)
  }
}

function writePreferences(prefs: RoutePreferences, entry: PbfWriter) {
  entry.writeVarintField(1, auto)
  entry.writeMessage(
    2,
    (_, costing) => {
      costing.writeVarintField(2, auto)
      costing.writeMessage(
        1,
        (_, options) => {
          if (prefs.avoidHighways) options.writeFloatField(13, 0)
          if (prefs.avoidTolls) options.writeFloatField(14, 0)
        },
        null,
      )
    },
    null,
  )
}

export function encodeRoute(
  origin: Point,
  destination: Point,
  prefs: RoutePreferences,
  options?: { heading?: number; alternates?: number },
) {
  const api = new PbfWriter()
  api.writeMessage(
    1,
    (_, opts) => {
      opts.writeStringField(2, 'en-US')
      opts.writeVarintField(4, 3) // Format.pbf
      opts.writeVarintField(12, auto)
      if (prefs.avoidHighways || prefs.avoidTolls) opts.writeMessage(13, writePreferences, prefs)
      opts.writeMessage(14, writeLocation, options?.heading !== undefined ? { ...origin, heading: options.heading } : origin)
      opts.writeMessage(14, writeLocation, destination)
      if (options?.alternates && options.alternates > 0) opts.writeVarintField(39, options.alternates)
      opts.writeMessage(
        52,
        (_, fields) => {
          fields.writeBooleanField(2, true)
          fields.writeBooleanField(3, true)
        },
        null,
      )
      opts.writeBooleanField(60, true)
    },
    null,
  )
  return api.finish().slice()
}

type Edge = RoadSegment & { arrows: RawLane[]; crossesBorder?: boolean }
type Direction = Instruction & { firstEdge: number }

function message(parent: PbfReader) {
  return new PbfReader(parent.readBytes())
}

function field(message: PbfReader, number: number) {
  let tag
  while ((tag = message.nextField())) {
    if (tag === number) return true
  }
  return false
}

function allFirstLegs(section: PbfReader) {
  const legs: PbfReader[] = []
  let tag
  while ((tag = section.nextField())) {
    if (tag === 1) {
      const route = message(section)
      if (field(route, 1)) legs.push(message(route))
    }
  }
  return legs
}

function label(parent: PbfReader) {
  const text = message(parent)
  return field(text, 1) ? text.readString() : ''
}

function turnLane(lane: PbfReader): RawLane {
  let directions = 0
  let state = 0
  let active = 0
  let tag
  while ((tag = lane.nextField())) {
    if (tag === 1) directions = lane.readVarint()
    if (tag === 2) state = lane.readVarint()
    if (tag === 3) active = lane.readVarint()
  }
  if (state === 2) return { directions, active: active || directions }
  if (state === 1) return { directions, valid: active || directions }
  return { directions }
}

function readEdge(edge: PbfReader): Edge {
  const result: Edge = { start: 0, end: 0, arrows: [] }
  let tag
  while ((tag = edge.nextField())) {
    if (tag === 1 && !result.name) result.name = label(edge)
    if (tag === 7) result.start = edge.readVarint()
    if (tag === 8) result.end = edge.readVarint()
    if (tag === 11) result.toll = edge.readBoolean()
    if (tag === 13) result.tunnel = edge.readBoolean()
    if (tag === 14) result.bridge = edge.readBoolean()
    if (tag === 31) result.lanes = edge.readVarint() || undefined
    if (tag === 36) {
      const limit = edge.readVarint()
      if (limit > 0 && limit < 255) result.speedLimit = limit
    }
    if (tag === 42) result.arrows.push(turnLane(message(edge)))
    if (tag === 58) result.crossesBorder = edge.readBoolean()
  }
  return result
}

// TripLeg.IntersectingEdge describes roads other than the two route edges.
// Heading zero (north) is a protobuf default and may be absent on the wire.
function intersectingHeading(edge: PbfReader) {
  let heading = 0, driveability = 0, use = 0, tag
  while ((tag = edge.nextField())) {
    if (tag === 1) heading = edge.readVarint()
    if (tag === 4) driveability = edge.readVarint()
    if (tag === 7) use = edge.readVarint()
  }
  // Include incoming one-way streets too. Only the planned path is highlighted.
  return driveability && use <= 12 && heading < 360 ? heading : undefined
}

function readDirection(step: PbfReader): Direction {
  const result: Direction = {
    type: 0,
    instruction: '',
    time: 0,
    begin_shape_index: 0,
    end_shape_index: 0,
    firstEdge: 0,
  }
  let tag
  while ((tag = step.nextField())) {
    if (tag === 1) result.type = step.readVarint()
    if (tag === 2) result.instruction = step.readString()
    if (tag === 3 && !result.street_names) result.street_names = [label(step)]
    if (tag === 5) result.time = step.readDouble()
    if (tag === 8) result.begin_shape_index = step.readVarint()
    if (tag === 9) result.end_shape_index = step.readVarint()
    if (tag === 15 && !result.begin_street_names) result.begin_street_names = [label(step)]
    if (tag === 16) {
      const sign = message(step)
      if (field(sign, 1)) result.sign = { exit_number_elements: [{ text: label(sign) }] }
    }
    if (tag === 17) result.roundabout_exit_count = step.readVarint()
    if (tag === 29) result.firstEdge = step.readVarint()
  }
  return result
}

function roadSections(edges: Edge[], distances: number[]) {
  const segments: RoadSegment[] = []
  for (const edge of edges) {
    const start = distances[edge.start]
    const end = distances[edge.end]
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) continue
    const { name, tunnel, bridge, toll, speedLimit } = edge
    const lanes = edge.lanes ?? (edge.arrows.length || undefined)
    const previous = segments.at(-1)
    if (
      previous &&
      previous.end === start &&
      previous.name === name &&
      previous.lanes === lanes &&
      previous.bridge === bridge &&
      previous.tunnel === tunnel &&
      previous.toll === toll &&
      previous.speedLimit === speedLimit
    ) {
      previous.end = end
    } else {
      segments.push({ start, end, name, lanes, speedLimit, tunnel, bridge, toll })
    }
  }
  return segments
}

// One approach can be split into short graph edges at driveways. Only paint
// confirmed markings. Preview the upcoming choice on the same continuous road.
export function laneApproach(edges: Edge[], index: number, signals: Set<number>) {
  const approach = edges[index]
  let first = index
  let marked = index
  const matches = (edge: Edge) => edge.arrows.length === approach.arrows.length &&
    edge.arrows.every((lane, i) => {
      const other = approach.arrows[i]
      return lane.directions === other.directions && lane.active === other.active && lane.valid === other.valid
    })
  while (first > 0) {
    const previous = edges[first-1]
    if (previous.end !== edges[first].start || signals.has(previous.end) ||
        previous.name !== approach.name || previous.lanes !== approach.lanes ||
        previous.tunnel !== approach.tunnel || previous.bridge !== approach.bridge) break
    if (previous.arrows.length) {
      if (!matches(previous)) break
      if (first === marked) marked--
    } else if (!approach.name || !approach.lanes) break
    first--
  }
  return { laneStartIndex: edges[marked].start, lanePreviewIndex: edges[first].start }
}

function buildBinaryRoute(trip: PbfReader, leg: PbfReader, origin: Place, destination: Place): Route {
  const edges: Edge[] = []
  const maneuvers: Direction[] = []
  const admins: string[] = []
  const visited = new Set<number>()
  const intersections = new Map<number, Set<number>>()
  const signalIndices = new Set<number>()
  let shape = ''
  let time = 0
  let part
  while ((part = trip.nextField())) {
    if (part === 6) {
      const node = message(trip)
      const incoming = edges.at(-1)
      let index = 0
      let key
      while ((key = node.nextField())) {
        if (key === 1) edges.push(readEdge(message(node)))
        if (key === 2 && incoming) {
          const heading = intersectingHeading(message(node))
          if (heading !== undefined) {
            const headings = intersections.get(incoming.end) ?? new Set<number>()
            headings.add(heading)
            intersections.set(incoming.end, headings)
          }
        }
        if (key === 3) index = node.readVarint()
        if (key === 21 && node.readBoolean() && incoming) signalIndices.add(incoming.end)
      }
      visited.add(index)
    }
    if (part === 7) {
      const admin = message(trip)
      admins.push(field(admin, 1) ? admin.readString().toUpperCase() : '')
    }
  }
  while ((part = leg.nextField())) {
    if (part === 5) {
      const summary = message(leg)
      if (field(summary, 2)) time = summary.readDouble()
    }
    if (part === 6) maneuvers.push(readDirection(message(leg)))
    if (part === 7) shape = leg.readString()
  }
  if (!edges.length || !maneuvers.length) throw new Error('Missing road segments')
  for (const step of maneuvers) {
    const approach = edges[step.firstEdge - 1]
    if (approach?.end === step.begin_shape_index && approach.arrows.length &&
        (!approach.lanes || approach.lanes === approach.arrows.length)) {
      step.lanes = approach.arrows
      Object.assign(step, laneApproach(edges, step.firstEdge - 1, signalIndices))
    }
  }
  const hasToll = edges.some((edge) => edge.toll)
  const route = parseTrip({ trip: { legs: [{ maneuvers, shape }], summary: { time, has_toll: hasToll } } }, origin, destination)
  // Resolve the leg's per-node admin indices once the full admin table is available.
  route.countries = [...new Set(Array.from(visited, (index) => admins[index]).filter(Boolean))]
  route.crossesBorder = edges.some((edge) => edge.crossesBorder)
  route.signals = Array.from(signalIndices, i => route.distances[i]).filter(Number.isFinite)
  route.junctions = Array.from(intersections, ([i, headings]) => ({
    at: route.distances[i], headings: [...headings],
  })).filter(({ at }) => at > 0 && at < route.meters)
  const sections = roadSections(edges, route.distances)
  if (sections.length) route.segments = sections
  route.hasToll = hasToll
  route.toll = estimateTolls(route)
  route.via = routeVia(route)
  return route
}

export function parseBinaryTrips(body: Uint8Array, origin: Place, destination: Place): Route[] {
  const api = new PbfReader(body)
  let tripLegs: PbfReader[] = []
  let dirLegs: PbfReader[] = []
  let tag
  while ((tag = api.nextField())) {
    if (tag === 2) tripLegs = allFirstLegs(message(api))
    if (tag === 3) dirLegs = allFirstLegs(message(api))
  }
  if (!tripLegs.length || !dirLegs.length) throw new Error('Missing road segments')
  const count = Math.min(tripLegs.length, dirLegs.length)
  const routes: Route[] = []
  for (let i = 0; i < count; i++) {
    try {
      routes.push(buildBinaryRoute(tripLegs[i], dirLegs[i], origin, destination))
    } catch (error) {
      if (i === 0) throw error
    }
  }
  return routes
}

export function parseBinaryTrip(body: Uint8Array, origin: Place, destination: Place) {
  return parseBinaryTrips(body, origin, destination)[0]
}
