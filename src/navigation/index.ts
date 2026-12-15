import { useEffect, useLayoutEffect, useState, useSyncExternalStore } from 'react'
import { guidance, Navigator, type NavigationOptions } from './engine'

export { demoRoute } from './demo'
export { bearing, distance, sampleRoute } from './geo'
export { locate, type Fix, type GpsState } from './geolocation'
export { calculateRoute, searchPlaces } from './providers'
export type { NavigationOptions } from './engine'

export function useNavigation(options: NavigationOptions) {
  const [engine] = useState(() => new Navigator(options))
  useLayoutEffect(() => {
    engine.options = options
  }, [engine, options])
  useEffect(() => engine.dispose, [engine])
  const state = useSyncExternalStore(engine.subscribe, engine.snapshot)
  return {
    ...guidance(state),
    preview: engine.preview,
    start: engine.start,
    stop: engine.stop,
    pause: engine.pause,
    resume: engine.resume,
    setRate: engine.setRate,
  }
}
