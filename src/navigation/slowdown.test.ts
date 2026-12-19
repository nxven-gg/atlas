import { describe, expect, it } from 'vitest'
import { cumulativeDistances, routeSection, sampleRoute } from './geo'
import { delayTime, observeSlowdown, type Slowdown } from './slowdown'
import type { Route } from '../types'

const origin = { lat: 3.15, lon: 101.7, name: 'Start' }
const destination = { lat: 3.16, lon: 101.71, name: 'End' }
const points = [origin, { ...origin, lat: 3.16 }, destination]
const distances = cumulativeDistances(points)
const route: Route = { origin, destination, points, distances, meters: distances[2], maneuvers: [], seconds: 111 }
function fix(t: number, speed = 2, accuracy = 4) {
  return { ...origin, speed, timestamp: t * 1000, accuracy, heading: 0 }
}
function crawl(trip = route, seconds = 60) {
  let slow: Slowdown | undefined
  for (let t = 0; t <= seconds; t += 10) slow = observeSlowdown(trip, 100 + 2*t, fix(t), slow)
  return slow
}
describe('GPS slowdown estimates', () => {
  it('measures the elapsed delay on the travelled stretch and ignores brief stops', () => {
    expect(crawl(route, 50)?.lost).toBe(0)
    expect(crawl()?.lost).toBe(54)
    expect(crawl({ ...route, seconds: 1050 })?.lost).toBe(0)
    expect(delayTime(65)).toBe('1m 5s')
  })

  it('counts a highway standstill after driving but ignores a stationary first fix', () => {
    let moving = observeSlowdown(route, 400, fix(5, 0), undefined, fix(4, 15))
    let parked = observeSlowdown(route, 400, fix(5, 0))
    for (let t = 15; t <= 95; t += 10) {
      moving = observeSlowdown(route, 400, fix(t, 0), moving)
      parked = observeSlowdown(route, 400, fix(t, 0), parked)
    }
    expect(moving?.lost).toBe(90)
    expect(parked?.lost).toBe(0)
  })

  it('suppresses parked starts, routine red lights and uncertain GPS', () => {
    expect(observeSlowdown(route, 0, fix(0, 0))).toBeUndefined()
    const signal = { ...route, signals: [215] }
    expect(crawl(signal, 90)?.lost).toBe(0)
    expect(crawl(signal, 150)?.lost).toBeGreaterThan(100)
    expect(observeSlowdown(route, 220, fix(70, 2, 30), crawl())).toBeUndefined()
    expect(observeSlowdown(route, 220, fix(90), crawl())?.lost).toBe(0)
  })

  it('keeps stop-and-go traffic together and clears after normal driving resumes', () => {
    const burst = observeSlowdown(route, 235, fix(62, 10), crawl())
    expect(burst?.lost).toBe(54)
    expect(observeSlowdown(route, 247, fix(68), burst)?.lost).toBeGreaterThan(54)
    expect(observeSlowdown(route, 340, fix(72, 11), burst)).toBeUndefined()
  })

  it('draws only the observed stretch and includes its corners exactly once', () => {
    const turn = distances[1]
    expect(routeSection(route, turn - 10, turn + 30)).toEqual([
      sampleRoute(route, turn - 10), points[1], sampleRoute(route, turn + 30),
    ])
    expect(routeSection(route, 0, turn)).toHaveLength(2)
    expect(routeSection(route, turn, turn)).toEqual([])
  })
})
