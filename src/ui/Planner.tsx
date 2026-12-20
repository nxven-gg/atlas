import { Fragment, useEffect, useRef, useState } from 'react'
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
import { addressQuery, matchAddress } from '../navigation/addresses'
import { rankResults, shopWords } from '../navigation/shops'
import { expandMapsLink, parseSharedInput, parseShareParams } from '../navigation/googlePlaces'
import { distance } from '../navigation/geo'
import { planJourney } from '../navigation/itinerary'
import { GoogleSearch } from './GoogleSearch'
import {
  googleMapsSearchUrl,
  locate,
  searchPlaces,
  type Fix,
} from '../navigation'
import { formatDistance, type Settings } from '../storage'
import { SavedButton } from './Saved'

type Field = 'From' | 'To' | 'Stop'
export type Plan = { stops?: Place[]; From?: Place; To?: Place; field?: Field; pinName?: string; query?: string; message?: string; bias?: Point }

export function sharedPlan(params: URLSearchParams): Plan | undefined {
  try {
    const shared = parseShareParams(params.toString())
    if (shared.kind === 'place') return { To: shared.place }
    if (shared.kind === 'short') return { field: 'To', query: shared.url }
    if (shared.kind === 'query') return { field: 'To', query: shared.query, bias: shared.bias }
  } catch (error) {
    return { field: 'To', message: (error as Error).message }
  }
}

export async function readMapsClipboard() {
  try {
    const text = (await navigator.clipboard.readText()).trim()
    if (text) return text
  } catch {
    throw new Error('Paste in the search box to share an address or Google Maps link.')
  }
  throw new Error('Copy a place, address or link from Google Maps first.')
}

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

function MapsLink({ search }: { search: string | Place }) {
  const pin = typeof search !== 'string' && !search.googlePlaceId &&
    (search.source === 'Pin' || search.source === 'Google')
  return (
    <a className="chip-action" href={googleMapsSearchUrl(search)} target="_blank" rel="noreferrer">
      <ExternalLink size={16} />
      {typeof search === 'string' ? 'Search Google Maps' : pin ? 'Open pin in Google Maps' : 'Photos & hours on Google Maps'}
    </a>
  )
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
  const [stops, setStops] = useState(initial.stops ?? [])
  const [adding, setAdding] = useState(initial.field === 'Stop')
  const [field, setField] = useState<Field>(initial.field ?? (initial.To && !origin ? 'From' : 'To'))
  const [drafts, setDrafts] = useState({
    Stop: '',
    From: initial.field === 'From' && initial.query ? initial.query : '',
    To: initial.field !== 'From' && initial.query ? initial.query : '',
  })
  const query = drafts[field]
  const address = addressQuery(query)
  function setQuery(value: string, target = field) {
    setDrafts((current) => ({ ...current, [target]: value }))
  }
  const [places, setPlaces] = useState<Place[]>([])
  const [error, showError] = useState(initial.message ?? '')
  const [busy, setBusy] = useState('')
  const request = useRef<AbortController | null>(null)
  const typing = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const inputs = useRef<Partial<Record<Field, HTMLInputElement | null>>>({})
  const here = origin?.device
  const [google, setGoogle] = useState(false)
  const [googleQuery, setGoogleQuery] = useState('')
  const [near, setNear] = useState<Fix>()
  const gps = fresh ?? (near && Date.now() - near.timestamp < 30000 ? near : undefined)
  const bias = gps ?? origin ?? mapCenter
  const canSearch = query.trim().length >= 2 && !/https?:|^geo:|^[-+0-9.,\s]+$/i.test(query.trim())
  const useGoogle = google && !!settings.googleApiKey && !saveAs && canSearch
  useEffect(() => {
    setGoogleQuery('')
    if (!useGoogle) return
    const timer = setTimeout(() => setGoogleQuery(query.trim()), 520)
    return () => clearTimeout(timer)
  }, [query, useGoogle])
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
    if (initial.query && initial.query.trim().length >= 2) find(initial.query, false, initial.bias ?? bias)
  }, [initial.query])
  function focus(which: Field) {
    if (field !== which) {
      cancel()
      setField(which)
      if (drafts[which].trim().length >= 2) find(drafts[which], false, bias, which)
    }
    inputs.current[which]?.select()
  }
  function choose(place: Place, target = field) {
    setGoogle(false)
    cancel()
    if (saveAs) {
      update({ [saveAs]: place })
      close()
      return
    }
    setQuery('', target)
    if (target === 'Stop') {
      setStops(current => [...current, place])
      setAdding(false)
      setField('To')
      return
    }
    if (target === 'From') {
      setOrigin(place)
      if (!destination) inputs.current.To?.focus()
    } else {
      setDest(place)
      if (!origin) {
        setField('From')
        if (drafts.From) find(drafts.From, false, bias, 'From')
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
  async function locateNearby() {
    cancel()
    const controller = new AbortController()
    request.current = controller
    setBusy('Getting your location…')
    try {
      const result = await locate(settings.highAccuracy)
      if (controller.signal.aborted) return
      setNear(result)
      onFix(result)
      setBusy('')
      if (!useGoogle) find(query, false, result)
    } catch (error) {
      if (controller.signal.aborted) return
      setBusy('')
      showError((error as Error).message)
    }
  }
  function find(text: string, submitted = false, point = bias, target = field) {
    if (text.trim().length < 2) return
    void run('Finding places…', async (signal) => {
      if (/https?:\/\/|^geo:|[\r\n]/i.test(text)) {
        let shared = parseSharedInput(text)
        if (shared.kind === 'short') {
          setBusy('Opening Google Maps link…')
          try {
            shared = await expandMapsLink(shared.url, signal)
          } catch (error) {
            if (!signal.aborted) setQuery('', target)
            throw error
          }
          if (signal.aborted) return
        }
        if (shared.kind === 'place') {
          choose(shared.place, target)
          return
        }
        if (shared.kind === 'query') {
          text = shared.query
          point = shared.bias ?? point
          setQuery(text, target)
          setBusy('Finding places…')
        }
      }
      const key = shopWords(text).join(' ')
      const saved =
        key && !text.includes('://')
          ? favourites.filter((p) => shopWords(p.name).join(' ').includes(key))
          : []
      const withSaved = (list: Place[]) => rankResults(text, [...saved, ...list], point)
      if (saved.length) setPlaces(saved)
      const results = await searchPlaces(
        text,
        point,
        signal,
        (list) => setPlaces(withSaved(list)),
        submitted,
      ).catch((error) => {
        if (saved.length) return []
        throw error
      })
      if (signal.aborted) return
      const final = withSaved(results)
      setPlaces(final)
      if (!final.length)
        showError('No matches in Malaysia. Try the street with its postcode or choose a pin.')
    })
  }
  function edit(which: Field, value: string) {
    cancel()
    setField(which)
    if (which === 'To') setDest(undefined)
    else if (which === 'From') setOrigin(undefined)
    setQuery(value, which)
    const trimmed = value.trim()
    if (/https?:\/\/|^geo:|[\r\n]/i.test(trimmed)) {
      setGoogle(false)
      typing.current = setTimeout(() => find(trimmed, false, bias, which), 80)
      return
    }
    if (google && settings.googleApiKey && !saveAs && !/^[-+0-9.,\s]+$/.test(trimmed)) return
    if (trimmed.length >= 3 && (!/^[-+0-9.,\s]+$/.test(trimmed) || trimmed.includes(',') || /^\d{5}$/.test(trimmed)))
      typing.current = setTimeout(() => find(trimmed), 325)
  }
  async function pasteGoogleLink() {
    try {
      const clip = await readMapsClipboard()
      setGoogle(false)
      edit(field, clip)
      clearTimeout(typing.current)
      find(clip)
    } catch (error) {
      showError((error as Error).message)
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
      const options = await planJourney(from, stops, destination, settings.preferences, signal)
      if (!signal.aborted) onRoute(options)
    })
  }
  const fields: Field[] = saveAs ? ['To'] : adding ? ['From', 'Stop', 'To'] : ['From', 'To']
  const showList = !query && !busy && (adding || !(origin && destination))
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
            {kind === 'search' && bias && <em className="source-tag">{formatDistance(distance(bias,place),settings.distanceUnit)}</em>}
            {place.hours && <small className="hours">Hours · {place.hours}</small>}
            <small>{place.detail || [place.lat.toFixed(5), place.lon.toFixed(5)].join(', ')}</small>
            {kind === 'search' && address?.number && !matchAddress(address, place).hasNumber &&
              <small className="address-check">Check house number</small>}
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
        {address ? 'Address matches first' : gps ? 'Nearest first · GPS' : origin ? 'Nearest to start' : mapCenter ? 'Nearest to map centre' : 'Search places and shops'}
      </div>
      <div className="places">
        <form
          onSubmit={(e) => {
            e.preventDefault()
            if (useGoogle) setGoogleQuery(query.trim())
            else if (query && (!busy || busy === 'Finding places…')) find(query, true)
            else if (!busy && !adding && origin && destination) plan()
          }}
        >
          {fields.map((which) => {
            const value = which === 'From' ? origin : which === 'To' ? destination : undefined
            return (
              <Fragment key={which}>
                <div className={'place ' + (field === which ? 'active' : '')}>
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
                        ? 'Search a place or address'
                        : which === 'Stop' ? 'Search for a stop'
                        : which === 'To'
                          ? 'House no., street, postcode or shop'
                          : 'Starting point'
                    }
                    value={value?.name ?? drafts[which]}
                    onFocus={() => focus(which)}
                    onPaste={(event) => {
                      // Single-line inputs normally strip the breaks between a name, address and URL.
                      const clip = event.clipboardData.getData('text/plain')
                      if (/[\r\n]/.test(clip)) {
                        event.preventDefault()
                        edit(which, clip)
                      }
                    }}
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
                        disabled={(!!busy && busy !== 'Finding places…') || query.trim().length < 2}
                        className="bare"
                      >
                        <Search size={20} />
                      </button>
                    )
                  )}
                </div>
                {which === 'From' && stops.map((stop, i) => (
                  <div key={i} className="stop-row">
                    <b>Stop {i + 1}</b><span>{stop.name}</span>
                    {i > 0 && <button type="button" disabled={!!busy} onClick={() => {
                      const list = [...stops]
                      list.splice(i - 1, 0, ...list.splice(i, 1))
                      setStops(list)
                    }} aria-label={'Move stop ' + (i+1) + ' up'}>↑</button>}
                    <button type="button" disabled={!!busy} onClick={() => setStops(stops.filter((_, j) => i !== j))}
                      aria-label={'Remove stop ' + (i+1)}><X size={17} /></button>
                  </div>
                ))}
              </Fragment>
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
              setStops([...stops].reverse())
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
      {!saveAs && <div className="stop-list">
        {(destination || adding) && <button className="link" disabled={!!busy} onClick={() => {
          cancel()
          setAdding(!adding)
          setField(adding ? 'To' : 'Stop')
          setQuery('', 'Stop')
          if (!adding) requestAnimationFrame(() => inputs.current.Stop?.focus())
        }}>{adding ? 'Cancel stop' : '+ Add stop'}</button>}
      </div>}
      {canSearch && (
        <div className="search-sources">
          {settings.googleApiKey && !saveAs && (
            <div className="segments">
              <button aria-pressed={!useGoogle} onClick={() => { setGoogle(false); find(query) }}>Atlas</button>
              <button aria-pressed={useGoogle} onClick={() => { cancel(); setGoogle(true) }}>Google Maps</button>
            </div>
          )}
          {!gps && <button className="chip-action" onClick={() => void locateNearby()}>
            <LocateFixed size={17} /> Nearest to me
          </button>}
          <MapsLink search={query} />
        </div>
      )}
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
      {origin && destination && !adding && (
        <button className="primary wide" disabled={!!busy} onClick={() => plan()}>
          Show routes &amp; tolls <ArrowRight size={19} />
        </button>
      )}
      {destination && !adding && !saveAs && (
        <div className="chosen-stop">
          <MapPin size={18} />
          <span>
            {destination.source === 'Google' && !destination.googlePlaceId
              ? 'Google Maps · ' + destination.lat.toFixed(5) + ', ' + destination.lon.toFixed(5)
              : destination.detail || destination.name}
            {destination.hours && <small className="selected-hours"><Clock3 size={15} /> {destination.hours}</small>}
          </span>
          {!destination.googlePlaceId && <SavedButton place={destination} saved={settings.saved} update={update} />}
        </div>
      )}
      {destination && !destination.device && !saveAs && !query && <div className="planner-quick-actions">
        <MapsLink search={destination} />
      </div>}
      {useGoogle && googleQuery && <GoogleSearch key={googleQuery} query={googleQuery}
        apiKey={settings.googleApiKey!} unit={settings.distanceUnit} bias={bias} choose={choose} />}
      {!useGoogle && <div className="results">{results(rankResults(query,places,bias), 'search')}</div>}
      <div className="planner-quick-actions">
        {!query && !(origin && destination) && (
          <button type="button" className="chip-action" onClick={() => void pasteGoogleLink()} disabled={!!busy}>
            <ClipboardPaste size={15} />
            Paste from Google Maps
          </button>
        )}
      </div>
      {!query && !destination && !saveAs && (
        <p className="muted share-help">
          Type a street and postcode, or paste an address. Google Maps also supports Share → ATLAS on compatible phones.
        </p>
      )}
      {onPick && !saveAs && (
        <button
          className={query ? 'row link pin-search' : 'row link'}
          disabled={!!busy && !query}
          onClick={() =>
            onPick({
              stops,
              From: origin,
              To: destination,
              field,
              pinName:
                query.includes('://') || !/\p{L}/u.test(query) ? undefined : query.trim().slice(0, 100),
            })
          }
        >
          <MapPinned />
          {query ? 'Drop a pin for this place' : 'Choose ' + (field === 'To' ? 'destination' : field === 'Stop' ? 'stop' : 'start') + ' on map'}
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
        {settings.googleApiKey ? 'Choose Google Maps to see photos and opening hours where available.'
          : 'Tap Search for more addresses and opening hours.'}
      </p>
    </>
  )
}
