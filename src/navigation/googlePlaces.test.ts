import { afterEach, describe, expect, it, vi } from 'vitest'
import worker, { resolveMapsLink } from '../../tools/maps-link'
import { expandMapsLink, parseSharedInput, parseShareParams, googleSelection, googleMapsSearchUrl } from './googlePlaces'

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
      kind: 'query', query: 'Mid Valley Megamall', bias: { lat: 3.1177, lon: 101.6774 },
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

  it('reads the destination, even with a different origin, viewport or shared title', () => {
    expect(parseSharedInput('https://www.google.com/maps/dir/A/B/@3,101/data=!3d3.2!4d101.2!3d3.12!4d101.68'))
      .toMatchObject({ kind: 'place', place: { name: 'B', lat: 3.12, lon: 101.68 } })
    expect(parseSharedInput('https://www.google.com/maps/place/3.12%2C101.68/@3,101,12z'))
      .toMatchObject({ kind: 'place', place: { lat: 3.12, lon: 101.68 } })
    expect(parseShareParams('?share_title=KLCC&share_text=3.1579%2C101.7117'))
      .toMatchObject({ kind: 'place', place: { name: 'KLCC', lat: 3.1579 } })
    expect(parseShareParams('?share_title=Google+Maps&share_text=geo%3A3.1579%2C101.7117'))
      .toMatchObject({ kind: 'place', place: { lat: 3.1579 } })
    expect(parseSharedInput('https://www.google.com/maps/search/Suria+KLCC/@3,101,12z'))
      .toMatchObject({ kind: 'query', query: 'Suria KLCC' })
    expect(() => parseSharedInput('Shop\nhttps://maps.google.com/?q=1.2834,103.8607')).toThrow('Malaysia')
  })

  it('keeps a bare short link out of search and accepts a resolved Google pin', async () => {
    const url = 'https://maps.app.goo.gl/abcDEF123'
    const signal = new AbortController().signal
    expect(parseShareParams('?share_title=Google+Maps&share_text=' + encodeURIComponent(url+'?g_st=abc')))
      .toEqual({ kind: 'short', url })
    await expect(expandMapsLink(url, signal, '')).rejects.toThrow('address')
    const target = 'https://www.google.com/maps/place/Suria+KLCC/data=!3d3.1579!4d101.7117'
    const fetch = vi.fn(async () => new Response(target))
    vi.stubGlobal('fetch', fetch)
    await expect(expandMapsLink(url, signal, '/api/maps-link'))
      .resolves.toMatchObject({ kind: 'place', place: { name: 'Suria KLCC', lat: 3.1579 } })
    expect(fetch).toHaveBeenCalledWith('/api/maps-link', expect.objectContaining({ body: url, method: 'POST' }))
  })

  it('restricts redirect requests and responses to the expected Google hosts', async () => {
    const fetch = vi.fn(async () => Response.redirect('https://example.com/'))
    vi.stubGlobal('fetch', fetch)
    for (const link of ['https://maps.app.goo.gl.example.com/abc', 'https://goo.gl/notmaps/abc',
      'https://maps.app.goo.gl@localhost/abc', 'https://maps.app.goo.gl:4433/abc']) {
      expect(await resolveMapsLink(link)).toBeUndefined()
    }
    const origin = 'https://atlas.example'
    const request = (from: string) => new Request('https://worker.example', {
      method: 'POST', headers: { Origin: from, 'content-length': '27' }, body: 'https://maps.app.goo.gl/abc',
    })
    const env = { ATLAS_ORIGIN: origin }
    expect((await worker.fetch(request('https://example.com'), env)).status).toBe(403)
    expect(fetch).not.toHaveBeenCalled()
    expect(await resolveMapsLink('https://maps.app.goo.gl/abc?tracking=1')).toBeUndefined()
    expect(fetch).toHaveBeenCalledWith('https://maps.app.goo.gl/abc', expect.objectContaining({ redirect: 'manual' }))
    const target = 'https://www.google.com/maps/place/Suria+KLCC'
    fetch.mockResolvedValueOnce(Response.redirect(target))
    const result = await worker.fetch(request(origin), env)
    expect(await result.text()).toBe(target)
    expect(result.headers.get('Access-Control-Allow-Origin')).toBe(origin)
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
