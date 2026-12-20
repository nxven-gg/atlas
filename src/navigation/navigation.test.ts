import { afterEach, describe, expect, it, vi } from 'vitest'
import { PbfWriter } from 'pbf'
import type { Route, VoiceEvent } from '../types'
import { arrivalSide } from './arrival'
import { assertDomesticRoute } from './domestic'
import { guidance, Navigator } from './engine'
import { bearing, cumulativeDistances, distance, matchPosition, remainingSeconds, sampleRoute } from './geo'
import { locate } from './geolocation'
import { providerClient } from './http'
import { calculateRoute, parsePlaces, searchPlaces } from './providers'
import * as routing from './providers'
import { decodePolyline, parseTrip } from './valhalla'
import { encodeRoute, parseBinaryTrip } from './valhallaPbf'

const settings = { avoidTolls: true, avoidHighways: false }
const start = { name: 'Origin', lat: 3.141, lon: 101.702 }
const end = { name: 'Destination', lat: 3.145, lon: 101.704 }
const points = [start, { ...end, lon: start.lon }]
const distances = cumulativeDistances(points)
const liveRoute: Route = {
  ...parseTrip(routeResponse(), start, points[1]),
  points,
  distances,
  times: [0, 60],
  seconds: 60,
  meters: distances[1],
  maneuvers: [
    { at: 180, event: 'right', instruction: 'Turn right.' },
    { at: distances[1], event: 'arrived', instruction: 'You have arrived.' },
  ],
}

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

function binaryResponse(countries = ['MY'], crossesBorder = false) {
  const api = new PbfWriter()
  function leg(section: number, body: (writer: PbfWriter) => void) {
    api.writeMessage(
      section,
      (_, routes) => {
        routes.writeMessage(
          1,
          (_, route) => {
            route.writeMessage(1, (_, data) => body(data), null)
          },
          null,
        )
      },
      null,
    )
  }
  leg(2, (graph) => {
    for (const [index, limit] of [50, 255, 0].entries()) {
      graph.writeMessage(
        6,
        (_, node) => {
          node.writeMessage(
            1,
            (_, edge) => {
              edge.writeVarintField(7, index)
              edge.writeVarintField(8, index + 1)
              edge.writeVarintField(31, index === 0 ? 2 : 1)
              edge.writeVarintField(36, limit)
              if (crossesBorder && index === 1) edge.writeBooleanField(58, true)
              if (index === 1) edge.writeBooleanField(13, true)
              if (index === 2) edge.writeBooleanField(14, true)
              if (index !== 0) return
              edge.writeMessage(1, (_, name) => name.writeStringField(1, 'Jalan Perak'), null)
              for (const mask of [8, 64]) {
                edge.writeMessage(
                  42,
                  (_, lane) => {
                    lane.writeVarintField(1, mask)
                    if (mask === 64) {
                      lane.writeVarintField(2, 2)
                      lane.writeVarintField(3, mask)
                    }
                  },
                  null,
                )
              }
            },
            null,
          )
          if (index === 1 && countries.length > 1) node.writeVarintField(3, 1)
          if (index === 1) {
            node.writeBooleanField(21, true)
            for (const [angle, drive, use] of [[0, 1, 1], [0, 1, 1], [270, 2, 0], [70, 0, 25]]) {
              node.writeMessage(2, (_, other) => {
                if (angle) other.writeVarintField(1, angle)
                other.writeVarintField(4, drive)
                other.writeVarintField(7, use)
              }, null)
            }
          }
        },
        null,
      )
    }
    for (const code of countries) graph.writeMessage(7, (_, admin) => admin.writeStringField(1, code), null)
  })
  leg(3, (directions) => {
    const { shape, maneuvers } = routeResponse().trip.legs[0]
    directions.writeMessage(5, (_, summary) => summary.writeDoubleField(2, 120), null)
    directions.writeStringField(7, shape)
    for (const step of maneuvers) {
      directions.writeMessage(
        6,
        (_, maneuver) => {
          maneuver.writeVarintField(1, step.type)
          maneuver.writeStringField(2, step.instruction)
          maneuver.writeDoubleField(5, step.time)
          maneuver.writeVarintField(8, step.begin_shape_index)
          maneuver.writeVarintField(9, step.end_shape_index)
          maneuver.writeVarintField(29, step.begin_shape_index)
        },
        null,
      )
    }
  })
  return api.finish().slice()
}

afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('routing and search', () => {
  it('respects Valhalla country metadata and crossing flags without rejecting state boundaries', () => {
    const domestic = parseBinaryTrip(binaryResponse(['MY', 'MY']), start, end)
    expect(domestic.countries).toEqual(['MY'])
    expect(() => assertDomesticRoute(domestic)).not.toThrow()
    const international = parseBinaryTrip(binaryResponse(['MY', 'BN']), start, end)
    expect(international.countries).toEqual(['MY', 'BN'])
    expect(() => assertDomesticRoute(international)).toThrow('leaves Malaysia')
    const crossing = parseBinaryTrip(binaryResponse(['MY'], true), start, end)
    expect(crossing.crossesBorder).toBe(true)
    expect(() => assertDomesticRoute(crossing)).toThrow('leaves Malaysia')
  })

  it('never retries an international route in a less detailed format', async () => {
    vi.resetModules()
    const { calculateRoute } = await import('./providers')
    const fetch = vi.fn(async () => new Response(binaryResponse(['MY', 'BN'])))
    vi.stubGlobal('fetch', fetch)
    await expect(calculateRoute(start, end, settings)).rejects.toThrow('leaves Malaysia')
    expect(fetch).toHaveBeenCalledOnce()
  })

  it('reads edge lane guidance, structures and known speed limits from Valhalla PBF', () => {
    const route = parseBinaryTrip(binaryResponse(), start, end)
    expect(route.junctions).toEqual([{ at: route.distances[1], headings: [0, 270] }])
    expect(route.signals).toEqual([route.distances[1]])
    expect(route.maneuvers[0].laneStart).toBe(0)
    expect(route.segments?.[0]).toMatchObject({ name: 'Jalan Perak', lanes: 2, speedLimit: 50 })
    expect(route.segments?.[1]).toMatchObject({ tunnel: true, speedLimit: undefined })
    expect(route.segments?.[2]).toMatchObject({ bridge: true, speedLimit: undefined })
    expect(route.maneuvers[0].lanes).toMatchObject([
      { directions: ['left'], recommended: false },
      { directions: ['right'], recommended: true },
    ])
    expect(route.times).toEqual([0, 20, 60, 120])
  })

  it('keeps the starting road, roundabout direction and exit number', () => {
    const data = routeResponse()
    const { maneuvers } = data.trip.legs[0]
    Object.assign(maneuvers[0], { street_names: ['Jalan Bangsar'] })
    Object.assign(maneuvers[1], { type: 26, roundabout_exit_count: 3 })
    maneuvers[2].type = 27
    const route = parseTrip(data, start, end)
    expect(route.startRoad).toBe('Jalan Bangsar')
    expect(route.maneuvers[0]).toMatchObject({ roundabout: 'enter', roundaboutExit: 3 })
    expect(route.maneuvers[1].roundabout).toBe('exit')
  })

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
    expect(route).toMatchObject({ origin: start, destination: end })
    await calculateRoute(start, end, settings)
    expect(fetch).toHaveBeenCalledTimes(1)
    const init = fetch.mock.calls[0][1]
    expect(init.body).toEqual(encodeRoute(start, end, settings))
    expect(new TextDecoder().decode(init.body as Uint8Array)).not.toContain('Destination')
    expect(init.headers).toHaveProperty('Content-Type', 'application/x-protobuf')
    expect(init.headers).toHaveProperty('X-Client-Id')
  })

  it('falls back to JSON at the same endpoint when binary routing is unsupported', async () => {
    vi.resetModules()
    const { calculateRoute } = await import('./providers')
    vi.useFakeTimers()
    const fetch = vi.fn(async (_url: string, _request: RequestInit) => Response.json(routeResponse()))
    fetch.mockResolvedValueOnce(new Response(null, { status: 415 }))
    vi.stubGlobal('fetch', fetch)
    const trip = calculateRoute(end, start, settings)
    await vi.advanceTimersByTimeAsync(3000)
    expect(await trip).toMatchObject({ origin: end, destination: start })
    expect(fetch).toHaveBeenCalledTimes(2)
    expect(fetch.mock.calls[0][0]).toBe(fetch.mock.calls[1][0])
    const init = fetch.mock.calls[1][1]
    expect(JSON.parse(init.body as string)).toMatchObject({
      costing: 'auto',
      turn_lanes: true,
      shape_format: 'polyline6',
      costing_options: { auto: { use_tolls: 0 } },
    })
    expect(init.body).not.toContain('Destination')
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

describe('destination side', () => {
  it('detects clear lateral offsets and ignores ambiguous pins', () => {
    const pin = (lon: number, lat = 0) => arrivalSide({ ...liveRoute,
      destination: { ...end, lat: points[1].lat + lat, lon: points[1].lon + lon } })
    expect(pin(-0.00012)).toBe('left')
    expect(pin(0.00015)).toBe('right')
    expect(pin(0.00002)).toBeUndefined()
    expect(pin(0.00008, 0.0003)).toBeUndefined()
    expect(pin(0.001)).toBeUndefined()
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
    let timestamp = Date.now() - 1000
    vi.stubGlobal('navigator', { geolocation })
    const atPosition = (latitude: number, longitude: number, accuracy: number, heading = 92, interval = 1, speed = 14) => {
      timestamp += interval
      success({
        coords: {
          latitude,
          longitude,
          accuracy,
          heading,
          speed,
        },
        timestamp,
      } as GeolocationPosition)
    }
    const report = (meters: number, accuracy = 10, lon = 0) => {
      const position = sampleRoute(liveRoute, meters)
      atPosition(position.lat, position.lon + lon, accuracy)
    }
    const deny = () => error({ code: 1 } as GeolocationPositionError)
    return { events, engine, clearWatch, report, atPosition, deny }
  }

  it('announces the motorway exit once in advance and again on approach', () => {
    const { engine, events, atPosition } = session()
    const points = [start, { ...start, lat: start.lat + 0.015 }]
    const distances = cumulativeDistances(points)
    const route: Route = {
      ...liveRoute, points, distances, meters: distances[1], destination: points[1],
      maneuvers: [
        { at: 1000, event: 'exit-highway', instruction: 'Exit left.', side: 'left' },
        { at: distances[1], event: 'arrived', instruction: 'Arrived.' },
      ],
    }
    engine.preview(route)
    engine.start()
    for (const d of [0, 50, 100, 500, 850]) {
      const p = sampleRoute(route, d)
      atPosition(p.lat, p.lon, 4, 0, 1, 28)
    }
    expect(events).toEqual(['junction', 'exit-highway'])
    engine.stop()
  })

  it('tracks geodesic progress with a smooth route preview', () => {
    const point = sampleRoute(liveRoute, 360)
    expect(matchPosition(liveRoute, point).progress).toBeCloseTo(360, 3)
    expect(bearing(liveRoute.points[0], sampleRoute(liveRoute, 8))).toBeLessThan(10)
    expect(distance(start, start)).toBe(0)
    expect(distance({ lat: 0, lon: 179.999 }, { lat: 0, lon: -179.999 })).toBeCloseTo(222.39, 1)
  })

  it('matches the right road deep into a long trip and on either side of the date line', () => {
    const points = Array.from({ length: 24001 }, (_, i) => ({
      lat: 3 + Math.sin(i / 240) * 0.01,
      lon: ((177 + i * 0.00025 + 180) % 360) - 180,
    }))
    const distances = cumulativeDistances(points)
    const route = { ...liveRoute, points, distances, meters: distances.at(-1)! }
    for (const index of [1, 5000, 11999, 12000, 20905, 24000]) {
      const fix = matchPosition(route, points[index])
      expect(fix.progress).toBeCloseTo(distances[index], 3)
      expect(fix.offset).toBeCloseTo(0, 4)
    }
  })

  it('resolves an overlapping return leg with a moving GPS heading', () => {
    const points = [start, { ...start, lon: start.lon + 0.002 }, start]
    const route = { ...liveRoute, points, distances: cumulativeDistances(points) }
    const fix = { ...start, lon: start.lon + 0.001 }
    expect(matchPosition(route, fix, undefined, 90).progress).toBeCloseTo(route.distances[1] / 2)
    expect(matchPosition(route, fix, undefined, 270).progress).toBeCloseTo(route.distances[1] * 1.5)
  })

  it('suppresses stale GPS readings and off-route speed signs', () => {
    vi.useFakeTimers()
    const route = parseBinaryTrip(binaryResponse(), start, end)
    const { engine, atPosition } = session()
    engine.preview(route)
    engine.start()
    const { lat, lon } = route.points[0]
    atPosition(lat, lon, 6)
    expect(guidance(engine.snapshot()!)).toMatchObject({
      currentRoad: 'Jalan Perak',
      laneCount: 2,
      speedLimit: 50,
    })
    atPosition(lat + 0.0005, lon, 6)
    expect(guidance(engine.snapshot()!)).toMatchObject({ offRoute: true, speedLimit: undefined })
    vi.advanceTimersByTime(22_000)
    const final = route.points.at(-1)!
    atPosition(final.lat, final.lon, 8)
    expect(guidance(engine.snapshot()!)).toMatchObject({ mode: 'live', gps: 'unavailable', speed: null })
    engine.stop()
  })

  it('recalculates after sustained travel backwards along the same road', () => {
    const { engine, atPosition, events } = session()
    engine.preview(liveRoute)
    engine.start()
    for (const meters of [95, 57, 44, 30]) {
      const fix = sampleRoute(liveRoute, meters)
      const heading = bearing(fix, sampleRoute(liveRoute, meters - 5))
      atPosition(fix.lat, fix.lon, 5, heading)
    }
    expect(events).toContain('recalculating')
    engine.stop()
  })

  it('starts empty and cannot advance without GPS, even with a route selected', () => {
    vi.useFakeTimers()
    const { events, engine, report, clearWatch } = session()
    expect(engine.snapshot()).toBeNull()
    engine.start()
    expect(engine.snapshot()).toBeNull()
    engine.preview(liveRoute)
    expect(engine.snapshot()).toMatchObject({ mode: 'preview', progress: 0 })
    engine.start()
    vi.advanceTimersByTime(120000)
    expect(engine.snapshot()).toMatchObject({ mode: 'live', gps: 'requesting', progress: 0 })
    expect(events).toEqual([])
    engine.stop()
    report(80)
    expect(engine.snapshot()).toBeNull()
    expect(clearWatch).toHaveBeenCalledOnce()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('preserves a manual start when the device is far away or already near the destination', () => {
    const fetch = vi.fn()
    vi.stubGlobal('fetch', fetch)
    const { events, engine, report, atPosition } = session()
    engine.preview(liveRoute)
    engine.start()
    atPosition(4.6, 101.08, 5)
    expect(engine.snapshot()?.error).toContain('selected start')
    // Still too far from the road, even though the endpoint is close.
    for (let i = 0; i < 4; i++) report(20, 5, 0.0005)
    report(190)
    report(liveRoute.meters)
    expect(engine.snapshot()).toMatchObject({
      waitingForStart: true,
      route: liveRoute,
      mode: 'live',
      progress: 0,
      offRoute: false,
      rerouting: false,
    })
    expect(fetch).not.toHaveBeenCalled()
    expect(events).toEqual([])
    report(2)
    expect(engine.snapshot()).toMatchObject({ waitingForStart: false, gps: 'tracking', error: null })
    report(130)
    report(liveRoute.meters - 60)
    report(liveRoute.meters)
    report(liveRoute.meters)
    expect(engine.snapshot()?.mode).toBe('arrived')
    expect(events).toEqual(['junction', 'right', 'approaching', 'arrived'])
    engine.stop()
  })

  it('allows an explicit current location trip to match a newer GPS position', () => {
    const { engine, report } = session()
    engine.preview({ ...liveRoute, origin: { ...start, name: 'Current location', device: true } })
    engine.start()
    report(125)
    expect(engine.snapshot()?.progress).toBeCloseTo(125)
    expect(engine.snapshot()?.waitingForStart).toBe(false)
    engine.stop()
  })

  it('pauses cues and routing outside Malaysia and resumes on a domestic GPS fix', async () => {
    const fetch = vi.fn()
    vi.stubGlobal('fetch', fetch)
    const { engine, report, atPosition, events } = session()
    engine.preview(liveRoute)
    engine.start()
    report(5)
    const progress = engine.snapshot()?.progress
    events.length = 0
    for (let i = 0; i < 4; i++) atPosition(1.3, 103.8, 6)
    await Promise.resolve()
    expect(guidance(engine.snapshot()!)).toMatchObject({
      gps: 'outside',
      fix: null,
      rerouting: false,
      currentRoad: undefined,
      speedLimit: undefined,
      progress,
    })
    expect(fetch).not.toHaveBeenCalled()
    expect(events).toEqual([])
    report(140)
    expect(engine.snapshot()).toMatchObject({ gps: 'tracking', error: null })
    expect(events).toEqual(['right'])
    engine.stop()
  })

  it('handles user denial and clears the watch on stopping', async () => {
    const { engine, deny, clearWatch } = session()
    await expect(locate()).rejects.toThrow('permission denied')
    engine.preview(liveRoute)
    engine.start()
    deny()
    expect(engine.snapshot()).toMatchObject({ gps: 'denied', mode: 'preview' })
    expect(clearWatch).toHaveBeenCalledWith(845)
  })

  it('avoids declaring arrival from inaccurate GPS and discards stale callbacks', () => {
    const { engine, report, clearWatch } = session()
    engine.preview(liveRoute)
    engine.start()
    report(25)
    expect(guidance(engine.snapshot()!)).toMatchObject({ gps: 'tracking', heading: 92, speed: 14 })
    report(liveRoute.meters, 140)
    expect(engine.snapshot()).toMatchObject({ gps: 'inaccurate', mode: 'live' })
    report(liveRoute.meters)
    expect(engine.snapshot()?.mode).toBe('arrived')
    expect(clearWatch).toHaveBeenCalledOnce()
    engine.stop()
    report(5)
    expect(engine.snapshot()).toBeNull()
  })

  it('recovers from temporary deviation and ignores a late reroute after stopping', async () => {
    const fetch = vi.fn(async () => Response.json(routeResponse()))
    vi.stubGlobal('fetch', fetch)
    const { engine, report, events } = session()
    engine.preview(liveRoute)
    engine.start()
    report(20)
    report(21, 5, 0.0005)
    expect(engine.snapshot()?.offRoute).toBe(true)
    report(31)
    expect(engine.snapshot()?.offRoute).toBe(false)
    report(35, 5, 0.003)
    expect(events).toContain('recalculating')
    engine.stop()
    await Promise.resolve()
    expect(engine.snapshot()).toBeNull()
  })

  it('immediately reroutes past a shallow exit before hitting the usual 17 m threshold', () => {
    const calculate = vi.spyOn(routing, 'calculateRoute').mockImplementation(() => new Promise(() => {}))
    const { engine, atPosition } = session()
    const split = { ...start, lat: start.lat + 0.0006 }
    const end = { ...split, lat: split.lat + 0.002, lon: split.lon + 0.001 }
    const points = [start, split, end]
    const distances = cumulativeDistances(points)
    engine.preview({ ...liveRoute, points, distances, meters: distances[2], destination: end,
      maneuvers: [
        { at: distances[1], event: 'exit-highway', instruction: 'Exit right.', side: 'right' },
        { at: distances[2], event: 'arrived', instruction: 'Arrived.' },
      ] })
    engine.start()
    atPosition(split.lat - 0.00012, start.lon, 4, 0, 1, 20)
    atPosition(split.lat + 0.00006, start.lon, 4, 0, 900, 20)
    expect(calculate).not.toHaveBeenCalled()
    atPosition(split.lat + 0.00024, start.lon, 4, 0, 900, 20)
    expect(engine.snapshot()?.rerouting).toBe(true)
    expect(calculate).toHaveBeenCalledTimes(1)
    engine.stop()
    calculate.mockRestore()
  })

  it('moves onto the correct outgoing arm even with a delayed heading', () => {
    const { engine, atPosition } = session()
    const corner = { ...start, lat: start.lat + 0.001 }
    const points = [start, corner, { ...corner, lon: start.lon + 0.001 }]
    const distances = cumulativeDistances(points)
    engine.preview({ ...liveRoute, points, distances, meters: distances[2],
      maneuvers: liveRoute.maneuvers.map((m,i) => ({ ...m, at: distances[i+1] })) })
    engine.start()
    atPosition(corner.lat - 0.00012, start.lon, 4, 0)
    atPosition(corner.lat, start.lon + 0.00008, 4, 0, 999)
    const nav = guidance(engine.snapshot()!)
    expect(nav.progress).toBeGreaterThan(distances[1] + 8)
    expect(nav.heading).toBeCloseTo(90)
    expect(nav.next.event).toBe('arrived')
    engine.stop()
  })

  it('starts recovery on the first clear deviation and suppresses requests offline', () => {
    const { engine, atPosition, events } = session()
    vi.stubGlobal('fetch', vi.fn())
    engine.preview(liveRoute)
    engine.start()
    atPosition(start.lat, start.lon, 4, 0)
    Object.defineProperty(navigator, 'onLine', { value: false, configurable: true })
    atPosition(start.lat, start.lon + 0.00012, 4, 90, 950)
    expect(engine.snapshot()).toMatchObject({ offRoute: true, rerouting: false })
    expect(events).not.toContain('recalculating')
    atPosition(start.lat, start.lon, 4, 0)
    Object.defineProperty(navigator, 'onLine', { value: true })
    atPosition(start.lat, start.lon + 0.00012, 4, 90, 950)
    expect(engine.snapshot()?.rerouting).toBe(true)
    expect(events).toContain('recalculating')
    engine.stop()
  })

  it('keeps the estimate and actual parking position until the driver reaches the start road', async () => {
    vi.useFakeTimers()
    const calculate = vi.spyOn(routing, 'calculateRoute').mockRejectedValue(new Error('Unexpected reroute'))
    const { engine, events, atPosition } = session()
    const origin = { ...start, device: true, lon: start.lon - 0.00021 }
    engine.preview({ ...liveRoute, origin })
    engine.start()
    atPosition(origin.lat, origin.lon, 3, 0, 1, 0)
    await vi.advanceTimersByTimeAsync(5000)
    expect(guidance(engine.snapshot()!)).toMatchObject({
      joiningStart: true, offRoute: false, seconds: 60, speed: 0, currentRoad: undefined,
      position: { lon: origin.lon }, progress: 0,
    })
    expect(guidance(engine.snapshot()!).startDistance).toBeCloseTo(23, 0)
    expect(events).toEqual([])
    expect(calculate).not.toHaveBeenCalled()
    atPosition(start.lat, start.lon, 3, 0, 5000, 3)
    expect(engine.snapshot()).toMatchObject({ joiningStart: false, offRoute: false, gps: 'tracking' })
    expect(events).toContain('junction')
    engine.stop()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('retries without another GPS callback and accepts a new route beginning at a nearby road', async () => {
    vi.useFakeTimers()
    const { engine, atPosition, report } = session()
    const here = { ...start, device: true, lon: start.lon + 0.00055 }
    const snapped = points.map(p => ({ ...p, lon: here.lon + 0.0002 }))
    const replacement = { ...liveRoute, origin: here, points: snapped }
    const calculate = vi.spyOn(routing, 'calculateRoute')
      .mockRejectedValueOnce(new Error('Temporary outage'))
      .mockResolvedValue(replacement)
    engine.preview(liveRoute)
    engine.start()
    report(100)
    atPosition(here.lat, here.lon, 3, 0, 1000, 0)
    expect(engine.snapshot()?.offRoute).toBe(true)
    expect(calculate).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1001)
    expect(engine.snapshot()?.error).toBe('Temporary outage')
    await vi.advanceTimersByTimeAsync(3000)
    expect(calculate).toHaveBeenCalledTimes(2)
    expect(engine.snapshot()).toMatchObject({ joiningStart: true, offRoute: false, error: null })
    await vi.advanceTimersByTimeAsync(4000)
    expect(calculate).toHaveBeenCalledTimes(2)
    atPosition(snapped[0].lat, snapped[0].lon, 3, 0, 8000, 2)
    expect(engine.snapshot()).toMatchObject({ joiningStart: false, offRoute: false, route: replacement })
    engine.stop()
  })

  it('retries on reconnect and cancels the scheduled retry on rejoining the route', async () => {
    vi.useFakeTimers()
    const target = new EventTarget()
    vi.stubGlobal('addEventListener', target.addEventListener.bind(target))
    vi.stubGlobal('removeEventListener', target.removeEventListener.bind(target))
    const calculate = vi.spyOn(routing, 'calculateRoute').mockRejectedValue(new Error('Try later'))
    const { engine, report } = session()
    Object.defineProperty(navigator, 'onLine', { value: false, configurable: true })
    engine.preview(liveRoute)
    engine.start()
    report(80)
    report(81, 4, 0.0005)
    await vi.advanceTimersByTimeAsync(2000)
    expect(calculate).not.toHaveBeenCalled()
    Object.defineProperty(navigator, 'onLine', { value: true })
    target.dispatchEvent(new Event('online'))
    await vi.advanceTimersByTimeAsync(1)
    expect(calculate).toHaveBeenCalledOnce()
    report(82)
    await vi.advanceTimersByTimeAsync(5000)
    expect(calculate).toHaveBeenCalledOnce()
    engine.stop()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('allows one manual retry at a time and never sends a stale or cancelled position', async () => {
    vi.useFakeTimers()
    const { engine, report } = session()
    const calculate = vi.spyOn(routing, 'calculateRoute').mockRejectedValue(new Error('No route'))
    engine.preview(liveRoute)
    engine.start()
    report(80)
    report(85, 4, 0.0004)
    engine.retryRoute()
    engine.retryRoute()
    await vi.advanceTimersByTimeAsync(1001)
    expect(calculate).toHaveBeenCalledOnce()
    await vi.advanceTimersByTimeAsync(20000)
    const count = calculate.mock.calls.length
    expect(engine.snapshot()?.gps).toBe('unavailable')
    engine.retryRoute()
    await vi.advanceTimersByTimeAsync(30000)
    expect(calculate).toHaveBeenCalledTimes(count)
    engine.stop()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('starts a new route quickly on persistent deviation and rematches the latest fix', async () => {
    const fetch = vi.fn(async () => Response.json(routeResponse()))
    vi.stubGlobal('fetch', fetch)
    const { engine, report, atPosition } = session()
    engine.preview(liveRoute)
    engine.start()
    report(2)
    const first = decodePolyline(routeResponse().trip.legs[0].shape)[0]
    report(10, 5, 0.0005)
    expect(engine.snapshot()?.rerouting).toBe(false)
    report(12, 5, 0.0005)
    expect(engine.snapshot()?.rerouting).toBe(true)
    atPosition(first.lat, first.lon, 7)
    await vi.waitFor(() => expect(engine.snapshot()?.rerouting).toBe(false), { timeout: 2500 })
    expect(fetch).toHaveBeenCalledOnce()
    expect(engine.snapshot()?.route.points[0]).toEqual(first)
    expect(engine.snapshot()?.offRoute).toBe(false)
    expect(engine.snapshot()?.progress).toBeCloseTo(0)
    engine.stop()
  })
})
