import { describe, expect, it } from 'vitest'
import type { Point, Route } from '../types'
import { cumulativeDistances } from './geo'
import { estimateTolls, formatRM, routeVia } from './tolls'

function makeRoute(points: Point[], extra?: Partial<Route>): Route {
  const distances = cumulativeDistances(points)
  const meters = distances.at(-1)!
  return {
    origin: { ...points[0], name: 'Start' },
    destination: { ...points.at(-1)!, name: 'End' },
    points,
    distances,
    meters,
    seconds: Math.round(meters / 18),
    maneuvers: [{ at: meters, event: 'arrived', instruction: 'Arrived.' }],
    ...extra,
  }
}

describe('Malaysian toll estimation', () => {
  it('detects open-system Klang Valley plazas along KESAS and LDP', () => {
    // Route passing through Kemuning (KESAS RM 2.00) and Sunway (KESAS RM 2.00)
    const route = makeRoute(
      [
        { lat: 3.0056, lon: 101.52 },
        { lat: 3.0056, lon: 101.5313 }, // Kemuning plaza
        { lat: 3.0637, lon: 101.6095 }, // Sunway plaza
        { lat: 3.07, lon: 101.63 },
      ],
      {
        hasToll: true,
        segments: [
          { start: 0, end: 15000, name: 'Lebuhraya Shah Alam (KESAS)', toll: true },
        ],
      },
    )
    const toll = estimateTolls(route)
    expect(toll.hasToll).toBe(true)
    expect(toll.estimatedRM).toBeCloseTo(4.0, 2)
    expect(toll.plazas).toEqual(['Kemuning (KESAS)', 'Sunway (KESAS)'])
    expect(formatRM(toll.estimatedRM)).toBe('RM 4.00')
    expect(routeVia(route)).toBe('Lebuhraya Shah Alam (KESAS)')
  })

  it('estimates closed-system PLUS highway toll fees by tolled distance', () => {
    const route = makeRoute(
      [
        { lat: 3.0, lon: 101.7 },
        { lat: 2.72, lon: 101.94 }, // ~40 km south along PLUS
      ],
      {
        hasToll: true,
        segments: [
          { start: 0, end: 38000, name: 'Lebuhraya Utara-Selatan (PLUS)', toll: true },
        ],
      },
    )
    const toll = estimateTolls(route)
    expect(toll.hasToll).toBe(true)
    expect(toll.highways).toContain('PLUS')
    expect(toll.estimatedRM).toBeGreaterThan(4.5)
    expect(toll.estimatedRM).toBeLessThan(6.5)
  })

  it('reports zero tolls for toll-free routes', () => {
    const route = makeRoute(
      [
        { lat: 3.141, lon: 101.702 },
        { lat: 3.152, lon: 101.712 },
      ],
      {
        hasToll: false,
        segments: [{ start: 0, end: 1600, name: 'Jalan Ampang', toll: false }],
      },
    )
    const toll = estimateTolls(route)
    expect(toll.hasToll).toBe(false)
    expect(toll.estimatedRM).toBe(0)
    expect(toll.plazas).toEqual([])
  })
})
