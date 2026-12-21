import { describe, expect, it } from 'vitest'
import type { Maneuver, Route } from '../types'
import { detectMarkings, stabilize } from './markings'
import { openingHeight } from './opening'
import { approachLanes, approachShape, reliablePosition, roadCue, turnShape, upcomingTurn } from './overlay'

function frame(slopes: number[], width = 320, height = 180) {
  const data = new Uint8ClampedArray(width * height * 4)
  const horizon = Math.round(height * 0.42)
  for (let y = horizon + 5; y < height; y++) {
    for (const slope of slopes) {
      const x = Math.round(width / 2 + (y - horizon) * slope)
      if (x < 2 || x > width - 3) continue
      const start = (y * width + x - 1) * 4
      data.fill(235, start, start + 12)
    }
  }
  return { data, width, height, colorSpace: 'srgb' } as ImageData
}

const next: Maneuver = {
  at: 110, laneStart: 40, lanePreviewStart: 10,
  instruction: 'Exit left', side: 'left', event: 'exit-highway',
  lanes: [
    { directions: ['left'], recommended: true, valid: true },
    { directions: ['straight'], recommended: false, valid: false },
  ],
}
const approach = { next, progress: 55, speed: 12, laneCount: 2 }

describe('Live Road', () => {
  it('rejects blank video, a single boundary, and parallel or implausible markings', () => {
    for (const slopes of [[], [-1], [0, 0], [-0.5, 0.5], [-2.5, 2.5]]) {
      expect(detectMarkings(frame(slopes), true)).toBeUndefined()
    }
  })

  it('requires consistent geometry even when a camera frame follows a rotation', () => {
    const road = detectMarkings(frame([-1.2, 1.2]), false)!
    expect(stabilize(undefined, road)).toBeUndefined()
    expect(stabilize(road, road)).toBeDefined()
    expect(stabilize(road, detectMarkings(frame([-1.2, 1.2], 320, 690), false)!)).toBeUndefined()
    expect(stabilize(road, detectMarkings(frame([-1.75, 0.7]), false)!)).toBeUndefined()
  })

  it('keeps left-to-right order and uses measured progress for lane eligibility', () => {
    const road = detectMarkings(frame([-3.6, -1.2, 1.2]), true)!
    expect(road.centerLane).toBe(1)
    expect(roadCue(approach, road, 55)).toEqual({ side: 'left', exit: true, indices: [0], highlight: true })
    const preview = { ...approach, progress: 35 }
    expect(approachLanes(preview)).toEqual(next.lanes)
    expect(roadCue(preview, road, 45)).toBeUndefined()
    expect(roadCue(approach, road, 108)).toBeUndefined()
    expect(roadCue({ ...approach, laneCount: 3 }, road, 55)).toBeUndefined()
    expect(roadCue(approach, detectMarkings(frame([-1.2, 1.2]), true)!, 55)).toBeUndefined()
  })

  it('never treats an exit side or a valid-only lane as a recommendation', () => {
    const road = detectMarkings(frame([-3.6, -1.2, 1.2]), true)!
    const noLanes = { ...next, lanes: undefined }
    expect(roadCue({ ...approach, next: noLanes }, road, 55)).toMatchObject({ highlight: false, side: 'left' })
    const validOnly = { ...next, lanes: next.lanes!.map(lane => ({ ...lane, recommended: false })) }
    expect(roadCue({ ...approach, next: validOnly }, road, 55)).toBeUndefined()
    expect(roadCue({ ...approach, next: { ...next, roundabout: 'enter' } }, road, 55)).toBeUndefined()
  })

  it('previews the mapped bend up to the maneuver, even in the last few metres', () => {
    const origin = { name: 'Start', lat: 3.15, lon: 101.7 }
    const destination = { ...origin, name: 'Finish', lat: 3.15027, lon: 101.7002 }
    const route: Route = {
      origin, destination, meters: 60, seconds: 15, distances: [0, 10, 30, 60],
      points: [origin, { ...origin, lat: 3.15009 }, { lat: 3.15027, lon: 101.69995 }, destination],
      maneuvers: [{ ...next, at: 30 }],
    }
    const nav = { route, next: route.maneuvers[0] }
    const path = approachShape(nav, 0)
    expect(path[0].x).toBeLessThan(path.at(-1)!.x)
    expect(approachShape(nav, 25)[0].y).toBeGreaterThan(path[0].y)
    expect(approachShape(nav, 30).every(point => Number.isFinite(point.x + point.y))).toBe(true)
  })

  it.each(['left', 'right'] as const)('curves through the selected %s turn at 5 m, with a shorter fallback', side => {
    const sign = side === 'left' ? -1 : 1
    const origin = { name: 'Start', lat: 3.15, lon: 101.7 }
    const corner = { ...origin, lat: 3.15027 }
    const destination = { ...corner, name: 'Finish', lon: 101.7 + sign * 0.00027 }
    const step: Maneuver = { at: 30, side, event: side, instruction: 'Turn ' + side }
    const route: Route = { origin, destination, meters: 60, seconds: 10, distances: [0, 30, 60],
      points: [origin, corner, destination], maneuvers: [step] }
    const nav = { next: step, route, speed: 0 }
    expect(upcomingTurn(nav, 10)).toBeUndefined()
    expect(upcomingTurn(nav, 31)).toBeUndefined()
    expect(upcomingTurn({ ...nav, next: { ...step, roundabout: 'enter' } }, 25)).toBeUndefined()
    const turn = upcomingTurn(nav, 25)!
    expect(turn.angle).toBeCloseTo(90)
    const preview = turnShape(turn, 5)
    const extended = turnShape(turn, 5, 0.58)
    expect(extended.at(-1)).toMatchObject({ x: 160, y: 120 })
    expect((preview[0].x - 160) * sign).toBeGreaterThan(60)
    expect((extended[0].x - 160) * sign).toBeGreaterThan(140)
    expect(extended[0].y).toBeCloseTo(extended[3].y)
    expect(turnShape(turn, 5, 0.6)[0].y).toBeGreaterThan(extended[0].y)
    const fork = turnShape({ ...turn, fork: true, angle: 22 }, 5, 0.58)
    expect(fork[0].y).toBeLessThan(fork[4].y)
    expect(Math.abs(fork[0].x - 160)).toBeLessThan(Math.abs(extended[0].x - 160))
  })

  it('looks for a band of pavement on the selected side, rejecting glare, blank frames and thin lines', () => {
    const image = frame([], 320, 600)
    const band = (rows: number, light: number) => {
      for (let y = 342; y < 342 + rows; y++)
        image.data.fill(light, (y * 320 + 150) * 4, (y + 1) * 320 * 4)
    }
    expect(openingHeight(image, 'right')).toBeUndefined()
    band(6, 91)
    expect(openingHeight(image, 'right')).toBeUndefined()
    band(50, 250)
    expect(openingHeight(image, 'right')).toBeUndefined()
    band(50, 75)
    expect(openingHeight(image, 'right')).toBeCloseTo(0.59)
    expect(openingHeight(image, 'left')).toBeUndefined()
  })

  it('leaves space for the route preview if the detected strip is too short to paint', () => {
    const road = detectMarkings(frame([-3.6, -1.2, 1.2]), true)!
    road.lines[0].bottom = road.lines[0].top + 1
    expect(roadCue(approach, road, 55)).toBeUndefined()
  })

  it('removes paint on stale GPS, weak accuracy, off-course travel or rerouting', () => {
    const origin = { lat: 3.15, lon: 101.7, name: 'Start' }
    const destination = { ...origin, name: 'End', lat: 3.151 }
    const route: Route = { origin, destination, points: [origin, destination], maneuvers: [next],
      meters: 111, seconds: 10, distances: [0, 111] }
    const fix = { ...origin, accuracy: 4, timestamp: 1000, speed: 10, heading: 0 }
    const nav = { route, position: origin, fix, progress: 0, fixTimestamp: 1000, rerouting: false }
    expect(reliablePosition(nav, 2000)).toBe(true)
    expect(reliablePosition(nav, 4100)).toBe(false)
    expect(reliablePosition({ ...nav, fix: { ...fix, accuracy: 30 } }, 2000)).toBe(false)
    expect(reliablePosition({ ...nav, fix: { ...fix, heading: 90 } }, 2000)).toBe(false)
    expect(reliablePosition({ ...nav, rerouting: true }, 2000)).toBe(false)
  })
})
