import { useEffect, useRef, useState } from 'react'
import {
  ArrowDownUp,
  ArrowRight,
  ClipboardPaste,
  Clock3,
  ExternalLink,
  Globe,
  LocateFixed,
  MapPin,
  MapPinned,
  Search,
  Star,
  Store,
  X,
} from 'lucide-react'
import type { Place, Point, Route } from '../types'
import { shopWords } from '../navigation/shops'
import {
  calculateRoutes,
  googleMapsSearchUrl,
  locate,
  searchPlaces,
  type Fix,
} from '../navigation'
import type { Settings } from '../storage'
import { SavedButton } from './Saved'

type Field = 'From' | 'To'
export type Plan = { From?: Place; To?: Place; field?: Field; pinName?: string; query?: string }
type PlannerProps = {
  settings: Settings
  update: (change: Partial<Settings>) => void
  initial: Plan
  fix?: Fix
  mapCenter?: Point
  onFix: (fix: Fix) => void
  onRoute: (routes: Route[]) => void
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
  mapCenter,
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
  const [drafts, setDrafts] = useState({
    From: initial.field === 'From' && initial.query ? initial.query : '',
    To: initial.field !== 'From' && initial.query ? initial.query : '',
  })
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
  useEffect(() => {
    if (initial.query && initial.query.trim().length >= 2) {
      find(initial.query)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initial.query])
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
      const key = shopWords(text).join(' ')
      const saved =
        key && !text.includes('://')
          ? favourites.filter((p) => shopWords(p.name).join(' ').includes(key))
          : []
      const withSaved = (list: Place[]) => [
        ...saved,
        ...list.filter((p) => !saved.some((s) => s.lat === p.lat && s.lon === p.lon)),
      ]
      const bias = origin && !origin.device ? origin : (mapCenter ?? fix)
      if (saved.length) setPlaces(saved)
      const results = await searchPlaces(
        text,
        bias,
        signal,
        (list) => setPlaces(withSaved(list)),
        settings.googleApiKey,
      ).catch((error) => {
        if (saved.length) return []
        throw error
      })
      if (signal.aborted) return
      const final = withSaved(results)
      setPlaces(final)
      // If the user pasted a direct Google Maps pin or coordinates, select immediately if unique
      if (final.length === 1 && (final[0].source === 'Pin' || /https?:\/\/|^geo:/i.test(text.trim()))) {
        choose(final[0])
        return
      }
      if (!final.length)
        showError('No matches in Malaysia. Try adding the town, paste a Google Maps link, or search on Google Maps.')
    })
  }
  function edit(which: Field, value: string) {
    cancel()
    setField(which)
    if (which === 'To') setDest(undefined)
    else setOrigin(undefined)
    setQuery(value, which)
    const trimmed = value.trim()
    if (/https?:\/\/|^geo:/i.test(trimmed)) {
      typing.current = setTimeout(() => find(trimmed), 80)
      return
    }
    if (trimmed.length >= 3 && (!/^[-+0-9.,\s]+$/.test(trimmed) || trimmed.includes(',')))
      typing.current = setTimeout(() => find(trimmed), 480)
  }
  async function pasteGoogleLink() {
    try {
      const clip = (await navigator.clipboard.readText()).trim()
      if (!clip) {
        showError('Clipboard is empty. Copy a place or link from Google Maps first.')
        return
      }
      edit(field, clip)
      find(clip)
    } catch {
      showError('Clipboard permission blocked. Paste the Google Maps link directly into the search box.')
      inputs.current[field]?.focus()
    }
  }
  function plan(useGPS = false) {
    const refresh = useGPS || (here && !fresh)
    if (!origin && !refresh) return
    void run(refresh ? 'Getting your location…' : 'Finding all routes…', async (signal) => {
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
        setBusy('Finding all routes…')
      }
      if (!from || !destination) return
      const options = await calculateRoutes(from, destination, settings.preferences, signal)
      if (!signal.aborted) onRoute(options)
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
          {place.source === 'Google' ? <Globe /> : place.source === 'Overture' ? <Store /> : <Icon />}
          <span>
            {place.name}
            {place.source === 'Google' && <em className="source-tag">Google</em>}
            <small>{place.detail || [place.lat.toFixed(5), place.lon.toFixed(5)].join(', ')}</small>
          </span>
        </button>
        {!saveAs && <SavedButton place={place} saved={settings.saved} update={update} />}
      </div>
    ))
  }
  return (
    <>
      <div className="place-scope">
        <span>
          <MapPin size={15} /> Malaysia
        </span>
        Places, shops, Google Maps links &amp; pins
      </div>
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
                    saveAs
                      ? 'Search address or paste Google Maps link'
                      : which === 'To'
                        ? 'Search place or paste Google Maps link'
                        : 'Starting point'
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
          Show routes &amp; tolls <ArrowRight size={19} />
        </button>
      )}
      {destination && !saveAs && (
        <div className="chosen-stop">
          <MapPin size={18} />
          <span>{destination.detail || destination.name}</span>
          <SavedButton place={destination} saved={settings.saved} update={update} />
        </div>
      )}
      <div className="planner-quick-actions">
        {typeof navigator !== 'undefined' && 'clipboard' in navigator && !query && (
          <button type="button" className="chip-action" onClick={() => void pasteGoogleLink()} disabled={!!busy}>
            <ClipboardPaste size={15} />
            Paste Google Maps link
          </button>
        )}
        {query.trim().length >= 2 && !/https?:\/\//i.test(query) && (
          <a
            className="chip-action"
            href={googleMapsSearchUrl(query)}
            target="_blank"
            rel="noreferrer"
          >
            <ExternalLink size={15} />
            Find on Google Maps
          </a>
        )}
      </div>
      {onPick && !saveAs && (
        <button
          className={query ? 'row link pin-search' : 'row link'}
          disabled={!!busy && !query}
          onClick={() =>
            onPick({
              From: origin,
              To: destination,
              field,
              pinName:
                query.includes('://') || !/\p{L}/u.test(query) ? undefined : query.trim().slice(0, 100),
            })
          }
        >
          <MapPinned />
          {query ? 'Drop a pin for this place' : 'Choose ' + (field === 'To' ? 'destination' : 'start') + ' on map'}
        </button>
      )}
      <div className="results">{results(places, 'search')}</div>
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
        Tip: Install ATLAS to share places directly from Google Maps via Share → ATLAS, or add a Google Places
        key in Settings.
      </p>
    </>
  )
}
