import type { Place, Route, RoutePreferences } from '../types'
import { calculateRoute, calculateRoutes } from './providers'
import { distance } from './geo'

export function legs(route: Route) {
  return [route, ...(route.following ?? [])]
}

export async function planJourney(origin: Place, stops: Place[], destination: Place,
  preferences: RoutePreferences, signal: AbortSignal) {
  if (!stops.length) return calculateRoutes(origin, destination, preferences, signal)
  const visits = [origin, ...stops, destination]
  for (let i = 1; i < visits.length; i++) {
    if (distance(visits[i-1], visits[i]) < 10)
      throw new Error('Choose separate locations for ' + visits[i-1].name + ' and ' + visits[i].name + '.')
  }
  const routes: Route[] = []
  for (let i = 1; i < visits.length; i++) {
    signal.throwIfAborted()
    routes.push(await calculateRoute(visits[i-1], visits[i], preferences, signal))
  }
  return [{ ...routes[0], following: routes.slice(1) }]
}

// Use totals and all road shapes for the overview. Each leg keeps its own
// GPS matching, maneuvers and endpoints during guidance.
export function journeyOverview(route: Route): Route {
  if (!route.following?.length) return route
  const parts = legs(route)
  return {
    ...route,
    destination: parts.at(-1)!.destination,
    points: parts.flatMap(part => part.points),
    meters: parts.reduce((sum, part) => sum + part.meters, 0),
    seconds: parts.reduce((sum, part) => sum + part.seconds, 0),
    toll: {
      hasToll: parts.some(part => part.toll?.hasToll),
      exact: parts.every(part => part.toll?.exact),
      estimatedRM: parts.reduce((sum, part) => sum + (part.toll?.estimatedRM ?? 0), 0),
      plazas: parts.flatMap(part => part.toll?.plazas ?? []),
      highways: [...new Set(parts.flatMap(part => part.toll?.highways ?? []))],
    },
  }
}
