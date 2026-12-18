import type { Place, Point, Route, RoutePreferences } from '../types'
import { assertDomesticRoute, assertEndpoints } from './domestic'
import { bearing, distance, sampleRoute, validPoint } from './geo'
import { parseSharedInput, searchNominatim, shortLinkHelp } from './googlePlaces'
import { providerClient, UnsupportedRouteFormat } from './http'
import { inMalaysia, malaysiaBounds } from './malaysia'
import { addressQuery, expandAddress } from './addresses'
import { nearbyShops, rankResults, searchAddresses, searchShops } from './shops'
import { parseTrip, parseTrips } from './valhalla'
import { encodeRoute, parseBinaryTrips } from './valhallaPbf'

const base = new URL(import.meta.env.BASE_URL, globalThis.location?.href ?? 'http://localhost/')
const defaultEndpoint = 'https://valhalla1.openstreetmap.de/route'

export const providers = {
  valhalla: import.meta.env.VITE_VALHALLA_URL?.trim() || defaultEndpoint,
  photon: import.meta.env.VITE_PHOTON_URL?.trim() || 'https://photon.komoot.io/api/',
  clientId: import.meta.env.VITE_VALHALLA_CLIENT_ID?.trim() || 'ATLAS ' + base.host + base.pathname,
}

const requestPlaces = providerClient<Place[]>('Photon', 32, 600_000)
const requestRoutes = providerClient<Route[]>('Valhalla', 8, 120_000, 350)
let useBinary = providers.valhalla === defaultEndpoint

type Feature = { geometry: { coordinates: number[] }; properties: Record<string, string> }

export function parsePlaces(data: unknown): Place[] {
  const features = (data as { features?: Feature[] })?.features
  if (!Array.isArray(features)) throw new Error('Search returned unreadable place data.')
  const results: Place[] = []
  for (const feature of features) {
    const info = feature?.properties
    const coords = feature?.geometry?.coordinates
    if (!info || !Array.isArray(coords)) continue
    const [lon, lat] = coords
    if (info.countrycode && String(info.countrycode).toUpperCase() !== 'MY') continue
    if (!inMalaysia({ lat, lon })) continue
    const address = [info.housenumber, info.street].filter(Boolean).join(' ')
    const name = info.name || address || info.city || info.locality
    if (!validPoint({ lat, lon }) || !name || typeof name !== 'string') continue
    const parts = new Set([address, info.locality, info.district, info.postcode, info.city, info.state])
    parts.delete(name)
    const detail = [...parts].filter(Boolean).join(', ')
    if (
      !results.some(
        (place) => place.name === name && place.detail === detail && distance(place, { lat, lon }) < 60,
      )
    ) {
      const place: Place = { lat, lon, name, detail }
      if (typeof info.opening_hours === 'string') place.hours = info.opening_hours
      results.push(place)
    }
  }
  return results
}

export async function searchPlaces(
  query: string,
  bias?: Point,
  signal?: AbortSignal,
  partial?: (places: Place[]) => void,
  submitted = false,
) {
  const raw = query.trim()
  if (raw.length < 2) return []

  const shared = parseSharedInput(raw)
  if (shared.kind === 'place') return [shared.place]
  if (shared.kind === 'short') throw new Error(shortLinkHelp)

  const text = shared.kind === 'query' ? shared.query : raw
  if (shared.kind === 'query' && shared.bias && inMalaysia(shared.bias)) bias = shared.bias

  if (/^[+\d.,\s-]+$/.test(text) && text.includes(',')) throw new Error('Enter both latitude and longitude.')
  if (bias && !inMalaysia(bias)) bias = undefined

  const address = addressQuery(text)
  const lookup = address ? expandAddress(text) : text
  const url = new URL(providers.photon)
  url.searchParams.set('q', lookup)
  url.searchParams.set('countrycode', 'MY')
  url.searchParams.set('bbox', malaysiaBounds.join(','))
  url.searchParams.set('limit', '20')
  if (bias && !address?.code) {
    url.searchParams.set('lat', bias.lat.toFixed(2))
    url.searchParams.set('lon', bias.lon.toFixed(2))
  }

  const collected: Place[] = []
  const report = (results: Place[]) => {
    if (!signal?.aborted && results.length) {
      collected.push(...results)
      partial?.(rankResults(text, collected, bias))
    }
    return results
  }

  // The public Nominatim endpoint only accepts deliberate searches.
  const [map] = await Promise.allSettled([
    requestPlaces(url.href, url.href, { signal }, parsePlaces).then(report),
    address ? searchAddresses(address, bias, signal).then(report) : Promise.resolve(),
    searchShops(text, bias, signal).then(report),
    nearbyShops(text, bias, signal).then(report),
    submitted ? searchNominatim(lookup, address?.code ? undefined : bias, signal).then(report) : Promise.resolve(),
  ])
  signal?.throwIfAborted()
  if (map.status === 'rejected' && !collected.length) throw map.reason
  return rankResults(text, collected, bias)
}

function similarRoutes(a: Route, b: Route) {
  if (Math.abs(a.meters - b.meters) > Math.max(400, a.meters * 0.06)) return false
  if (Math.abs(a.seconds - b.seconds) > 90) return false
  const midA = sampleRoute(a, a.meters * 0.5)
  const midB = sampleRoute(b, b.meters * 0.5)
  const qA = sampleRoute(a, a.meters * 0.3)
  const qB = sampleRoute(b, b.meters * 0.3)
  return distance(midA, midB) < 250 && distance(qA, qB) < 250
}

function labelRoutes(routes: Route[]): Route[] {
  const unique: Route[] = []
  for (const route of routes) {
    if (unique.some((existing) => similarRoutes(existing, route))) continue
    unique.push(route)
  }
  unique.sort((a, b) => a.seconds - b.seconds)
  const fastest = unique[0]
  const shortest = unique.reduce((best, r) => (r.meters < best.meters ? r : best), unique[0])
  return unique.slice(0, 4).map((route, index) => {
    let label = index === 0 ? 'Fastest' : 'Alternative'
    if (index > 0 && !route.toll?.hasToll && fastest?.toll?.hasToll) label = 'No tolls'
    else if (index > 0 && route === shortest && route.meters < fastest.meters * 0.94) label = 'Shortest'
    return { ...route, label }
  })
}

async function fetchValhalla(
  origin: Place,
  destination: Place,
  prefs: RoutePreferences,
  signal?: AbortSignal,
  options?: { heading?: number; alternates?: number },
): Promise<Route[]> {
  const originLoc: Record<string, number> = { lat: origin.lat, lon: origin.lon }
  if (options?.heading !== undefined && Number.isFinite(options.heading)) {
    originLoc.heading = Math.round(((options.heading % 360) + 360) % 360) % 360
    originLoc.heading_tolerance = 45
  }
  const jsonPayload: Record<string, unknown> = {
    locations: [originLoc, { lat: destination.lat, lon: destination.lon }],
    costing: 'auto',
    costing_options: {
      auto: {
        use_tolls: prefs.avoidTolls ? 0 : undefined,
        use_highways: prefs.avoidHighways ? 0 : undefined,
      },
    },
    units: 'kilometers',
    language: 'en-US',
    turn_lanes: true,
    shape_format: 'polyline6',
  }
  if (options?.alternates && options.alternates > 0) jsonPayload.alternates = options.alternates
  const body = JSON.stringify(jsonPayload)

  function request(binary: boolean) {
    const headers = {
      'Content-Type': binary ? 'application/x-protobuf' : 'application/json',
      'X-Client-Id': providers.clientId,
    }
    const init = {
      method: 'POST',
      headers,
      signal,
      body: binary ? encodeRoute(origin, destination, prefs, options) : body,
    }
    return requestRoutes(body, providers.valhalla, init, (data) => {
      if (!(data instanceof Uint8Array)) return parseTrips(data, origin, destination)
      // Some Valhalla gateways label both formats as JSON.
      if (data[0] === 123) return parseTrips(JSON.parse(new TextDecoder().decode(data)), origin, destination)
      try {
        return parseBinaryTrips(data, origin, destination)
      } catch {
        throw new UnsupportedRouteFormat('Road details unavailable.')
      }
    })
  }

  const routes = await request(useBinary).catch((error) => {
    if (!(error instanceof UnsupportedRouteFormat)) throw error
    useBinary = false
    return request(false)
  })
  const domestic: Route[] = []
  let borderError: unknown
  for (const route of routes) {
    try {
      assertDomesticRoute(route)
      domestic.push({ ...route, origin, destination })
    } catch (error) {
      borderError ??= error
    }
  }
  if (!domestic.length) throw borderError ?? new Error('No driving route connects these places.')
  return domestic
}

export function forwardRoute(routes: Route[], heading?: number) {
  const forward = routes.filter((route) => {
    if (route.maneuvers.some(step => step.at <= 180 && step.event === 'uturn')) return false
    if (heading == null) return true
    const start = bearing(route.points[0], sampleRoute(route, 9))
    return Math.cos((start - heading) * Math.PI / 180) > -0.5
  })
  if (!forward.length) throw new Error('No forward route found yet. Follow road signs while Atlas retries.')
  return forward.sort((a, b) => a.meters - b.meters || a.seconds - b.seconds)[0]
}

export async function calculateRoute(
  origin: Place,
  destination: Place,
  prefs: RoutePreferences,
  signal?: AbortSignal,
  heading?: number,
  rerouting = false,
) {
  assertEndpoints(origin, destination)
  if (distance(origin, destination) < 10) throw new Error('Choose a destination farther from the start.')
  const routes = await fetchValhalla(origin, destination, prefs, signal, {
    heading, alternates: rerouting ? 2 : undefined,
  })
  return rerouting ? forwardRoute(routes, heading) : routes[0]
}

export async function calculateRoutes(
  origin: Place,
  destination: Place,
  prefs: RoutePreferences,
  signal?: AbortSignal,
): Promise<Route[]> {
  assertEndpoints(origin, destination)
  if (distance(origin, destination) < 10) throw new Error('Choose a destination farther from the start.')
  const primary = await fetchValhalla(origin, destination, prefs, signal, { alternates: 2 })
  const all = [...primary]

  // If tolls are allowed and every returned route uses tolls, also fetch a toll-free alternative
  if (!prefs.avoidTolls && all.every((r) => r.toll?.hasToll)) {
    const tollFree = await fetchValhalla(
      origin,
      destination,
      { ...prefs, avoidTolls: true },
      signal,
    ).catch(() => [] as Route[])
    for (const alt of tollFree) {
      all.push(alt)
    }
  }

  return labelRoutes(all)
}

