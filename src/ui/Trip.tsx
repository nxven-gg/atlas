import { useEffect, useState } from 'react'
import { Navigation, ListOrdered, Square, Check, Pencil, LocateFixed, Coins } from 'lucide-react'
import type { Drive } from './Guidance'
import type { Place, Route } from '../types'
import { calculateRoutes, distance, formatRM } from '../navigation'
import { formatDistance, duration, type Settings } from '../storage'

function Endpoint({ place, label }: { place: Place; label: 'A' | 'B' }) {
  return (
    <span className="point-name">
      <b>{label}</b>
      <span>{place.name === 'Dropped pin' && place.detail ? place.detail : place.name}</span>
    </span>
  )
}

export function Overview({
  nav,
  routes,
  settings,
  start,
  edit,
  select,
  pickRoute,
  details,
  cancel,
}: {
  nav: Drive
  routes: Route[]
  settings: Settings
  start: () => void
  edit: () => void
  select: (routes: Route[]) => void
  pickRoute: (route: Route) => void
  details: () => void
  cancel: () => void
}) {
  const { origin, destination, points } = nav.route
  const waiting = nav.mode === 'live'
  const [request, setRequest] = useState<AbortController>()
  const [error, setError] = useState('')
  useEffect(() => () => request?.abort(), [request])
  async function fromHere() {
    if (!nav.fix || request) return
    const controller = new AbortController()
    setRequest(controller)
    setError('')
    try {
      const origin = { name: 'Current location', device: true, lat: nav.fix.lat, lon: nav.fix.lon }
      const options = await calculateRoutes(origin, destination, settings.preferences, controller.signal)
      if (!controller.signal.aborted) {
        select(options)
        start()
      }
    } catch (err) {
      if (!controller.signal.aborted)
        setError(err instanceof Error ? err.message : 'Unable to calculate route.')
    } finally {
      if (!controller.signal.aborted) setRequest(undefined)
    }
  }
  const far = nav.waitingForStart && nav.fix
  const note =
    error ||
    (far
      ? 'GPS will start guidance on the road near A. You’re ' +
        formatDistance(distance(far, points[0]), settings.distanceUnit) +
        ' away.'
      : nav.error || (waiting ? 'Getting your GPS position…' : ''))
  const options = routes.length ? routes : [nav.route]
  const activeToll = nav.route.toll
  return (
    <section className="route-sheet glass" aria-label="Driving route">
      <div className="route-heading">
        <strong>{duration(nav.seconds)}</strong>
        <span>{formatDistance(nav.remaining, settings.distanceUnit)}</span>
        {activeToll?.hasToll ? (
          <span className="toll-pill has-toll" title={activeToll.plazas.join(', ') || activeToll.highways.join(', ')}>
            <Coins size={13} />
            {activeToll.exact ? '' : '~'}
            {formatRM(activeToll.estimatedRM)}
          </span>
        ) : (
          <span className="toll-pill free">No tolls</span>
        )}
        <button onClick={edit} disabled={!!request}>
          <Pencil size={15} /> Edit
        </button>
      </div>
      {options.length > 1 && (
        <div className="route-options" role="listbox" aria-label="Route options">
          {options.map((option, i) => {
            const active = option === nav.route
            const toll = option.toll
            return (
              <button
                key={i}
                type="button"
                role="option"
                aria-selected={active}
                className={'route-card ' + (active ? 'active' : '')}
                onClick={() => pickRoute(option)}
              >
                <div className="route-card-top">
                  <strong>{duration(option.seconds)}</strong>
                  <span className="route-tag">{option.label || (i === 0 ? 'Fastest' : 'Alt ' + i)}</span>
                </div>
                <div className="route-card-meta">
                  <span>{formatDistance(option.meters, settings.distanceUnit)}</span>
                  {option.via && <span className="route-via">via {option.via}</span>}
                </div>
                <div className="route-card-toll">
                  {toll?.hasToll ? (
                    <span className="toll-pill has-toll">
                      <Coins size={12} />
                      Toll {toll.exact ? '' : '~'}
                      {formatRM(toll.estimatedRM)}
                    </span>
                  ) : (
                    <span className="toll-pill free">No tolls</span>
                  )}
                </div>
              </button>
            )
          })}
        </div>
      )}
      {activeToll?.hasToll && (activeToll.plazas.length > 0 || activeToll.highways.length > 0) && (
        <div className="toll-detail">
          <Coins size={14} />
          <span>
            {activeToll.plazas.length
              ? 'Tolls: ' + activeToll.plazas.join(' · ')
              : 'Tolled expressway: ' + activeToll.highways.join(', ')}
          </span>
        </div>
      )}
      <div className="endpoints">
        <Endpoint place={origin} label="A" />
        <Endpoint place={destination} label="B" />
      </div>
      {note && <p role="status">{note}</p>}
      <div className="route-choices">
        <button onClick={details}>
          <ListOrdered size={19} /> Directions
        </button>
        {!waiting ? (
          <button className="primary" onClick={start}>
            <Navigation size={18} fill="currentColor" />
            Start GPS
          </button>
        ) : far ? (
          <button className="primary" onClick={fromHere} disabled={!!request}>
            <LocateFixed size={18} />
            {request ? 'Routing…' : 'Start from my location'}
          </button>
        ) : (
          <button className="primary" onClick={cancel}>
            Cancel GPS
          </button>
        )}
      </div>
    </section>
  )
}

export function Trip({
  nav,
  unit,
  stop,
  details,
}: {
  nav: Drive
  unit: Settings['distanceUnit']
  stop: () => void
  details: () => void
}) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const tick = setInterval(() => setNow(Date.now()), 10000)
    return () => clearInterval(tick)
  }, [])
  const arrival = new Date(now + nav.seconds * 1000).toLocaleTimeString('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
  })
  return (
    <div className={'trip glass ' + nav.mode}>
      <button className="stats" onClick={details} aria-label={'Trip to ' + nav.route.destination.name}>
        <span>
          <strong>{arrival}</strong>Arrival
        </span>
        <span>
          <strong>{duration(nav.seconds)}</strong>Time
        </span>
        <span>
          <strong>{formatDistance(nav.remaining, unit)}</strong>Distance
        </span>
      </button>
      <div className="actions">
        {nav.mode === 'arrived' ? (
          <button className="primary" onClick={stop}>
            <Check size={20} />
            Done
          </button>
        ) : (
          <button className="stop" aria-label="Stop navigation" title="Stop navigation" onClick={stop}>
            <Square size={16} fill="currentColor" />
            End
          </button>
        )}
      </div>
      <div className="trip-progress">
        <i style={{ width: (nav.progress / nav.route.meters) * 100 + '%' }} />
      </div>
    </div>
  )
}
