import { afterEach, describe, expect, it, vi } from 'vitest'
import { parseSharedInput, parseShareParams, searchGooglePlaces } from './googlePlaces'

afterEach(() => vi.unstubAllGlobals())

describe('Google Maps sharing and Google Places', () => {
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

  it('queries Google Places API (New) and filters to Malaysia', async () => {
    const fetch = vi.fn(async () =>
      Response.json({
        places: [
          {
            displayName: { text: 'Gamuda Walk Mall' },
            formattedAddress: 'Persiaran Anggerik Vanilla, Kota Kemuning, Shah Alam',
            primaryTypeDisplayName: { text: 'Shopping mall' },
            location: { latitude: 3.0033, longitude: 101.5396 },
          },
          {
            displayName: { text: 'Marina Bay Sands' },
            formattedAddress: 'Singapore',
            location: { latitude: 1.2834, longitude: 103.8607 },
          },
        ],
      }),
    )
    vi.stubGlobal('fetch', fetch)
    const places = await searchGooglePlaces('Gamuda Walk', 'test-key')
    expect(places).toHaveLength(1)
    expect(places[0]).toMatchObject({
      name: 'Gamuda Walk Mall',
      source: 'Google',
      lat: 3.0033,
      lon: 101.5396,
    })
  })
})
