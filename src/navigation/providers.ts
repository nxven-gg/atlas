import type { Place, Point, Route, RoutePreferences } from '../types'
import { distance, validPoint } from './geo'
import { providerClient, UnsupportedRouteFormat } from './http'
import { parseTrip } from './valhalla'
import { encodeRoute, parseBinaryTrip } from './valhallaPbf'

const base = new URL(import.meta.env.BASE_URL, globalThis.location?.href ?? 'http://localhost/')
const defaultEndpoint = 'https://valhalla1.openstreetmap.de/route'

export const providers = {
  valhalla: import.meta.env.VITE_VALHALLA_URL?.trim() || defaultEndpoint,
  photon: import.meta.env.VITE_PHOTON_URL?.trim() || 'https://photon.komoot.io/api/',
  clientId: import.meta.env.VITE_VALHALLA_CLIENT_ID?.trim() || 'ATLAS ' + base.host + base.pathname,
}

const requestPlaces = providerClient<Place[]>('Photon', 32, 600_000)
const requestRoute = providerClient<Route>('Valhalla', 4, 120_000)
let useBinary = providers.valhalla === defaultEndpoint
const kualaLumpur = { lat: 3.15, lon: 101.71 }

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
    const address = [info.housenumber, info.street].filter(Boolean).join(' ')
    const name = info.name || address || info.city || info.locality
    if (!validPoint({ lat, lon }) || !name || typeof name !== 'string') continue
    const parts = new Set([address, info.city || info.district, info.state, info.country])
    parts.delete(name)
    const detail = [...parts].filter(Boolean).join(', ')
    if (
      !results.some(
        (place) => place.name === name && place.detail === detail && distance(place, { lat, lon }) < 60,
      )
    ) {
      results.push({ lat, lon, name, detail })
    }
  }
  return results
}

export async function searchPlaces(query: string, bias: Point = kualaLumpur, signal?: AbortSignal) {
  const text = query.trim()
  if (text.length < 2) return []
  const coordinates = /^(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)$/.exec(text)
  if (coordinates) {
    const point = { lat: Number(coordinates[1]), lon: Number(coordinates[2]) }
    if (!validPoint(point)) throw new Error('Enter valid latitude, longitude coordinates.')
    return [{ ...point, name: text, detail: 'Coordinates' }] as Place[]
  }
  const url = new URL(providers.photon)
  url.searchParams.set('q', text)
  url.searchParams.set('limit', '7')
  if (validPoint(bias)) {
    url.searchParams.set('lat', bias.lat.toFixed(2))
    url.searchParams.set('lon', bias.lon.toFixed(2))
  }
  return requestPlaces(url.href, url.href, { signal }, parsePlaces)
}

export async function calculateRoute(
  origin: Place,
  destination: Place,
  prefs: RoutePreferences,
  signal?: AbortSignal,
) {
  if (!validPoint(origin) || !validPoint(destination))
    throw new Error('Choose a valid origin and destination.')
  if (distance(origin, destination) < 10) throw new Error('Choose a destination farther from the start.')
  const body = JSON.stringify({
    locations: [origin, destination].map(({ lat, lon }) => ({ lat, lon })),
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
  })
  function request(binary: boolean) {
    const headers = {
      'Content-Type': binary ? 'application/x-protobuf' : 'application/json',
      'X-Client-Id': providers.clientId,
    }
    const init = {
      method: 'POST',
      headers,
      signal,
      body: binary ? encodeRoute(origin, destination, prefs) : body,
    }
    return requestRoute(body, providers.valhalla, init, (data) => {
      if (!(data instanceof Uint8Array)) return parseTrip(data, origin, destination)
      // Some Valhalla gateways label both formats as JSON.
      if (data[0] === 123) return parseTrip(JSON.parse(new TextDecoder().decode(data)), origin, destination)
      try {
        return parseBinaryTrip(data, origin, destination)
      } catch {
        throw new UnsupportedRouteFormat('Road details unavailable.')
      }
    })
  }
  const route = await request(useBinary).catch((error) => {
    if (!(error instanceof UnsupportedRouteFormat)) throw error
    useBinary = false
    return request(false)
  })
  return { ...route, origin, destination }
}
