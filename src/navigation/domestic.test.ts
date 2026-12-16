import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Place, Route } from '../types'
import { assertDomesticRoute, assertEndpoints } from './domestic'
import { cumulativeDistances } from './geo'
import { locate } from './geolocation'
import { calculateRoute } from './providers'

const miri = { lat: 4.397, lon: 113.994, name: 'Miri' }
const limbang = { lat: 4.751, lon: 115.011, name: 'Limbang' }
const brunei = { lat: 4.88, lon: 114.93, name: 'Bandar Seri Begawan' }
const singapore = { lat: 1.3, lon: 103.8, name: 'Singapore' }
const penang = { lat: 5.395, lon: 100.31, name: 'Penang Island' }
const butterworth = { lat: 5.387, lon: 100.395, name: 'Butterworth' }

function trip(...points: Place[]): Route {
  const distances = cumulativeDistances(points)
  return {
    origin: points[0],
    destination: points.at(-1)!,
    points,
    distances,
    meters: distances.at(-1)!,
    maneuvers: [],
    seconds: 1200,
  }
}

afterEach(() => vi.unstubAllGlobals())

describe('Malaysia-only routing', () => {
  it('blocks a foreign origin or destination before making a network request', async () => {
    const fetch = vi.fn()
    vi.stubGlobal('fetch', fetch)
    const prefs = { avoidTolls: false, avoidHighways: false }
    await expect(calculateRoute(singapore, miri, prefs)).rejects.toThrow('starting point in Malaysia')
    await expect(calculateRoute(miri, brunei, prefs)).rejects.toThrow('destination in Malaysia')
    expect(fetch).not.toHaveBeenCalled()
    expect(() => assertEndpoints(miri, { lat: NaN, lon: 101 })).toThrow('valid')
  })

  it('rejects a GPS origin outside the coverage area', async () => {
    const geolocation = {
      getCurrentPosition(ok: PositionCallback) {
        ok({ coords: { latitude: singapore.lat, longitude: singapore.lon } } as GeolocationPosition)
      },
    }
    vi.stubGlobal('navigator', { geolocation })
    await expect(locate()).rejects.toThrow('outside Malaysia')
  })

  it('checks sparse, partially tagged and JSON routes through Brunei between Malaysian stops', () => {
    expect(() => assertEndpoints(miri, limbang)).not.toThrow()
    expect(() => assertDomesticRoute(trip(miri, limbang))).toThrow('leaves Malaysia')
    expect(() => assertDomesticRoute({ ...trip(miri, limbang), countries: ['MY'] })).toThrow(
      'leaves Malaysia',
    )
    expect(() => assertDomesticRoute({ ...trip(miri, brunei, limbang), countries: ['MY', ''] })).toThrow(
      'leaves Malaysia',
    )
  })

  it('rejects an endpoint snapped abroad, even on a route labelled domestic', () => {
    const route = { ...trip(miri, brunei), destination: limbang, countries: ['MY'] }
    expect(() => assertDomesticRoute(route)).toThrow('leaves Malaysia')
  })

  it('accepts domestic water crossings, even without metadata', () => {
    const labuan = { name: 'Labuan', lat: 5.278, lon: 115.24 }
    const menumbok = { name: 'Menumbok', lat: 5.16, lon: 115.56 }
    expect(() => assertDomesticRoute(trip(penang, butterworth))).not.toThrow()
    expect(() => assertDomesticRoute(trip(labuan, menumbok))).not.toThrow()
  })
})
