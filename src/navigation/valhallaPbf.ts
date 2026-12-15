import { PbfReader, PbfWriter } from 'pbf'
import type { Place, Point, RoadSegment, RoutePreferences } from '../types'
import { parseTrip, type Instruction, type RawLane } from './valhalla'

// Wire numbers follow https://github.com/valhalla/valhalla/tree/master/proto/descriptors.
// Select both the Trip graph and Directions in a single route response.
const auto = 10

function writeLocation(point: Point, location: PbfWriter) {
  location.writeMessage(
    1,
    (coordinates, ll) => {
      ll.writeDoubleField(1, coordinates.lat)
      ll.writeDoubleField(2, coordinates.lon)
    },
    point,
  )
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

export function encodeRoute(origin: Point, destination: Point, prefs: RoutePreferences) {
  const api = new PbfWriter()
  api.writeMessage(
    1,
    (_, options) => {
      options.writeStringField(2, 'en-US')
      options.writeVarintField(4, 3) // Format.pbf
      options.writeVarintField(12, auto)
      if (prefs.avoidHighways || prefs.avoidTolls) options.writeMessage(13, writePreferences, prefs)
      options.writeMessage(14, writeLocation, origin)
      options.writeMessage(14, writeLocation, destination)
      options.writeMessage(
        52,
        (_, fields) => {
          fields.writeBooleanField(2, true)
          fields.writeBooleanField(3, true)
        },
        null,
      )
      options.writeBooleanField(60, true)
    },
    null,
  )
  return api.finish().slice()
}

type Edge = RoadSegment & { arrows: RawLane[] }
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

function firstLeg(section: PbfReader) {
  if (!field(section, 1)) throw new Error('Missing route')
  const route = message(section)
  if (!field(route, 1)) throw new Error('Missing route leg')
  return message(route)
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
  if (state === 2) return { directions, active }
  if (state === 1) return { directions, valid: active }
  return { directions }
}

function readEdge(edge: PbfReader): Edge {
  const result: Edge = { start: 0, end: 0, arrows: [] }
  let tag
  while ((tag = edge.nextField())) {
    if (tag === 1 && !result.name) result.name = label(edge)
    if (tag === 7) result.start = edge.readVarint()
    if (tag === 8) result.end = edge.readVarint()
    if (tag === 13) result.tunnel = edge.readBoolean()
    if (tag === 14) result.bridge = edge.readBoolean()
    if (tag === 31) result.lanes = edge.readVarint() || undefined
    if (tag === 36) {
      const limit = edge.readVarint()
      if (limit > 0 && limit < 255) result.speedLimit = limit
    }
    if (tag === 42) result.arrows.push(turnLane(message(edge)))
  }
  return result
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
    const { name, tunnel, bridge, speedLimit } = edge
    const lanes = edge.arrows.length > 1 ? edge.arrows.length : edge.lanes
    const previous = segments.at(-1)
    if (
      previous &&
      previous.end === start &&
      previous.name === name &&
      previous.lanes === lanes &&
      previous.bridge === bridge &&
      previous.tunnel === tunnel &&
      previous.speedLimit === speedLimit
    ) {
      previous.end = end
    } else {
      segments.push({ start, end, name, lanes, speedLimit, tunnel, bridge })
    }
  }
  return segments
}

export function parseBinaryTrip(body: Uint8Array, origin: Place, destination: Place) {
  const api = new PbfReader(body)
  const edges: Edge[] = []
  const maneuvers: Direction[] = []
  let shape = ''
  let time = 0
  let tag
  while ((tag = api.nextField())) {
    if (tag === 2) {
      const trip = firstLeg(message(api))
      while (field(trip, 6)) {
        const node = message(trip)
        if (field(node, 1)) edges.push(readEdge(message(node)))
      }
    }
    if (tag === 3) {
      const leg = firstLeg(message(api))
      let part
      while ((part = leg.nextField())) {
        if (part === 5) {
          const summary = message(leg)
          if (field(summary, 2)) time = summary.readDouble()
        }
        if (part === 6) maneuvers.push(readDirection(message(leg)))
        if (part === 7) shape = leg.readString()
      }
    }
  }
  if (!edges.length || !maneuvers.length) throw new Error('Missing road segments')
  for (const step of maneuvers) {
    const approach = edges[step.firstEdge - 1]
    if (approach?.end === step.begin_shape_index && approach.arrows.length > 1) {
      step.lanes = approach.arrows
    }
  }
  const trip = { legs: [{ maneuvers, shape }], summary: { time } }
  const route = parseTrip({ trip }, origin, destination)
  const sections = roadSections(edges, route.distances)
  if (sections.length) route.segments = sections
  return route
}
