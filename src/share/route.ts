import { z } from 'zod'
import type { Route } from '../types'
import { assertDomesticRoute } from '../navigation/domestic'
import { cumulativeDistances } from '../navigation/geo'
import { legs } from '../navigation/itinerary'

const name = z.string().max(600)
const meters = z.number().min(0).max(3_000_000)
const point = z.object({ lat: z.number().min(0).max(9), lon: z.number().min(98).max(121) })
const place = point.extend({ name })
const flag = z.boolean().optional()
const step = z.object({
  at: meters, instruction: z.string().max(2500), road: name.optional(), exit: name.optional(),
  event: z.enum(['left','right','keep-left','keep-right','straight','uturn','enter-highway',
    'exit-highway','change-lane','junction','recalculating','approaching','arrived']),
  side: z.enum(['left','right']).optional(), toll: flag, fork: flag,
  roundabout: z.enum(['enter','exit']).optional(), roundaboutExit: z.number().int().optional(),
})
const part = z.object({
  origin: place, destination: place, points: z.array(point).min(2).max(120000),
  seconds: z.number().min(0).max(604800), maneuvers: z.array(step).min(1).max(5000),
  signals: z.array(meters).optional(), times: z.array(z.number().nonnegative()).optional(),
  startRoad: name.optional(), via: name.optional(), label: name.optional(),
  junctions: z.array(z.object({ at: meters, headings: z.array(z.number()).max(32) })).optional(),
  segments: z.array(z.object({
    start: meters, end: meters, name: name.optional(), toll: flag, bridge: flag, tunnel: flag,
    speedLimit: z.number().positive().lte(254).optional(), layer: z.number().min(-20).max(20).optional(),
    width: z.number().positive().max(150).optional(), lanes: z.number().min(0).max(40).optional(),
  })).optional(),
  toll: z.object({ hasToll: z.boolean(), estimatedRM: z.number().nonnegative(), exact: z.boolean(),
    plazas: z.array(name), highways: z.array(name) }).optional(),
  hasToll: flag, countries: z.array(name).optional(), crossesBorder: flag,
})
const itinerary = z.array(part).min(1).max(40)
const limit = 12 * 1024 * 1024

// The same allowlist strips device flags, API metadata, surrounding map data
// and app-specific state when sending and when receiving a route.
export function packLegs(route: Route) {
  return itinerary.parse(legs(route).map(leg => ({
    ...leg,
    origin: leg.origin.googlePlaceId ? { ...leg.points[0], name: leg.origin.name } : leg.origin,
    destination: leg.destination.googlePlaceId ? { ...leg.points.at(-1), name: leg.destination.name } : leg.destination,
  })))
}

export function unpackLegs(value: unknown): Route {
  const routes = itinerary.parse(value).map(leg => {
    const distances = cumulativeDistances(leg.points)
    const meters = distances.at(-1)!
    const last = leg.maneuvers.at(-1)!
    if (meters < 1 || meters > 3_000_000 || last.event !== 'arrived' || Math.abs(last.at - meters) > 1 ||
        leg.maneuvers.some((m, i) => i > 0 && m.at < leg.maneuvers[i-1].at) ||
        (leg.times && leg.times.length !== distances.length)) throw new Error('Invalid drive')
    last.at = meters
    const route = { ...leg, distances, meters }
    assertDomesticRoute(route)
    return route
  })
  const [first, ...following] = routes
  return following.length ? { ...first, following } : first
}

export async function encodeRoute(route: Route) {
  const data = new Blob([JSON.stringify(packLegs(route))])
  if (data.size > limit) throw new Error('Drive too large')
  const compressed = data.stream().pipeThrough(new CompressionStream('gzip'))
  return new Uint8Array(await new Response(compressed).arrayBuffer())
}

export async function decodeRoute(data: Blob) {
  const reader = data.stream().pipeThrough(new DecompressionStream('gzip')).getReader()
  const chunks: Uint8Array<ArrayBuffer>[] = []
  let length = 0
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    length += value.length
    if (length > limit) {
      void reader.cancel()
      throw new Error('Drive too large')
    }
    chunks.push(new Uint8Array(value))
  }
  return unpackLegs(JSON.parse(await new Blob(chunks).text()))
}
