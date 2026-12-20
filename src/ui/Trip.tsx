import { useEffect, useState } from 'react'
import { Navigation, ListOrdered, Square, Check, Pencil, LocateFixed, Coins, QrCode } from 'lucide-react'
import type { Drive } from './Guidance'
import type { Place, Route } from '../types'
import { journeyOverview, legs, planJourney } from '../navigation/itinerary'
import { distance, formatRM } from '../navigation'
import { formatDistance, duration, type Settings } from '../storage'
import { malaysiaTime } from '../time'
import { SaveRoute } from './Offline'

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
  share,
  sharing,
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
  share: () => void
  sharing: boolean
  start: () => void
  edit: () => void
  select: (routes: Route[]) => void
  pickRoute: (route: Route) => void
  details: () => void
  cancel: () => void
}) {
  const trip = journeyOverview(nav.route)
  const { origin, destination, points } = trip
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
      const options = await planJourney(origin, legs(nav.route).slice(0, -1).map(part => part.destination), destination, settings.preferences, controller.signal)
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
  const activeToll = trip.toll
  return (
    <section className="route-sheet glass" aria-label="Driving route">
      <div className="route-heading">
        <strong>{duration(trip.seconds)}</strong>
        <span>{formatDistance(trip.meters, settings.distanceUnit)}</span>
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
        {nav.route.following?.length ? <span className="stop-count">{nav.route.following.length} stop{nav.route.following.length > 1 ? 's' : ''}</span> : null}
        <Endpoint place={destination} label="B" />
      </div>
      {!waiting && <div className="preview-tools">
        <SaveRoute route={nav.route} />
        <button className="link" onClick={share}><QrCode size={17} /> {sharing ? 'Shared drive' : 'Share drive'}</button>
      </div>}
      {sharing && <small className="sharing-tip">GPS navigation shares your position with this drive.</small>}
      {note && <p role="status">{note}</p>}
      <div className="route-choices">
        <button onClick={details}>
          <ListOrdered size={19} /> Directions
        </button>
        {!waiting ? (
          <button className="primary" onClick={start}>
            <Navigation size={18} fill="currentColor" />
            {sharing ? 'Start & share' : 'Start GPS'}
          </button>
        ) : far && navigator.onLine ? (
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
  now,
  unit,
  stop,
  details,
}: {
  nav: Drive
  unit: Settings['distanceUnit']
  stop: () => void
  now: number
  details: () => void
}) {
  const arrival = nav.offRoute ? '–' : malaysiaTime(now + nav.seconds * 1000)
  return (
    <div className={'trip glass ' + nav.mode}>
      <button className="stats" onClick={details} aria-label={'Trip to ' + nav.route.destination.name}>
        <span>
          <strong>{arrival}</strong>Arrival
        </span>
        <span>
          <strong>{nav.offRoute ? '–' : duration(nav.seconds)}</strong>{nav.route.following?.length ? 'To stop' : 'Time'}
        </span>
        <span>
          <strong>{nav.offRoute ? '–' : formatDistance(nav.remaining, unit)}</strong>Distance
        </span>
      </button>
      <div className="actions">
        {nav.mode === 'arrived' ? (
          <button className="primary" onClick={nav.route.following?.length ? nav.continueTrip : stop}>
            <Check size={20} />
            {nav.route.following?.length ? "Next stop" : "Done"}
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
