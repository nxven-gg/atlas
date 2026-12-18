import { describe, expect, it } from 'vitest'
import type { Map as MapLibre } from 'maplibre-gl'
import type { Route } from '../types'
import { cumulativeDistances } from '../navigation/geo'
import { branchesFor } from '../world/branches'
import { RoadPath, toLocal } from '../world/path'
import { ThemeManager } from '../world/themes'
import { enrich } from './context'

const start = { lat: 3.15, lon: 101.7, name: 'Start' }
const split = { ...start, lat: start.lat + 0.001 }
const right = { ...split, lat: split.lat + 0.001, lon: split.lon + 0.001, name: 'Right' }
const points = [start, split, right]
const distances = cumulativeDistances(points)
const route: Route = {
  points, distances, origin: start, destination: right, seconds: 60, meters: distances[2],
  maneuvers: [{ at: distances[1], event: 'keep-right', instruction: 'Keep right' }],
  junctions: [{ at: distances[1], headings: [315] }],
}
const line = (kind: string, coordinates: number[][]) => ({
  properties: { class: kind }, geometry: { type: 'LineString', coordinates },
})
function mapWith(...features: ReturnType<typeof line>[]) {
  return {
    getStyle: () => ({ layers: [{ source: 'streets', 'source-layer': 'transportation' }] }),
    getSource: (source: string) => source === 'streets',
    querySourceFeatures: () => features,
  } as unknown as MapLibre
}

describe('roads around a right fork', () => {
  it('keeps the other exit in dense tiles, opens the curb and avoids duplicating the route or ramp', () => {
    const extra = Array.from({ length: 120 }, (_, i) => {
      const y = split.lat - i / 100000
      return line('service', [[101.701, y], [101.702, y]])
    })
    const main = line('motorway', points.map(p => [p.lon, p.lat]))
    const exit = line('motorway_link', [[split.lon, split.lat], [101.699, right.lat]])
    const result = enrich(route, mapWith(...extra, main, exit, exit), split)
    expect(result.roads).toHaveLength(121)
    const path = new RoadPath(result, distances[1])
    const { chains, occupied } = branchesFor(result, path, 0, route.meters)
    expect(chains).toHaveLength(121)
    expect(occupied(-7, 0, -7)).toBe(true)
    expect(occupied(-7, 6, -7)).toBe(false)
    expect(path.at(distances[1]+25).x).toBeGreaterThan(15)
  })

  it('keeps rejoining branches with identical endpoints and a long road crossing the scene', () => {
    const a = [start.lon, start.lat], b = [split.lon, split.lat]
    const result = enrich(route, mapWith(
      line('trunk_link', [a, [101.6998, 3.1502], [101.7, 3.1505], b]),
      line('primary_link', [a, [101.7002, 3.1502], [101.7, 3.1505], b]),
      line('secondary', [[101.69, 3.1504], [101.71, 3.1504]]),
      line('path', [a, [101.699, 3.15]]),
    ), split)
    expect(result.roads).toHaveLength(3)
  })

  it('uses the mapped heading without tiles and never guesses a missing fork', () => {
    const path = new RoadPath(route, 0)
    const { chains } = branchesFor(route, path, 0, route.meters)
    expect(chains).toHaveLength(1)
    expect(chains[0][1].x).toBeLessThan(-20)
    expect(chains[0][1].z).toBeLessThan(toLocal(start, split).z)
    expect(branchesFor({ ...route, junctions: [] }, path, 0, route.meters).chains).toEqual([])
    expect(branchesFor(route, path, 0, 60).chains).toEqual([])
  })

  it('keeps the selected route blue in every theme', () => {
    for (const { id } of ThemeManager.list) for (const night of [false, true]) {
      expect(ThemeManager.resolve(id, night).ribbon).toBe(night ? '#1452f4' : '#095eea')
    }
  })
})
