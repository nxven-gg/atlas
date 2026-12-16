import type { Point, Route } from '../types'
import { sampleRoute, validPoint } from './geo'
import { inMalaysia } from './malaysia'

export function assertEndpoints(origin: Point, destination: Point) {
  if (!validPoint(origin) || !validPoint(destination))
    throw new Error('Choose a valid origin and destination.')
  if (!inMalaysia(origin)) throw new Error('Choose a starting point in Malaysia.')
  if (!inMalaysia(destination)) throw new Error('Choose a destination in Malaysia.')
}

export function assertDomesticRoute(route: Route) {
  assertEndpoints(route.origin, route.destination)
  const message = 'This route leaves Malaysia. Choose a route that stays in Malaysia.'
  const countries = route.countries ?? []
  if (route.crossesBorder || countries.some((code) => code && code !== 'MY')) throw new Error(message)

  // Routing can snap a Malaysian address to a road on the other side of the border.
  if (!inMalaysia(route.points[0]) || !inMalaysia(route.points.at(-1)!)) throw new Error(message)
  // Country metadata can be incomplete or absent. Sample by distance to
  // detect crossings between sparse vertices while tolerating a single
  // narrow discrepancy between the road and boundary datasets.
  let outside = false
  for (let at = 50; at < route.meters; at += 50) {
    const abroad = !inMalaysia(sampleRoute(route, at))
    if (abroad && outside) throw new Error(message)
    outside = abroad
  }
}
