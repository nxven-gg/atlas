import { useEffect, useRef, useState } from 'react'
import {
  ArrowDownUp,
  ArrowRight,
  Circle,
  Clock3,
  LocateFixed,
  MapPin,
  Route as RouteIcon,
  Search,
  X,
} from 'lucide-react'
import type { Place, Route } from '../types'
import { calculateRoute, demoRoute, locate, searchPlaces } from '../navigation'
import type { Settings } from '../storage'

export function Planner({
  settings,
  route,
  onRoute,
  clear,
  initial,
}: {
  settings: Settings
  route: Route
  onRoute: (route: Route) => void
  clear: () => void
  initial?: Place
}) {
  const [origin, setOrigin] = useState<Place | null>(
    route.demo || route.origin.name === 'Current location' ? null : route.origin,
  )
  const [destination, setDest] = useState<Place | null>(initial ?? null)
  const [field, setField] = useState<'From' | 'To'>(initial ? 'From' : 'To')
  const [query, setQuery] = useState('')
  const [places, setPlaces] = useState<Place[]>([])
  const [error, showError] = useState('')
  const [busy, setBusy] = useState('')
  const [accuracy, setAccuracy] = useState<number>()
  const request = useRef<AbortController | null>(null)
  const inputs = useRef<Partial<Record<'From' | 'To', HTMLInputElement | null>>>({})
  function cancel() {
    request.current?.abort()
    setBusy('')
    setPlaces([])
    showError('')
  }
  function focus(which: typeof field) {
    if (field !== which) {
      cancel()
      setField(which)
      setQuery('')
    }
    inputs.current[which]?.select()
  }
  function choose(place: Place) {
    cancel()
    setQuery('')
    if (field === 'From') {
      setOrigin(place)
      setAccuracy(undefined)
      if (!destination) inputs.current.To?.focus()
    } else {
      setDest(place)
      if (!origin) inputs.current.From?.focus()
    }
  }
  useEffect(() => () => request.current?.abort(), [])
  async function run(label: string, task: (signal: AbortSignal) => Promise<void>) {
    cancel()
    const controller = new AbortController()
    request.current = controller
    setBusy(label)
    try {
      await task(controller.signal)
    } catch (error) {
      if (!controller.signal.aborted)
        showError(error instanceof Error ? error.message : 'Unable to complete this request.')
    } finally {
      if (!controller.signal.aborted) setBusy('')
    }
  }
  function find() {
    if (query.trim().length < 2 || busy) return
    void run('Finding places…', async (signal) => {
      const results = await searchPlaces(query, origin ?? undefined, signal)
      if (signal.aborted) return
      setPlaces(results)
      if (!results.length) showError('No places found. Try a town, address or coordinates.')
    })
  }
  function current() {
    void run('Locating you…', async (signal) => {
      const fix = await locate(settings.highAccuracy)
      if (signal.aborted) return
      setOrigin({ lat: fix.lat, lon: fix.lon, name: 'Current location' })
      setAccuracy(Math.round(fix.accuracy))
      if (field === 'From') setQuery('')
      setBusy('')
      if (!destination) inputs.current.To?.focus()
    })
  }
  function plan() {
    if (!origin || !destination) return
    void run('Calculating route…', async (signal) => {
      const result = await calculateRoute(origin, destination, settings.preferences, signal)
      if (!signal.aborted) onRoute(result)
    })
  }
  const recent = !query && settings.recents.length > 0
  return (
    <>
      <div className="places">
        <form
          onSubmit={(e) => {
            e.preventDefault()
            find()
          }}
        >
          {(['From', 'To'] as const).map((which) => {
            const value = which === 'From' ? origin : destination
            return (
              <div className={'place ' + (field === which ? 'active' : '')} key={which}>
                {which === 'From' ? <Circle size={15} /> : <MapPin size={18} />}
                <input
                  aria-label={which}
                  ref={(el) => {
                    inputs.current[which] = el
                  }}
                  data-current-input={which === field ? 'yes' : undefined}
                  autoComplete="off"
                  placeholder={which === 'To' ? 'Where to?' : 'Starting point'}
                  value={value?.name ?? (field === which ? query : '')}
                  onFocus={() => focus(which)}
                  onChange={(e) => {
                    cancel()
                    setField(which)
                    if (which === 'To') setDest(null)
                    else {
                      setOrigin(null)
                      setAccuracy(undefined)
                    }
                    setQuery(e.target.value)
                  }}
                />
                {value && (
                  <button
                    type="button"
                    aria-label={'Clear ' + which}
                    className="bare"
                    onClick={() => {
                      cancel()
                      setQuery('')
                      if (which === 'To') setDest(null)
                      else {
                        setOrigin(null)
                        setAccuracy(undefined)
                      }
                      inputs.current[which]?.focus()
                    }}
                  >
                    <X size={17} />
                  </button>
                )}
                {!value && field === which && (
                  <button
                    type="submit"
                    aria-label="Search places"
                    disabled={!!busy || query.trim().length < 2}
                    className="bare"
                  >
                    <Search size={20} />
                  </button>
                )}
              </div>
            )
          })}
        </form>
        <button
          className="bare"
          aria-label="Swap places"
          disabled={!origin || !destination || !!busy}
          onClick={() => {
            setOrigin(destination)
            setDest(origin)
            setAccuracy(undefined)
            cancel()
          }}
        >
          <ArrowDownUp size={20} />
        </button>
      </div>
      {busy && (
        <p className="notice" role="status">
          {busy}{' '}
          <button className="link" onClick={cancel}>
            Cancel
          </button>
        </p>
      )}
      {error && (
        <p className="warning" role="alert">
          {error}
        </p>
      )}
      {!origin && (
        <button className="row link" onClick={current} disabled={!!busy}>
          <LocateFixed />
          Use my location
        </button>
      )}
      {accuracy != null && <p className="muted">GPS accuracy ±{accuracy} m</p>}
      {origin && destination && (
        <button className="primary wide" disabled={!!busy} onClick={plan}>
          Preview route <ArrowRight size={20} />
        </button>
      )}
      {query && !places.length && !busy && !error && (
        <p className="muted">Press Search or Enter to look up a place or latitude, longitude.</p>
      )}
      {recent && (
        <div className="group-title">
          Recent destinations
          <button className="link" onClick={clear}>
            Clear
          </button>
        </div>
      )}
      <div className="results">
        {(recent ? settings.recents : places).map((place, i) => (
          <button className="row" key={i} onClick={() => choose(place)}>
            {recent ? <Clock3 /> : <MapPin />}
            <span>
              {place.name}
              <small>{place.detail || [place.lat.toFixed(5), place.lon.toFixed(5)].join(', ')}</small>
            </span>
          </button>
        ))}
      </div>
      {!query && !destination && !busy && (
        <button className="row sample" onClick={() => onRoute(demoRoute)}>
          <RouteIcon />
          <span>
            Kuala Lumpur demo<small>Sample route · works offline</small>
          </span>
          <ArrowRight />
        </button>
      )}
      <p className="muted footnote">
        Place search uses Photon. Routing uses Valhalla. Searches and selected locations go to these services.
        Map data ©{' '}
        <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">
          OpenStreetMap contributors
        </a>
        .
      </p>
    </>
  )
}
