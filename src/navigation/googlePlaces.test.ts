import { afterEach, describe, expect, it, vi } from 'vitest'
import { parseSharedInput, parseShareParams, googleSelection, googleMapsSearchUrl } from './googlePlaces'

afterEach(() => vi.unstubAllGlobals())

describe('Google Maps sharing and Google Places', () => {
  it('opens keyless Google Maps searches for the selected branch, Google ID or exact dropped pin', () => {
    const place = { name: 'Café A & B', lat: 3.1, lon: 101.4, detail: 'Cafe · Shah Alam · Selangor' }
    const params = new URL(googleMapsSearchUrl({ ...place, source: 'Overture' })).searchParams
    expect(params.get('query')).toBe('Café A & B, Shah Alam, Selangor, Malaysia')
    expect(params.has('key')).toBe(false)
    expect(new URL(googleMapsSearchUrl({ ...place, source: 'Pin' })).searchParams.get('query')).toBe('3.1,101.4')
    expect(new URL(googleMapsSearchUrl({ ...place, googlePlaceId: 'map-id' })).searchParams.get('query_place_id')).toBe('map-id')
  })
  it('parses Google Maps place URLs with @lat,lon and !3d!4d coordinates', () => {
    const withData = parseSharedInput(
      'https://www.google.com/maps/place/Suria+KLCC/@3.1579,101.7117,17z/data=!3d3.1579!4d101.7117',
    )
    expect(withData).toEqual({
      kind: 'place',
      place: {
        lat: 3.1579,
        lon: 101.7117,
        name: 'Suria KLCC',
        detail: 'Google Maps',
        source: 'Google',
      },
    })

    const withPlaceAt = parseSharedInput(
      'https://www.google.com/maps/place/Mid+Valley+Megamall/@3.1177,101.6774,17z',
    )
    expect(withPlaceAt).toMatchObject({
      kind: 'place',
      place: { name: 'Mid Valley Megamall', lat: 3.1177, lon: 101.6774, source: 'Google' },
    })
  })

  it('extracts place name from Android Google Maps share text containing maps.app.goo.gl', () => {
    const shared = parseSharedInput(
      'Pavilion Kuala Lumpur\n168, Jln Bukit Bintang, Kuala Lumpur\nhttps://maps.app.goo.gl/XyZ123abc',
    )
    expect(shared).toEqual({
      kind: 'query',
      query: 'Pavilion Kuala Lumpur, 168, Jln Bukit Bintang, Kuala Lumpur',
    })

    const fromParams = parseShareParams(
      '?share_title=Sunway+Pyramid&share_text=Sunway+Pyramid%0ABandar+Sunway%0Ahttps%3A%2F%2Fmaps.app.goo.gl%2Fabc',
    )
    expect(fromParams).toEqual({
      kind: 'query',
      query: 'Sunway Pyramid, Bandar Sunway',
    })
  })

  it('parses geo: URIs and Google Maps search query links', () => {
    const geo = parseSharedInput('geo:3.1579,101.7117?q=Suria+KLCC')
    expect(geo).toMatchObject({
      kind: 'place',
      place: { lat: 3.1579, lon: 101.7117, name: 'Suria KLCC' },
    })

    const searchLink = parseSharedInput('https://www.google.com/maps/search/?api=1&query=IOI+City+Mall')
    expect(searchLink).toEqual({ kind: 'query', query: 'IOI City Mall', bias: undefined })
  })

  it('checks Google Places UI Kit selections against the Malaysian boundary', () => {
    const selection = (lat: number, lon: number) => ({
      id: 'test-place-id', location: { lat: () => lat, lng: () => lon },
    })
    expect(googleSelection(selection(3.0033, 101.5396), 'Gamuda Walk')).toEqual({
      name: 'Gamuda Walk', source: 'Google', googlePlaceId: 'test-place-id', lat: 3.0033, lon: 101.5396,
    })
    expect(() => googleSelection(selection(1.2834, 103.8607), 'Singapore')).toThrow('Malaysia')
    expect(() => googleSelection({}, 'No pin')).toThrow('Malaysia')
  })
})
