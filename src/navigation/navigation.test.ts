import { afterEach, describe, expect, it, vi } from 'vitest'
import type { VoiceEvent } from '../types'
import { demoRoute } from './demo'
import { guidance, Navigator } from './engine'
import { bearing, distance, matchPosition, remainingSeconds, sampleRoute } from './geo'
import { locate } from './geolocation'
import { providerClient } from './http'
import { calculateRoute, parsePlaces, searchPlaces } from './providers'
import { decodePolyline, parseTrip } from './valhalla'

const settings = { avoidTolls: true, avoidHighways: false }
const start = { name: 'Origin', lat: 3.141, lon: 101.702 }
const end = { name: 'Destination', lat: 3.145, lon: 101.704 }
const liveRoute = { ...demoRoute, demo: false }

function routeResponse() {
  return {
    trip: {
      summary: { time: 120 },
      legs: [
        {
          shape: 'gfg_Eyma_aE}CcJbAgCbAkC',
          maneuvers: [
            { type: 1, instruction: 'Drive northeast.', begin_shape_index: 0, end_shape_index: 1, time: 20 },
            {
              type: 10,
              instruction: 'Turn right.',
              begin_shape_index: 1,
              end_shape_index: 2,
              time: 40,
              lanes: [{ directions: 8 }, { directions: 66, valid: 64 }, { directions: 64, active: 64 }],
            },
            {
              type: 21,
              instruction: 'Take exit 5.',
              begin_shape_index: 2,
              end_shape_index: 3,
              time: 60,
              sign: { exit_number_elements: [{ text: '5' }] },
            },
            { type: 4, instruction: 'Arrived.', begin_shape_index: 3, end_shape_index: 3, time: 0 },
          ],
        },
      ],
    },
  }
}

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('routing and search', () => {
  it('decodes six-decimal shapes and interprets active and valid lane bitmasks', () => {
    const route = parseTrip(routeResponse(), start, end)
    expect(route.points).toHaveLength(4)
    expect(route.points[0].lat).toBeCloseTo(3.14985, 3)
    expect(route.maneuvers[0]).toMatchObject({
      at: route.distances[1],
      event: 'right',
      side: 'right',
      lanes: [
        { directions: ['left'], valid: false, recommended: false },
        { directions: ['straight', 'right'], valid: true, recommended: false },
        { directions: ['right'], valid: true, recommended: true },
      ],
    })
    expect(route.maneuvers[1]).toMatchObject({ event: 'exit-highway', side: 'left', exit: '5' })
    expect(route.maneuvers[1].lanes).toBeUndefined()
    expect(route.maneuvers[2]).toMatchObject({ event: 'arrived', at: route.meters })
    expect(route.times).toEqual([0, 20, 60, 120])
    expect(remainingSeconds(route, route.distances[1])).toEqual(100)
    expect(remainingSeconds(route, route.meters)).toEqual(0)
  })

  it('rejects incomplete geometry and step indices outside the shape', () => {
    expect(() => decodePolyline('????__')).toThrow()
    const response = routeResponse()
    response.trip.legs[0].maneuvers[1].begin_shape_index = 100
    expect(() => parseTrip(response, start, end)).toThrow()
    expect(() => parseTrip({ trip: { legs: [] } }, start, end)).toThrow()
  })

  it('sends coordinates only to Valhalla and reuses recently requested paths', async () => {
    const fetch = vi.fn(async (_url: string, _request: RequestInit) => Response.json(routeResponse()))
    vi.stubGlobal('fetch', fetch)
    const route = await calculateRoute(start, end, settings)
    expect(route.demo).toBe(false)
    await calculateRoute(start, end, settings)
    expect(fetch).toHaveBeenCalledTimes(1)
    const init = fetch.mock.calls[0][1]
    expect(JSON.parse(init.body as string)).toMatchObject({
      costing: 'auto',
      turn_lanes: true,
      shape_format: 'polyline6',
      costing_options: { auto: { use_tolls: 0 } },
    })
    expect(init.body).not.toContain('Destination')
    expect(init.headers).toHaveProperty('X-Client-Id')
  })

  it('applies provider cooldown on rate limits and respects cancellation', async () => {
    const fetch = vi.fn(async () => new Response('', { status: 429 }))
    vi.stubGlobal('fetch', fetch)
    const load = providerClient('Photon', 1, 1000)
    const controller = new AbortController()
    controller.abort()
    await expect(load('a', 'test', { signal: controller.signal }, String)).rejects.toMatchObject({
      name: 'AbortError',
    })
    await expect(load('b', 'test', {}, String)).rejects.toThrow('busy')
    await expect(load('c', 'test', {}, String)).rejects.toThrow('busy')
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('reads Photon GeoJSON in longitude-latitude order and parses coordinates locally', async () => {
    const feature = {
      geometry: { coordinates: [101.686, 3.134] },
      properties: { name: 'KL Sentral', city: 'Kuala Lumpur' },
    }
    expect(parsePlaces({ features: [feature, feature, {}] })).toEqual([
      { name: 'KL Sentral', lat: 3.134, lon: 101.686, detail: 'Kuala Lumpur' },
    ])
    expect((await searchPlaces('3.142, 101.702'))[0]).toMatchObject({ lat: 3.142, lon: 101.702 })
    await expect(searchPlaces('120, 184')).rejects.toThrow()
  })
})

describe('navigation sessions', () => {
  function session() {
    const events: VoiceEvent[] = []
    const engine = new Navigator({
      preferences: settings,
      highAccuracy: true,
      onCue: (event) => events.push(event),
    })
    let success!: PositionCallback
    let error!: PositionErrorCallback
    const clearWatch = vi.fn()
    const geolocation = {
      watchPosition(ok: PositionCallback, fail: PositionErrorCallback) {
        success = ok
        error = fail
        return 845
      },
      getCurrentPosition(_ok: PositionCallback, fail: PositionErrorCallback) {
        fail({ code: 1 } as GeolocationPositionError)
      },
      clearWatch,
    }
    let timestamp = 1
    vi.stubGlobal('navigator', { geolocation })
    const atPosition = (latitude: number, longitude: number, accuracy: number) => {
      success({
        coords: {
          latitude,
          longitude,
          accuracy,
          heading: 92,
          speed: 14,
        },
        timestamp: timestamp++,
      } as GeolocationPosition)
    }
    const report = (meters: number, accuracy = 10, lon = 0) => {
      const position = sampleRoute(liveRoute, meters)
      atPosition(position.lat, position.lon + lon, accuracy)
    }
    const deny = () => error({ code: 1 } as GeolocationPositionError)
    return { events, engine, clearWatch, report, atPosition, deny }
  }

  it('tracks geodesic progress with a smooth route preview', () => {
    const point = sampleRoute(liveRoute, 460)
    expect(matchPosition(liveRoute, point).progress).toBeCloseTo(460, 3)
    expect(bearing(liveRoute.points[0], sampleRoute(liveRoute, 8))).toBeLessThan(10)
    expect(distance(start, start)).toBe(0)
    expect(distance({ lat: 0, lon: 179.999 }, { lat: 0, lon: -179.999 })).toBeCloseTo(222.39, 1)
  })

  it('simulates movement only on request, pauses, resumes and arrives exactly once', () => {
    vi.useFakeTimers()
    const { events, engine } = session()
    engine.start('live')
    expect(engine.snapshot().mode).toBe('preview')
    expect(events).toEqual([])
    engine.start('simulation')
    vi.advanceTimersByTime(8500)
    expect(events).toEqual(['junction', 'keep-right'])
    const progress = engine.snapshot().progress
    expect(progress).toBeGreaterThan(110)
    engine.pause()
    vi.advanceTimersByTime(1000)
    expect(engine.snapshot().progress).toBe(progress)
    engine.setRate(4)
    engine.resume()
    vi.advanceTimersByTime(120000)
    expect(engine.snapshot().mode).toBe('arrived')
    expect(events.filter((e) => e === 'arrived')).toHaveLength(1)
    expect(events).toContain('approaching')
    expect(events).toContain('exit-highway')
    expect(vi.getTimerCount()).toBe(0)
    engine.stop()
    expect(engine.snapshot().progress).toBe(0)
  })

  it('handles user denial and clears the watch on stopping', async () => {
    const { engine, deny, clearWatch } = session()
    await expect(locate()).rejects.toThrow('permission denied')
    engine.preview(liveRoute)
    engine.start('live')
    deny()
    expect(engine.snapshot()).toMatchObject({ gps: 'denied', mode: 'preview' })
    expect(clearWatch).toHaveBeenCalledWith(845)
  })

  it('avoids declaring arrival from inaccurate GPS and discards stale callbacks', () => {
    const { engine, report, clearWatch } = session()
    engine.preview(liveRoute)
    engine.start('live')
    report(125)
    expect(guidance(engine.snapshot())).toMatchObject({ gps: 'tracking', heading: 92, speed: 14 })
    report(liveRoute.meters, 140)
    expect(engine.snapshot()).toMatchObject({ gps: 'inaccurate', mode: 'live' })
    report(liveRoute.meters)
    expect(engine.snapshot().mode).toBe('arrived')
    expect(clearWatch).toHaveBeenCalledOnce()
    engine.stop()
    report(5)
    expect(engine.snapshot().mode).toBe('preview')
  })

  it('recovers from temporary deviation and ignores a late reroute after stopping', async () => {
    const fetch = vi.fn(async () => Response.json(routeResponse()))
    vi.stubGlobal('fetch', fetch)
    const { engine, report, events } = session()
    engine.preview(liveRoute)
    engine.start('live')
    report(20)
    report(21, 5, 0.0005)
    expect(engine.snapshot().offRoute).toBe(true)
    report(31)
    expect(engine.snapshot().offRoute).toBe(false)
    report(35, 5, 0.003)
    expect(events).toContain('recalculating')
    engine.stop()
    await Promise.resolve()
    expect(engine.snapshot()).toMatchObject({ route: liveRoute, mode: 'preview', rerouting: false })
  })

  it('starts a new route on persistent deviation and rematches the latest fix', async () => {
    const fetch = vi.fn(async () => Response.json(routeResponse()))
    vi.stubGlobal('fetch', fetch)
    const { engine, report, atPosition } = session()
    engine.preview(liveRoute)
    engine.start('live')
    report(2)
    const first = decodePolyline(routeResponse().trip.legs[0].shape)[0]
    report(10, 5, 0.0005)
    report(12, 5, 0.0005)
    expect(engine.snapshot().rerouting).toBe(false)
    report(13, 5, 0.0005)
    expect(engine.snapshot().rerouting).toBe(true)
    atPosition(first.lat, first.lon, 7)
    await vi.waitFor(() => expect(engine.snapshot().rerouting).toBe(false), { timeout: 2500 })
    expect(fetch).toHaveBeenCalledOnce()
    expect(engine.snapshot().route.points[0]).toEqual(first)
    expect(engine.snapshot().offRoute).toBe(false)
    expect(engine.snapshot().progress).toBeCloseTo(0)
    engine.stop()
  })
})
