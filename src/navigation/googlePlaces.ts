import type { Place, Point } from '../types'
import { validPoint } from './geo'
import { providerClient } from './http'
import { inMalaysia, malaysiaBounds } from './malaysia'

const requestNominatim = providerClient<Place[]>('Nominatim', 24, 600_000, 1100)
const requestGoogle = providerClient<Place[]>('Google Places', 32, 600_000, 250)

export type SharedParseResult =
  | { kind: 'place'; place: Place }
  | { kind: 'query'; query: string; bias?: Point }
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

function extractPlaceFromPath(pathname: string): string | undefined {
  const match = /\/maps\/place\/([^/@]+)/i.exec(pathname)
  if (!match?.[1]) return undefined
  const label = cleanLabel(match[1])
  if (!label || COORD_PAIR.test(label)) return undefined
  return label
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
  const shortLinkMsg =
    'Short Google Maps links hide the destination from browsers. Tap Share → ATLAS from Google Maps, or paste the place name and link together.'
  const genericMsg = 'Paste the pin’s latitude and longitude, place name, or choose it on the map.'
  let url: URL
  try {
    url = new URL(rawUrl)
  } catch {
    throw new Error(genericMsg)
  }

  const host = url.hostname.toLowerCase()
  const isShort = host === 'maps.app.goo.gl' || (host === 'goo.gl' && url.pathname.startsWith('/maps'))
  const pathName = extractPlaceFromPath(url.pathname)
  const label = pathName || fallbackLabel

  // 1. Exact pin coordinates inside Google Maps data parameter (!3dLAT!4dLON)
  const dataPin = /!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/.exec(url.pathname + url.search)
  if (dataPin) {
    return {
      kind: 'place',
      place: makePin(Number(dataPin[1]), Number(dataPin[2]), label, 'Google'),
    }
  }

  // 2. Explicit coordinate query params (?q=lat,lon, ?query=lat,lon, ?destination=lat,lon, ?ll=lat,lon)
  for (const field of ['destination', 'query', 'q', 'll', 'daddr']) {
    const val = (url.searchParams.get(field) ?? '').trim()
    if (!val) continue
    const pair = COORD_PAIR.exec(val)
    if (pair) {
      return {
        kind: 'place',
        place: makePin(Number(pair[1]), Number(pair[2]), fallbackLabel, 'Google'),
      }
    }
  }

  // 3. Google Maps place URL with /maps/place/NAME/@lat,lon (has an explicit named place, NOT a bare viewport)
  const atCoords = /@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/.exec(url.pathname)
  if (pathName && atCoords) {
    return {
      kind: 'place',
      place: makePin(Number(atCoords[1]), Number(atCoords[2]), pathName, 'Google'),
    }
  }
  if (pathName) {
    return { kind: 'query', query: pathName }
  }

  // 4. Text query parameters (?query=Suria+KLCC, ?q=Mid+Valley, ?destination=KLCC)
  for (const field of ['destination', 'query', 'q', 'daddr']) {
    const val = (url.searchParams.get(field) ?? '').trim()
    if (val && !/^https?:\/\//i.test(val)) {
      const bias = atCoords ? { lat: Number(atCoords[1]), lon: Number(atCoords[2]) } : undefined
      return { kind: 'query', query: cleanLabel(val), bias }
    }
  }

  // 5. Fallback label provided alongside a short link (e.g. Android Share text from Google Maps)
  if (fallbackLabel) {
    return { kind: 'query', query: fallbackLabel }
  }

  if (isShort) throw new Error(shortLinkMsg)
  throw new Error(genericMsg)
}

function cleanSharedLines(text: string): string {
  const withoutUrls = text.replace(INLINE_URL, ' ')
  const seen = new Set<string>()
  const lines: string[] = []
  for (const rawLine of withoutUrls.split(/[\r\n]+/)) {
    const line = rawLine.replace(/^shared route|^dropped pin|^pinned location/i, '').trim()
    const key = line.toLowerCase()
    if (line.length < 2 || /^google maps$/i.test(line) || seen.has(key)) continue
    seen.add(key)
    lines.push(line)
  }
  if (!lines.length) return ''
  // Take first 2 distinct lines (usually Place Name + Street/City) so search stays focused and accurate
  return lines.slice(0, 2).join(', ').slice(0, 140)
}

export function parseSharedInput(raw: string): SharedParseResult {
  const text = raw.trim()
  if (!text) return { kind: 'none' }

  if (/^geo:/i.test(text)) return parseGeoUri(text)

  const directCoord = COORD_PAIR.exec(text)
  if (directCoord) {
    return {
      kind: 'place',
      place: makePin(Number(directCoord[1]), Number(directCoord[2]), undefined, 'Pin'),
    }
  }

  // Handle pasted or shared text containing a URL (e.g. "Suria KLCC\nKuala Lumpur\nhttps://maps.app.goo.gl/...")
  const urls = text.match(INLINE_URL)
  if (urls?.length) {
    const fallbackLabel = cleanSharedLines(text)
    if (/^https?:\/\//i.test(text) && !fallbackLabel) {
      return parseMapsUrl(urls[0])
    }
    try {
      return parseMapsUrl(urls[0], fallbackLabel || undefined)
    } catch (error) {
      if (fallbackLabel) return { kind: 'query', query: fallbackLabel }
      throw error
    }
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

export function getGoogleApiKey(storedKey?: string): string {
  const key = (storedKey || import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '').trim()
  return key
}

type GooglePlaceItem = {
  displayName?: { text?: string }
  formattedAddress?: string
  primaryTypeDisplayName?: { text?: string }
  location?: { latitude?: number; longitude?: number }
}

export async function searchGooglePlaces(
  query: string,
  apiKey: string,
  bias?: Point,
  signal?: AbortSignal,
): Promise<Place[]> {
  if (!apiKey) return []
  const body: Record<string, unknown> = {
    textQuery: query,
    regionCode: 'MY',
    languageCode: 'en',
    maxResultCount: 10,
  }
  if (bias && inMalaysia(bias)) {
    body.locationBias = {
      circle: {
        center: { latitude: bias.lat, longitude: bias.lon },
        radius: 25000,
      },
    }
  }
  const cacheKey = `g:${query.toLowerCase()}:${bias ? `${bias.lat.toFixed(2)},${bias.lon.toFixed(2)}` : ''}`
  return requestGoogle(
    cacheKey,
    'https://places.googleapis.com/v1/places:searchText',
    {
      method: 'POST',
      signal,
      headers: {
        'Content-Type': 'application/json',
        'X-Goog-Api-Key': apiKey,
        'X-Goog-FieldMask':
          'places.displayName,places.formattedAddress,places.location,places.primaryTypeDisplayName',
      },
      body: JSON.stringify(body),
    },
    (data) => {
      const items = (data as { places?: GooglePlaceItem[] })?.places ?? []
      const results: Place[] = []
      for (const item of items) {
        const lat = item.location?.latitude
        const lon = item.location?.longitude
        const name = item.displayName?.text?.trim()
        if (lat == null || lon == null || !name || !validPoint({ lat, lon }) || !inMalaysia({ lat, lon }))
          continue
        const parts = [item.primaryTypeDisplayName?.text, item.formattedAddress].filter(Boolean)
        results.push({
          lat,
          lon,
          name,
          detail: parts.join(' · '),
          source: 'Google',
        })
      }
      return results
    },
  )
}

type NominatimItem = {
  lat: string
  lon: string
  name?: string
  display_name?: string
  type?: string
  address?: Record<string, string>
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
        const name =
          item.name?.trim() ||
          addr.amenity ||
          addr.shop ||
          addr.building ||
          addr.road ||
          item.display_name?.split(',')[0]?.trim()
        if (!name) continue
        const parts = new Set([
          addr.road,
          addr.suburb || addr.neighbourhood || addr.quarter,
          addr.city || addr.town || addr.village || addr.municipality,
          addr.state,
        ])
        parts.delete(name)
        const detail = [...parts].filter(Boolean).join(', ')
        results.push({ lat, lon, name, detail, source: 'OSM' })
      }
      return results
    },
  )
}

export function googleMapsSearchUrl(query: string) {
  return 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(query.trim() + ' Malaysia')
}
