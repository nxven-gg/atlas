import { useEffect, useLayoutEffect, useState, useSyncExternalStore } from 'react'
import { guidance, Navigator, type NavigationOptions } from './engine'

export { bearing, distance, sampleRoute } from './geo'
export { locate, type Fix, type GpsState } from './geolocation'
export { calculateRoute, calculateRoutes, searchPlaces } from './providers'
export { formatRM } from './tolls'
export { googleMapsSearchUrl, parseShareParams, parseSharedInput } from './googlePlaces'
export type { NavigationOptions } from './engine'

export function useNavigation(options: NavigationOptions) {
  const [engine] = useState(() => new Navigator(options))
  useLayoutEffect(() => {
    engine.options = options
  }, [engine, options])
  useEffect(() => engine.dispose, [engine])
  const state = useSyncExternalStore(engine.subscribe, engine.snapshot)
  return {
    preview: engine.preview,
    active: state ? { ...guidance(state), start: engine.start, continueTrip: engine.continueTrip, stop: engine.stop, retryRoute: engine.retryRoute } : null,
  }
}
