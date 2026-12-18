import { describe, expect, it } from 'vitest'
import { isNight, malaysiaTime } from '../time'
import { defaultCamera } from '../storage'
import { followFraming } from '../world/framing'
import { splitPreview } from './preview'
import { RoadPath } from '../world/path'
import type { Route } from '../types'
import { cumulativeDistances } from './geo'
import { displayProgress, travelFix } from './motion'
import { forwardRoute } from './providers'
import { rankResults } from './shops'
import { lanesFor } from './valhalla'
import { laneApproach } from './valhallaPbf'

const start = { name: 'Start', lat: 3.141, lon: 101.702 }
const corner = { ...start, lat: start.lat + 0.001 }
const destination = { ...corner, name: 'End', lon: corner.lon + 0.001 }
const points = [start, corner, destination]
const distances = cumulativeDistances(points)
const at = distances[1]
const route: Route = {
  points, distances, meters: distances[2], seconds: 60, origin: start, destination,
  maneuvers: [{ at, event: 'right', instruction: 'Turn right.' }],
  segments: [{ start: 0, end: at, lanes: 2 }],
}

describe('driving display', () => {
  it('compresses the last 24 m on screen and widens the high-speed view in advance', () => {
    const stopped = followFraming(defaultCamera, true, 0, 24)
    const cruise = followFraming(defaultCamera, true, 0, Infinity)
    const fast = followFraming(defaultCamera, true, 28, 350)
    expect(stopped.pitch).toBeLessThan(cruise.pitch)
    expect(stopped.distance).toBeGreaterThan(cruise.distance)
    expect(fast.distance).toBeGreaterThan(stopped.distance)
    expect(fast.approach).toBeGreaterThan(0)
    const rotated = { ...defaultCamera, rotation: 90 }
    expect(followFraming(rotated, true, 28, 10)).toMatchObject({ pitch: 30, distance: 18 })
    const overhead = { ...defaultCamera, overhead: true }
    expect(followFraming(overhead, true, 28, 10)).toEqual(followFraming(overhead, true, 0, Infinity))
  })

  it('previews a signed side early without inventing a fork for a bend or roundabout', () => {
    const exit = { at: 2000, event: 'exit-highway', side: 'left', instruction: 'Exit left' } as const
    expect(splitPreview(exit, 1501)).toBeUndefined()
    expect(splitPreview(exit, 1500)?.label).toBe('Exit left')
    expect(splitPreview({ ...exit, side: undefined }, 90)).toBeUndefined()
    expect(splitPreview({ ...exit, roundabout: 'exit' }, 90)).toBeUndefined()
    const fork = { ...exit, event: 'keep-right', side: 'right', fork: true } as const
    expect(splitPreview(fork, 800)?.label).toBe('Keep right')
    expect(splitPreview({ ...fork, fork: false }, 70)).toBeUndefined()
    expect(splitPreview(fork, -1)).toBeUndefined()
  })

  it('uses the GPS sample time and never predicts beyond a decision or through a long GPS gap', () => {
    const motion = { progress: 100, speed: 15, fixTimestamp: 1000, nextManeuverAt: 400 }
    expect(displayProgress(motion, 1500)).toBe(107.5)
    expect(displayProgress(motion, 10000)).toBe(118.75)
    expect(displayProgress({ ...motion, nextManeuverAt: 106 }, 2000)).toBe(106)
    expect(displayProgress({ ...motion, fixTimestamp: null }, 2000)).toBe(100)
    expect(displayProgress({ ...motion, speed: 0 }, 2000)).toBe(100)
  })

  it('derives direction when the phone lacks a compass bearing and ignores stationary jitter', () => {
    const last = { ...start, accuracy: 4, speed: null, heading: null, timestamp: 1000 }
    const now = { ...last, timestamp: 2000, lon: last.lon + 0.0001 }
    expect(travelFix(now, last).heading).toBeCloseTo(90)
    expect(travelFix(now, last).speed).toBeCloseTo(11.1, 1)
    expect(travelFix({ ...now, speed: 0, heading: 170 }, last).heading).toBeNull()
    expect(travelFix({ ...last, timestamp: 2000 }, last).speed).toBeNull()
  })

  it('follows the road centre through a right fork regardless of lane counts or arrows', () => {
    const unmarked = new RoadPath(route, 0)
    const lanes = lanesFor([{ directions: 2 }, { directions: 66, active: 64 }], 'right')
    const path = new RoadPath({ ...route, maneuvers: [{ ...route.maneuvers[0], lanes, laneStart: at-60 }] }, 0)
    for (const d of [at - 70, at - 15, at - 3, at, at + 10])
      expect(path.at(d)).toEqual(unmarked.at(d))
    expect(path.at(at).angle).toBeCloseTo(Math.PI / 4, 2)
    expect(Math.abs(path.at(at + 0.1).angle - path.at(at - 0.1).angle)).toBeLessThan(0.05)
  })

  it('does not recommend incompatible lane masks, inactive lanes or through-only arrows', () => {
    expect(lanesFor([{ directions: 8, active: 8 }, { directions: 64 }], 'right')).toBeUndefined()
    expect(lanesFor([{ directions: 66, active: 2 }], 'right')).toBeUndefined()
    expect(lanesFor([{ directions: 2, active: 2 }], 'left')).toBeUndefined()
    expect(lanesFor([{ directions: 8, active: 8 }, { directions: 64, valid: 64 }], 'right'))
      .toEqual([{ directions: ['left'], valid: false, recommended: false },
        { directions: ['right'], valid: true, recommended: false }])
  })

  it('joins matching lane markings but stops the preview at a conflicting arrow, count or light', () => {
    const edges = [0,1,2,3].map(start => ({
      start, end: start+1, name: 'Jalan Perak', lanes: 2,
      arrows: start < 2 ? [] : [{ directions: 8, active: 8 }, { directions: 64 }],
    }))
    expect(laneApproach(edges, 3, new Set())).toEqual({ laneStartIndex: 2, lanePreviewIndex: 0 })
    expect(laneApproach(edges, 3, new Set([3]))).toEqual({ laneStartIndex: 3, lanePreviewIndex: 3 })
    edges[1].lanes = 3
    expect(laneApproach(edges, 3, new Set()).lanePreviewIndex).toBe(2)
    edges[2].arrows[0].directions = 2
    expect(laneApproach(edges, 3, new Set()).laneStartIndex).toBe(3)
  })

  it('prefers the shortest forward option and never invents a way past a dead end', () => {
    const reverse = { ...route, maneuvers: [{ ...route.maneuvers[0], event: 'uturn' as const }] }
    const longer = { ...route, meters: 500 }
    expect(forwardRoute([longer, reverse, route], 0)).toBe(route)
    expect(() => forwardRoute([reverse], 0)).toThrow('forward')
    expect(() => forwardRoute([route], 180)).toThrow('forward')
  })

  it('orders distinct branches by distance, even when a distant branch has an exact name', () => {
    const near = { ...start, name: 'Coffee House' }
    const far = { ...destination, name: 'Coffee' }
    expect(rankResults('coffee',[far, near], start)).toEqual([near, far])
    expect(rankResults('coffee',[near, far])).toEqual([far, near])
  })

  it('calculates Malaysian time and regional daylight independent of the browser timezone', () => {
    const morning = Date.parse('2026-04-01T06:35:00+08:00')
    expect(malaysiaTime(morning)).toBe('06:35')
    expect(isNight(morning, start)).toBe(true)
    expect(isNight(morning, { lat: 5.98, lon: 116.07 })).toBe(false)
    expect(isNight(Date.parse('2026-12-17T05:00:00Z'))).toBe(false)
    expect(isNight(Date.parse('2026-12-17T14:00:00Z'))).toBe(true)
  })
})
