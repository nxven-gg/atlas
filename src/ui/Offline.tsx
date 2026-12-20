import { useEffect, useMemo, useState } from 'react'
import { Check, Download, Route as RouteIcon, Trash2 } from 'lucide-react'
import { database, duration, formatDistance, type Settings } from '../storage'
import { legs, journeyOverview } from '../navigation/itinerary'
import { assertDomesticRoute } from '../navigation/domestic'
import type { Route } from '../types'

type Record = { id: string; route: Route; saved: number }
const prefix = 'drive-v1:'
function routeKey(route: Route) {
  let hash = 2166136261
  for (const leg of legs(route)) for (const point of leg.points) {
    hash = Math.imul(hash ^ Math.round(point.lat * 1e6), 16777619)
    hash = Math.imul(hash ^ Math.round(point.lon * 1e6), 16777619)
  }
  return prefix + [hash, route.origin.name, route.destination.name].join('/')
}

async function change(id: string, route?: Route) {
  const db = await database()
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction('app', 'readwrite')
    tx.oncomplete = () => resolve()
    tx.onabort = () => reject(tx.error)
    const store = tx.objectStore('app')
    if (route) store.put({ id, route, saved: Date.now() }, id)
    else store.delete(id)
  })
}

export async function savedRoutes() {
  const db = await database()
  return new Promise<Record[]>((resolve, reject) => {
    const req = db.transaction('app').objectStore('app').getAll(IDBKeyRange.bound(prefix, prefix+'~'))
    req.onerror = () => reject(req.error)
    req.onsuccess = () => resolve(req.result.sort((a, b) => b.saved - a.saved))
  })
}

export function SaveRoute({ route }: { route: Route }) {
  const id = useMemo(() => routeKey(route), [route])
  const [saved, setSaved] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    let active = true
    setError('')
    database().then(db => {
      if (!active) return
      const req = db.transaction('app').objectStore('app').getKey(id)
      req.onsuccess = () => { if (active && req.result) setSaved(id) }
    }).catch(() => { if (active) setError('Device storage unavailable.') })
    return () => { active = false }
  }, [id])
  async function save() {
    setError('')
    setBusy(true)
    try {
      // Never store search provider metadata or downloaded map tiles.
      const [trip, ...following] = legs(route).map(cleanRoute)
      if (following.length) trip.following = following
      function cleanRoute(part: Route): Route {
        const { roads, following, ...trip } = part
        // Persist Valhalla's road access points, not the Google widget's coordinates.
        const { origin, destination } = trip
        const from = origin.googlePlaceId ? trip.points[0] : origin
        const to = destination.googlePlaceId ? trip.points.at(-1)! : destination
        trip.origin = { lat: from.lat, lon: from.lon, name: origin.name, device: origin.device }
        trip.destination = { lat: to.lat, lon: to.lon, name: destination.name }
        return trip
      }
      await change(id, trip)
      setSaved(id)
      if (!navigator.serviceWorker?.controller) {
        setError('Route saved. Open Atlas online once the offline app has finished installing.')
      }
    } catch {
      setError('Could not save this route. Check available device storage.')
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="offline-save">
      <button disabled={busy || saved === id} onClick={save}>
        {saved === id ? <Check size={17}/> : <Download size={17}/>}
        {saved === id ? 'Saved offline' : busy ? 'Saving…' : 'Save offline'}
      </button>
      <small role="status">{error || (saved === id ? 'Open from Saved · GPS and turns only' : 'GPS and turns without data')}</small>
    </div>
  )
}

export function OfflineRoutes({ open, unit }: { open: (route: Route) => void; unit: Settings['distanceUnit'] }) {
  const [records, setRecords] = useState<Record[]>([])
  const [error, setError] = useState('')
  const [remove, setRemove] = useState('')
  useEffect(() => {
    savedRoutes().then(setRecords).catch(() => setError('Cannot read offline routes.'))
  }, [])
  function resume({ route }: Record) {
    try {
      legs(route).forEach(assertDomesticRoute)
      open(route)
    } catch { setError('Cannot open this saved route. Plan it again online.') }
  }
  async function discard(id: string) {
    try {
      await change(id)
      setRecords(list => list.filter(item => item.id !== id))
      setRemove('')
    } catch { setError('Could not remove this route.') }
  }
  return (
    <>
      <h3>Offline routes</h3>
      {error && <p role="alert" className="warning">{error}</p>}
      <p className="muted">{records.length
        ? 'GPS and turn guidance work offline. Download regional maps in Settings.'
        : 'Choose Save offline when previewing a route to keep it here.'}</p>
      {records.map(({ id, route: original, saved }) => {
        const route = journeyOverview(original)
        return (
          <div key={id} className="place-result">
            <button className="row" onClick={() => resume({ id, route: original, saved })}>
              <RouteIcon/>
              <span>{route.destination.name}
                <small>From {route.origin.name} · {formatDistance(route.meters, unit)} · {duration(route.seconds)}</small>
                <small>{new Date(saved).toLocaleDateString('en-GB')}{route.via ? ' · via ' + route.via : ''}</small>
              </span>
            </button>
            {remove === id
              ? <><button className="link" onClick={() => setRemove('')}>Cancel</button>
                <button className="warning" onClick={() => void discard(id)}>Delete</button></>
              : <button className="bare" aria-label={'Remove offline route to '+route.destination.name}
                  onClick={() => setRemove(id)}><Trash2 size={19}/></button>}
          </div>
        )
      })}
    </>
  )
}
