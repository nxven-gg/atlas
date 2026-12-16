import { useEffect, useRef, useState } from 'react'
import {
  ArrowDownUp,
  ArrowRight,
  Clock3,
  LocateFixed,
  MapPin,
  MapPinned,
  Search,
  Star,
  X,
} from 'lucide-react'
import type { Place, Route } from '../types'
import { calculateRoute, locate, searchPlaces, type Fix } from '../navigation'
import type { Settings } from '../storage'
import { SavedButton } from './Saved'

type Field = 'From' | 'To'
export type Plan = { From?: Place; To?: Place; field?: Field }
type PlannerProps = {
  settings: Settings
  update: (change: Partial<Settings>) => void
  initial: Plan
  fix?: Fix
  onFix: (fix: Fix) => void
  onRoute: (route: Route) => void
  onPick?: (data: Plan) => void
  saveAs?: 'home' | 'work'
  close: () => void
}

function currentLocation(fix: Fix): Place {
  return { lat: fix.lat, lon: fix.lon, name: 'Current location', device: true }
}

export function Planner({
  settings,
  update,
  initial,
  fix,
  onFix,
  onRoute,
  onPick,
  saveAs,
  close,
}: PlannerProps) {
  const fresh = fix && Date.now() - fix.timestamp < 30000 ? fix : undefined
  const [origin, setOrigin] = useState<Place | undefined>(
    initial.From ?? (!saveAs && fresh && initial.field !== 'From' ? currentLocation(fresh) : undefined),
  )
  const [destination, setDest] = useState(initial.To)
  const [field, setField] = useState<Field>(initial.field ?? (initial.To && !origin ? 'From' : 'To'))
  const [drafts, setDrafts] = useState({ From: '', To: '' })
  const query = drafts[field]
  function setQuery(value: string, target = field) {
    setDrafts((current) => ({ ...current, [target]: value }))
  }
  const [places, setPlaces] = useState<Place[]>([])
  const [error, showError] = useState('')
  const [busy, setBusy] = useState('')
  const request = useRef<AbortController | null>(null)
  const typing = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const inputs = useRef<Partial<Record<Field, HTMLInputElement | null>>>({})
  const here = origin?.device
  function cancel() {
    clearTimeout(typing.current)
    request.current?.abort()
    setBusy('')
    setPlaces([])
    showError('')
  }
  useEffect(
    () => () => {
      clearTimeout(typing.current)
      request.current?.abort()
    },
    [],
  )
  function focus(which: Field) {
    if (field !== which) {
      cancel()
      setField(which)
      if (drafts[which].trim().length >= 2) find(drafts[which])
    }
    inputs.current[which]?.select()
  }
  function choose(place: Place) {
    cancel()
    if (saveAs) {
      update({ [saveAs]: place })
      close()
      return
    }
    setQuery('')
    if (field === 'From') {
      setOrigin(place)
      if (!destination) inputs.current.To?.focus()
    } else {
      setDest(place)
      if (!origin) {
        setField('From')
        if (drafts.From) find(drafts.From)
      }
    }
  }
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
  function find(text: string) {
    if (text.trim().length < 2) return
    void run('Finding places…', async (signal) => {
      const results = await searchPlaces(text, origin ?? fix, signal)
      if (signal.aborted) return
      setPlaces(results)
      if (!results.length) showError('No places found. Try a town, address or coordinates.')
    })
  }
  function edit(which: Field, value: string) {
    cancel()
    setField(which)
    if (which === 'To') setDest(undefined)
    else setOrigin(undefined)
    setQuery(value, which)
    if (value.trim().length >= 3 && (!/^[-+0-9.,\s]+$/.test(value) || value.includes(',')))
      typing.current = setTimeout(() => find(value), 600)
  }
  function plan(useGPS = false) {
    const refresh = useGPS || (here && !fresh)
    if (!origin && !refresh) return
    void run(refresh ? 'Getting your location…' : 'Calculating route…', async (signal) => {
      let from = origin
      if (refresh) {
        const result = await locate(settings.highAccuracy)
        if (signal.aborted) return
        onFix(result)
        from = currentLocation(result)
        setOrigin(from)
        setQuery('', 'From')
        if (!destination) {
          setField('To')
          inputs.current.To?.focus()
          return
        }
        setBusy('Calculating route…')
      }
      if (!from || !destination) return
      const result = await calculateRoute(from, destination, settings.preferences, signal)
      if (!signal.aborted) onRoute(result)
    })
  }
  const fields: Field[] = saveAs ? ['To'] : ['From', 'To']
  const showList = !query && !busy && !(origin && destination)
  const favourites = [settings.home, settings.work, ...settings.saved].filter(
    (place): place is Place => !!place,
  )
  function results(list: Place[], kind: 'recent' | 'saved' | 'search') {
    const Icon = kind === 'recent' ? Clock3 : kind === 'saved' ? Star : MapPin
    return list.map((place, i) => (
      <div className="place-result" key={kind + i}>
        <button className="row" onClick={() => choose(place)}>
          <Icon />
          <span>
            {place.name}
            <small>{place.detail || [place.lat.toFixed(5), place.lon.toFixed(5)].join(', ')}</small>
          </span>
        </button>
        {!saveAs && <SavedButton place={place} saved={settings.saved} update={update} />}
      </div>
    ))
  }
  return (
    <>
      <div className="places">
        <form
          onSubmit={(e) => {
            e.preventDefault()
            if (!busy && query) find(query)
            else if (!busy && origin && destination) plan()
          }}
        >
          {fields.map((which) => {
            const value = which === 'From' ? origin : destination
            return (
              <div className={'place ' + (field === which ? 'active' : '')} key={which}>
                {saveAs ? <MapPin size={18} /> : <span className="from-to">{which}</span>}
                <input
                  aria-label={which}
                  ref={(el) => {
                    inputs.current[which] = el
                  }}
                  data-current-input={which === field && !value ? 'yes' : undefined}
                  autoComplete="off"
                  enterKeyHint="search"
                  placeholder={
                    saveAs ? 'Search for an address' : which === 'To' ? 'Destination' : 'Starting point'
                  }
                  value={value?.name ?? drafts[which]}
                  onFocus={() => focus(which)}
                  onChange={(e) => edit(which, e.target.value)}
                />
                {value ? (
                  <button
                    type="button"
                    aria-label={'Clear ' + which}
                    className="bare"
                    onClick={() => {
                      edit(which, '')
                      inputs.current[which]?.focus()
                    }}
                  >
                    <X size={17} />
                  </button>
                ) : (
                  field === which && (
                    <button
                      type="submit"
                      aria-label="Search places"
                      disabled={!!busy || query.trim().length < 2}
                      className="bare"
                    >
                      <Search size={20} />
                    </button>
                  )
                )}
              </div>
            )
          })}
        </form>
        {!saveAs && (
          <button
            className="bare"
            aria-label="Swap places"
            disabled={!origin || !destination || !!busy}
            onClick={() => {
              if (!origin || !destination) return
              setOrigin(destination)
              setDest(
                origin.device
                  ? {
                      lat: origin.lat,
                      lon: origin.lon,
                      name: origin.lat.toFixed(5) + ', ' + origin.lon.toFixed(5),
                    }
                  : origin,
              )
              cancel()
            }}
          >
            <ArrowDownUp size={20} />
          </button>
        )}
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
      {!saveAs && !origin && !query && !drafts.From && (
        <button
          className={destination ? 'primary wide' : 'row link'}
          onClick={() => plan(true)}
          disabled={!!busy}
        >
          <LocateFixed size={19} />
          {destination ? 'Route from my location' : 'Use my location'}
        </button>
      )}
      {here && fix && !saveAs && <p className="muted">GPS accuracy ±{Math.round(fix.accuracy)} m</p>}
      {origin && destination && (
        <button className="primary wide" disabled={!!busy} onClick={() => plan()}>
          Get directions <ArrowRight size={19} />
        </button>
      )}
      {destination && !saveAs && (
        <div className="chosen-stop">
          <MapPin size={18} />
          <span>{destination.detail || destination.name}</span>
          <SavedButton place={destination} saved={settings.saved} update={update} />
        </div>
      )}
      <div className="results">{results(places, 'search')}</div>
      {onPick && !saveAs && !query && (
        <button
          className="row link"
          disabled={!!busy}
          onClick={() => onPick({ From: origin, To: destination, field })}
        >
          <MapPinned />
          Choose {field === 'To' ? 'destination' : 'start'} on map
        </button>
      )}
      {showList && favourites.length > 0 && (
        <>
          <h3>Saved places</h3>
          {results(favourites, 'saved')}
        </>
      )}
      {showList && settings.recents.length > 0 && (
        <>
          <div className="group-title">
            Recent destinations
            <button className="link" onClick={() => update({ recents: [] })}>
              Clear
            </button>
          </div>
          {results(settings.recents, 'recent')}
        </>
      )}
      <p className="muted footnote">
        Photon receives your search and approximate area. Valhalla receives your route endpoints. Map data ©{' '}
        <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">
          OpenStreetMap contributors
        </a>
        .
      </p>
    </>
  )
}
