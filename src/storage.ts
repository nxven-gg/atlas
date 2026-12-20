import { useEffect, useMemo, useState } from 'react'
import { inMalaysia } from './navigation/malaysia'
import type { Place, Camera, RoutePreferences, Theme, Vehicle } from './types'

export const defaultCamera: Camera = { pitch: 30, distance: 18, rotation: 0, overhead: false }
export interface Settings {
  theme: Theme
  camera: Camera
  vehicle: Vehicle
  preferences: RoutePreferences
  speedWarnings: boolean
  keepHistory: boolean
  highAccuracy: boolean
  night: boolean
  autoLight: boolean
  speedUnit: 'km/h' | 'mph'
  distanceUnit: 'km' | 'mi'
  volume: number
  muted: boolean
  voiceId: string
  map: boolean
  north: boolean
  recents: Place[]
  saved: Place[]
  home?: Place
  work?: Place
  googleApiKey?: string
  appearanceVersion: number
}
const defaults: Settings = {
  theme: 'realistic',
  camera: defaultCamera,
  vehicle: { model: 'sport', color: '#ffb430' },
  preferences: { avoidHighways: false, avoidTolls: false },
  highAccuracy: true,
  keepHistory: true,
  speedWarnings: true,
  night: false,
  autoLight: true,
  speedUnit: 'km/h',
  distanceUnit: 'km',
  volume: 0.85,
  muted: false,
  voiceId: 'default',
  map: true,
  north: false,
  recents: [],
  saved: [],
  appearanceVersion: 2,
}
let connection: Promise<IDBDatabase> | undefined
export function database() {
  connection ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('atlas-preferences', 1)
    request.onupgradeneeded = () => request.result.createObjectStore('app')
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
  return connection
}
async function read(): Promise<Settings> {
  const db = await database()
  return new Promise((resolve, reject) => {
    const request = db.transaction('app').objectStore('app').get('settings')
    request.onsuccess = () => {
      const stored: Partial<Settings> = request.result || {}
      if (!stored.appearanceVersion) {
        const camera = stored.camera
        if (camera?.pitch === 18 && camera.distance === 14 && !camera.rotation && !camera.overhead)
          delete stored.camera
        if (stored.vehicle?.model === 'sport' && stored.vehicle.color === '#edf4ff') delete stored.vehicle
        if (stored.theme === 'realistic' && !stored.vehicle && !stored.camera) delete stored.night
      }
      resolve({ ...defaults, ...stored })
    }
    request.onerror = () => reject(request.error)
  })
}
async function write(settings: Settings) {
  const db = await database()
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction('app', 'readwrite')
    tx.onabort = () => reject(tx.error)
    tx.oncomplete = () => resolve()
    tx.objectStore('app').put(settings, 'settings')
  })
}
export function useSettings() {
  const [settings, set] = useState(defaults)
  const [ready, setReady] = useState(false)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    read()
      .then(set)
      .catch(() => setFailed(true))
      .finally(() => setReady(true))
  }, [])
  useEffect(() => {
    if (ready && !failed) write(settings).catch(() => setFailed(true))
  }, [settings, ready, failed])
  function update(change: Partial<Settings>) {
    set((previous) => {
      const next = { ...previous, ...change }
      // Keep existing international bookmarks in storage while the UI is Malaysia-only.
      if (change.saved) next.saved = [...change.saved, ...previous.saved.filter(p => !inMalaysia(p))]
      return next
    })
  }
  const domestic = useMemo(() => ({
    ...settings,
    home: settings.home && inMalaysia(settings.home) ? settings.home : undefined,
    work: settings.work && inMalaysia(settings.work) ? settings.work : undefined,
    saved: settings.saved.filter(inMalaysia),
    recents: settings.recents.filter(inMalaysia),
  }), [settings])
  return { settings:domestic, update, ready, failed }
}
export function formatDistance(meters: number, unit: Settings['distanceUnit']) {
  if (unit === 'mi')
    return meters >= 160.94 ? (meters / 1609.344).toFixed(1) + ' mi' : Math.round(meters * 3.28084) + ' ft'
  return meters >= 1000 ? (meters / 1000).toFixed(1) + ' km' : Math.round(meters) + ' m'
}
export function duration(seconds: number) {
  const minutes = Math.ceil(seconds / 60)
  return minutes >= 60 ? Math.floor(minutes / 60) + ' h ' + (minutes % 60) + ' min' : minutes + ' min'
}
