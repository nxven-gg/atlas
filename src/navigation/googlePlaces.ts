import type { Place, Point } from '../types'
import { mapsDestination, mapsShortLink } from './mapsLinks'
import { validPoint } from './geo'
import { providerClient } from './http'
import { inMalaysia, malaysiaBounds } from './malaysia'

const requestNominatim = providerClient<Place[]>('Nominatim', 24, 600_000, 1100)
export type SharedParseResult =
  | { kind: 'place'; place: Place }
  | { kind: 'query'; query: string; bias?: Point }
  | { kind: 'short'; url: string }
  | { kind: 'none' }

const COORD_PAIR = /^([+-]?\d+(?:\.\d+)?)\s*,\s*([+-]?\d+(?:\.\d+)?)$/
const INLINE_URL = /https?:\/\/\S+/gi

function cleanLabel(raw: string) {
  try {
    return decodeURIComponent(raw.replaceAll('+', ' ')).trim()
  } catch {
    return raw.replaceAll('+', ' ').trim()
  }
}

function makePin(lat: number, lon: number, label?: string, source: Place['source'] = 'Pin'): Place {
  const point = { lat, lon }
  if (!validPoint(point)) throw new Error('Enter valid latitude, longitude coordinates.')
  if (!inMalaysia(point)) throw new Error('That pin is outside Malaysia. Choose a Malaysian location.')
  const name = label?.trim() || `${lat}, ${lon}`
  return {
    ...point,
    name,
    detail: label ? (source === 'Google' ? 'Google Maps' : 'Shared location') : 'Coordinates',
    source,
  }
}

function parseGeoUri(text: string): SharedParseResult {
  // geo:3.1579,101.7117?q=Suria+KLCC or geo:0,0?q=3.1579,101.7117(Suria KLCC)
  const raw = text.slice(4)
  const [coordPart, queryPart = ''] = raw.split('?')
  const params = new URLSearchParams(queryPart)
  const q = params.get('q')?.trim() ?? ''
  const labeledCoord = /^([+-]?\d+(?:\.\d+)?)\s*,\s*([+-]?\d+(?:\.\d+)?)\s*(?:\(([^)]+)\))?$/.exec(q)
  if (labeledCoord) {
    return {
      kind: 'place',
      place: makePin(Number(labeledCoord[1]), Number(labeledCoord[2]), labeledCoord[3], 'Pin'),
    }
  }
  const direct = COORD_PAIR.exec(coordPart.split(';')[0].trim())
  if (direct && (Number(direct[1]) !== 0 || Number(direct[2]) !== 0)) {
    return {
      kind: 'place',
      place: makePin(Number(direct[1]), Number(direct[2]), q || undefined, 'Pin'),
    }
  }
  if (q) return { kind: 'query', query: q }
  throw new Error('Could not read coordinates from that geo link.')
}

function parseMapsUrl(rawUrl: string, fallbackLabel?: string): SharedParseResult {
  const invalid = 'Copy the address or coordinates from Google Maps, then paste them here.'
  if (!URL.canParse(rawUrl)) throw new Error(invalid)
  const url = new URL(rawUrl)
  const short = mapsShortLink(url)
  if (short) return fallbackLabel ? { kind: 'query', query: fallbackLabel } : { kind: 'short', url: short }
  const nested = url.searchParams.get('link')
  if (url.hostname === 'maps.app.goo.gl' && nested && URL.canParse(nested) && mapsDestination(new URL(nested)))
    return parseMapsUrl(nested, fallbackLabel)
  if (!mapsDestination(url)) {
    if (fallbackLabel) return { kind: 'query', query: fallbackLabel }
    throw new Error(invalid)
  }

  const path = url.pathname.split('/').map(cleanLabel)
  const kind = path[2]
  const pathText = kind === 'place' || kind === 'search' ? path[3] :
    kind === 'dir' ? path.slice(3).filter(part => part && !/^(@|data=)/.test(part)).at(-1) : ''
  const named = pathText && !pathText.startsWith('@') && !COORD_PAIR.test(pathText) ? pathText : undefined
  const pin = (coords: RegExpExecArray, label = named || fallbackLabel): SharedParseResult => ({
    kind: 'place', place: makePin(Number(coords[1]), Number(coords[2]), label, 'Google'),
  })
  const destination = url.searchParams.get('destination') || url.searchParams.get('daddr')
  if (destination) {
    const coords = COORD_PAIR.exec(destination.trim())
    return coords ? pin(coords) : { kind: 'query', query: destination.trim() }
  }

  // Direction links can include the origin and waypoints before the destination.
  const data = cleanLabel(url.pathname + url.search)
  const coords = [...data.matchAll(/!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/g)].at(-1)
  if (coords) return pin(coords)
  for (const value of [pathText, url.searchParams.get('query'), url.searchParams.get('q')]) {
    if (!value || value.startsWith('@') || /^https?:|^place_id:|^data=/i.test(value)) continue
    const pair = COORD_PAIR.exec(value.trim())
    if (pair) return pin(pair)
    // @lat,lon and ll are camera centres, which may be far from the actual pin.
    const center = /@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/.exec(data)
    const bias = center ? { lat: Number(center[1]), lon: Number(center[2]) } : undefined
    return { kind: 'query', query: value.trim(), bias }
  }
  if (fallbackLabel) return { kind: 'query', query: fallbackLabel }
  throw new Error(invalid)
}

export const shortLinkHelp =
  'This short link hides the pin. In Google Maps, tap the address to copy it, then paste it here.'

export async function expandMapsLink(url: string, signal: AbortSignal,
  endpoint = import.meta.env.VITE_MAPS_RESOLVER || (import.meta.env.DEV ? '/api/maps-link' : '')) {
  if (!endpoint) throw new Error(shortLinkHelp)
  let location: string
  try {
    const response = await fetch(endpoint, {
      method: 'POST', body: url, credentials: 'omit', referrerPolicy: 'no-referrer',
      redirect: 'error', signal: AbortSignal.any([signal, AbortSignal.timeout(7000)]),
    })
    location = await response.text()
    if (!response.ok || !mapsDestination(new URL(location))) throw new Error()
  } catch {
    signal.throwIfAborted()
    throw new Error(shortLinkHelp)
  }
  return parseMapsUrl(location)
}

function cleanSharedLines(text: string): string {
  const withoutUrls = text.replace(INLINE_URL, ' ')
  const seen = new Set<string>()
  const lines: string[] = []
  for (const rawLine of withoutUrls.split(/[\r\n]+/)) {
    const line = rawLine.trim()
      .replace(/^(?:address|alamat)\s*:\s*/i, '')
      .replace(/^(?:shared route|dropped pin|pinned location|check out)\s*/i, '')
      .replace(/\s+(?:on|[-–—|])\s+google maps[.!:]?$/i, '')
      .replace(/\s*·\s*★.*$/, '').trim().replace(/,+$/, '')
    const key = line.toLowerCase()
    if (line.length < 2 || /^(?:google maps|maps|shared location|location|share via google maps)$/i.test(line) || seen.has(key)) continue
    seen.add(key)
    lines.push(line)
  }
  if (!lines.length) return ''
  // Google often puts the postcode and town on separate lines below the street.
  return lines.slice(0, 6).join(', ').slice(0, 240)
}

export function parseSharedInput(raw: string): SharedParseResult {
  const text = raw.trim()
  if (!text) return { kind: 'none' }

  const lines = text.split(/[\r\n]+/).map(line => line.trim())
  const geo = lines.find(line => /^geo:/i.test(line))
  if (geo) return parseGeoUri(geo)
  const coordinates = lines.find(line => COORD_PAIR.test(line))
  if (coordinates) {
    const pair = COORD_PAIR.exec(coordinates)!
    const label = cleanSharedLines(lines.filter(line => line !== coordinates).join('\n'))
    return { kind: 'place', place: makePin(Number(pair[1]), Number(pair[2]), label || undefined) }
  }
  const urls = text.match(INLINE_URL)
  if (urls?.length) {
    const full = urls.find(value => URL.canParse(value) && mapsDestination(new URL(value)))
    return parseMapsUrl(full ?? urls[0], cleanSharedLines(text) || undefined)
  }
  if (lines.length > 1) {
    const query = cleanSharedLines(text)
    if (query) return { kind: 'query', query }
  }
  return { kind: 'none' }
}

export function parseShareParams(search: string): SharedParseResult {
  const params = new URLSearchParams(search)
  const title = params.get('share_title')?.trim() ?? ''
  const text = params.get('share_text')?.trim() ?? ''
  const url = params.get('share_url')?.trim() ?? ''
  const q = params.get('q')?.trim() ?? params.get('geo')?.trim() ?? ''
  if (!title && !text && !url && !q) return { kind: 'none' }

  const combined = [title, text, url, q].filter(Boolean).join('\n')
  const parsed = parseSharedInput(combined)
  if (parsed.kind !== 'none') return parsed
  const cleaned = cleanSharedLines(combined)
  return cleaned ? { kind: 'query', query: cleaned } : { kind: 'none' }
}

// UI Kit exposes the selected location and ID. Keep the user's own query as
// the label. Display names, opening hours, photos and credits stay in the widget.
type SelectedPlace = { id?: string; location?: { lat: () => number; lng: () => number } }
export function googleSelection(input: SelectedPlace, query: string): Place {
  const lat = input?.location?.lat(), lon = input?.location?.lng()
  if (lat == null || lon == null || !input.id || !validPoint({ lat, lon }) || !inMalaysia({ lat, lon }))
    throw new Error('Choose a Google Maps result in Malaysia with a valid pin.')
  return { lat, lon, name: query.trim(), source: 'Google', googlePlaceId: input.id }
}

type NominatimItem = {
  lat: string
  lon: string
  name?: string
  display_name?: string
  type?: string
  address?: Record<string, string>
  extratags?: { opening_hours?: string }
}

export async function searchNominatim(
  query: string,
  bias?: Point,
  signal?: AbortSignal,
): Promise<Place[]> {
  const url = new URL('https://nominatim.openstreetmap.org/search')
  url.searchParams.set('q', query)
  url.searchParams.set('format', 'jsonv2')
  url.searchParams.set('countrycodes', 'my')
  url.searchParams.set('addressdetails', '1')
  url.searchParams.set('extratags', '1')
  url.searchParams.set('limit', '10')
  const [west, south, east, north] = malaysiaBounds
  if (bias && inMalaysia(bias)) {
    url.searchParams.set(
      'viewbox',
      `${(bias.lon - 0.35).toFixed(3)},${(bias.lat + 0.35).toFixed(3)},${(bias.lon + 0.35).toFixed(3)},${(bias.lat - 0.35).toFixed(3)}`,
    )
  } else {
    url.searchParams.set('viewbox', `${west},${north},${east},${south}`)
  }
  return requestNominatim(
    url.href,
    url.href,
    {
      signal,
      headers: { Accept: 'application/json' },
    },
    (data) => {
      if (!Array.isArray(data)) return []
      const results: Place[] = []
      for (const item of data as NominatimItem[]) {
        const lat = Number(item.lat)
        const lon = Number(item.lon)
        if (!validPoint({ lat, lon }) || !inMalaysia({ lat, lon })) continue
        const addr = item.address ?? {}
        const street = [addr.house_number, addr.road].filter(Boolean).join(' ')
        const name =
          item.name?.trim() ||
          addr.amenity ||
          addr.shop ||
          addr.building ||
          street ||
          item.display_name?.split(',')[0]?.trim()
        if (!name) continue
        const parts = new Set([
          street,
          addr.suburb || addr.neighbourhood || addr.quarter,
          addr.postcode,
          addr.city || addr.town || addr.village || addr.municipality,
          addr.state,
        ])
        parts.delete(name)
        const detail = [...parts].filter(Boolean).join(', ')
        const hours = item.extratags?.opening_hours
        results.push({ lat, lon, name, detail, source: 'OSM', hours: typeof hours === 'string' ? hours : undefined })
      }
      return results
    },
  )
}

export function googleMapsSearchUrl(search: string | Place) {
  const url = new URL('https://www.google.com/maps/search/?api=1')
  if (typeof search === 'string') {
    url.searchParams.set('query', search.trim() + ' Malaysia')
  } else if (search.googlePlaceId) {
    url.searchParams.set('query', search.name)
    url.searchParams.set('query_place_id', search.googlePlaceId)
  } else if (search.source === 'Pin' || search.source === 'Google' || search.device) {
    url.searchParams.set('query', search.lat + ',' + search.lon)
  } else {
    // Only the business name index prefixes the town with a category.
    const address = search.source === 'Overture' && search.detail?.includes(' · ')
      ? search.detail.split(' · ').slice(1).join(', ') : search.detail
    url.searchParams.set('query', [search.name, address, 'Malaysia'].filter(Boolean).join(', '))
  }
  return url.href
}
