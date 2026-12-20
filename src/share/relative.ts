import type { Peer } from './session'
import type { Route } from '../types'
import { distance, matchPosition, sampleRoute } from '../navigation/geo'
import { formatDistance, type Settings } from '../storage'

export type Driver = Peer & { name: string; label: string; at?: number; gap: number }

export function relativeDriver(peer: Peer, route: Route, progress: number, tracking: boolean,
  unit: Settings['distanceUnit']): Driver {
  const match = matchPosition(route, peer, undefined, peer.heading)
  const nearRoad = tracking && !peer.offRoute && match.alignment > 0.45 &&
    peer.accuracy <= 25 && match.offset <= Math.max(12, peer.accuracy)
  const delta = match.progress - progress
  const gap = nearRoad ? Math.abs(delta) : distance(peer, sampleRoute(route, progress))
  const direction = delta > 0 ? 'ahead' : 'behind'
  return {
    ...peer, gap, at: nearRoad ? match.progress : undefined,
    name: peer.host ? 'Host' : 'Car ' + peer.id.slice(0, 2).toUpperCase(),
    label: !tracking ? 'On map' : gap < Math.max(10, peer.accuracy) ? 'Nearby'
      : formatDistance(gap, unit) + ' ' + (nearRoad ? direction : 'away'),
  }
}
