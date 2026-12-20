import type { Route } from '../types'
import { bearing, distance, sampleRoute } from './geo'

export function arrivalSide(route: Route) {
  const arrival = route.maneuvers.at(-1)
  if (arrival?.event === 'arrived' && arrival.side) return arrival.side
  const end = route.points.at(-1)!
  const before = sampleRoute(route, route.meters - 15)
  const gap = distance(end, route.destination)
  if (gap < 4 || gap > 55 || distance(before, end) < 8) return
  const delta = (bearing(end, route.destination) - bearing(before, end)) * Math.PI / 180
  const lateral = Math.sin(delta) * gap
  if (Math.abs(lateral) < Math.max(4, gap * 0.6)) return
  return lateral > 0 ? 'right' : 'left'
}
