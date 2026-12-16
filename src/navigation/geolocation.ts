import type { Point } from '../types'
import { inMalaysia } from './malaysia'

export type Fix = Point & {
  accuracy: number
  speed: number | null
  heading: number | null
  timestamp: number
}

export type GpsState =
  'idle' | 'requesting' | 'tracking' | 'denied' | 'unavailable' | 'inaccurate' | 'outside'

function browserFix({ coords, timestamp }: GeolocationPosition): Fix {
  const heading = coords.heading
  return {
    lat: coords.latitude,
    lon: coords.longitude,
    accuracy: coords.accuracy,
    speed: coords.speed !== null && Number.isFinite(coords.speed) && coords.speed >= 0 ? coords.speed : null,
    heading: heading != null && heading >= 0 && heading < 360 ? heading : null,
    timestamp,
  }
}

function locationError(error: GeolocationPositionError) {
  if (error.code === 1) return 'Location permission denied. Allow location access in your browser settings.'
  if (error.code === 3) return 'Location timed out. Check your signal and try again.'
  return 'Location is unavailable. Check your device location settings.'
}

function geolocation() {
  if (!globalThis.navigator?.geolocation) throw new Error('GPS requires HTTPS and browser location support.')
  return navigator.geolocation
}

export function locate(highAccuracy = true): Promise<Fix> {
  return new Promise((resolve, reject) => {
    geolocation().getCurrentPosition(
      (position) => {
        const fix = browserFix(position)
        if (inMalaysia(fix)) resolve(fix)
        else
          reject(new Error('Your position is outside Malaysia. Choose a Malaysian starting point instead.'))
      },
      (error) => reject(new Error(locationError(error))),
      { enableHighAccuracy: highAccuracy, maximumAge: 5000, timeout: 15000 },
    )
  })
}

export function watchLocation(
  highAccuracy: boolean,
  success: (fix: Fix) => void,
  failure: (state: 'denied' | 'unavailable', message: string) => void,
) {
  const service = geolocation()
  const id = service.watchPosition(
    (position) => success(browserFix(position)),
    (error) => failure(error.code === 1 ? 'denied' : 'unavailable', locationError(error)),
    { enableHighAccuracy: highAccuracy, maximumAge: 0, timeout: 15000 },
  )
  return () => service.clearWatch(id)
}
