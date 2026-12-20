import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import {
  ArrowUpRight,
  BriefcaseBusiness,
  ChevronRight,
  ClipboardPaste,
  Clock3,
  House,
  LocateFixed,
  MapPin,
  Minus,
  Plus,
  QrCode,
  Star,
  X,
  Navigation,
  LoaderCircle,
} from 'lucide-react'
import type { Place, Point } from '../types'
import type { Settings } from '../storage'
import { locate, type Fix } from '../navigation'
import type { Screen } from './Panel'
import { readMapsClipboard, sharedPlan, type Plan } from './Planner'

const HomeMap = lazy(() => import('../map/HomeMap'))

export const shortcuts = [
  { name: 'Home', key: 'home', icon: House, panel: 'Set home' },
  { name: 'Work', key: 'work', icon: BriefcaseBusiness, panel: 'Set work' },
] as const

type Props = {
  settings: Settings
  online: boolean
  open: (screen: Screen) => void
  plan: (initial?: Plan) => void
  picking?: Plan
  cancelPick: () => void
  fix?: Fix
  onFix: (fix: Fix) => void
  onMapCenter: (point: Point) => void
}

export function Home({ settings, online, open, plan, picking, cancelPick, fix, onFix, onMapCenter }: Props) {
  const [zoom, zoomBy] = useState(0)
  const [recenter, center] = useState(0)
  const [busy, locating] = useState(false)
  const [error, report] = useState('')
  const active = useRef(0)
  const pending = useRef(false)
  async function refreshLocation(silent = false) {
    if (pending.current) return
    const id = ++active.current
    pending.current = true
    locating(true)
    report('')
    try {
      const result = await locate(settings.highAccuracy)
      if (active.current !== id) return
      onFix(result)
      center((value) => value + 1)
    } catch (error) {
      if (!silent && active.current === id)
        report(error instanceof Error ? error.message : 'Location unavailable')
    } finally {
      pending.current = false
      if (active.current === id) locating(false)
    }
  }
  useEffect(() => {
    let mounted = true
    navigator.permissions
      ?.query({ name: 'geolocation' })
      .then(({ state }) => {
        if (mounted && state === 'granted' && (!fix || Date.now() - fix.timestamp > 30000))
          void refreshLocation(true)
      })
      .catch(() => {})
    return () => {
      mounted = false
      active.current++
    }
  }, [])
  async function pasteDestination() {
    try {
      const text = await readMapsClipboard()
      plan(sharedPlan(new URLSearchParams({ share_text: text })) ?? { field: 'To' })
    } catch (error) {
      plan({ field: 'To', message: (error as Error).message })
    }
  }
  function pin(place: Place) {
    if (picking?.pinName && place.source === 'Pin') place = { ...place, name: picking.pinName }
    const field = picking?.field || 'To'
    if (field === 'Stop') {
      plan({ ...picking, stops: [...(picking?.stops ?? []), place], field: 'To' })
      return
    }
    const next = { ...picking, [field]: place }
    plan({ ...next, field: field === 'From' ? 'To' : undefined })
  }
  return (
    <>
      <Suspense
        fallback={
          <div className="map-loading">
            <LoaderCircle className="spin" /> Loading map
          </div>
        }
      >
        <HomeMap
          night={settings.night}
          online={online}
          position={fix}
          onMapCenter={onMapCenter}
          recenter={recenter}
          zoomDelta={zoom}
          onChoose={pin}
          credits={() => open('Map credits')}
        />
      </Suspense>
      <div className="home-map-buttons">
        <div className="glass zoom">
          <button aria-label="Zoom in" onClick={() => zoomBy((value) => value + 1)}>
            <Plus />
          </button>
          <button aria-label="Zoom out" onClick={() => zoomBy((value) => value - 1)}>
            <Minus />
          </button>
        </div>
        <button
          className="locate glass"
          aria-label="Locate me"
          title="Locate me"
          onClick={() => refreshLocation()}
          disabled={busy}
        >
          {busy ? <LoaderCircle className="spin" /> : <LocateFixed />}
        </button>
      </div>
      <section className="home-card glass" aria-label="Trip planner">
        {error && (
          <div className="location-error" role="alert">
            <span>{error}</span>
            <button onClick={() => report('')} aria-label="Dismiss">
              <X size={17} />
            </button>
          </div>
        )}
        {picking ? (
          <div className="pin-hint">
            <MapPin />
            <strong>{picking.field === 'From' ? 'Tap your starting point' : picking.field === 'Stop' ? 'Tap your stop' : 'Tap your destination'}</strong>
            <button onClick={cancelPick} className="link">
              Cancel
            </button>
          </div>
        ) : (
          <>
            <div className="quick-plan">
              <button className="choose-start" onClick={() => plan({ field: 'From' })}>
                <b>A</b>
                <span>From</span>
                <strong>
                  {fix && Date.now() - fix.timestamp < 30000 ? 'Current location' : 'Starting point'}
                </strong>
              </button>
              <button className="choose-end" aria-label="Plan a drive" onClick={() => plan()}>
                <b>B</b>
                <span>To</span>
                <strong>Where to?</strong>
                <ArrowUpRight size={21} />
              </button>
            </div>
            <div className="shortcuts">
              {shortcuts.map(({ name, key, icon: Icon, panel }) => (
                <button
                  key={key}
                  className={key}
                  onClick={() => (settings[key] ? plan({ To: settings[key] }) : open(panel))}
                >
                  <i>
                    <Icon />
                  </i>
                  {name}
                </button>
              ))}
              <button className="paste-maps" aria-label="Paste destination from Google Maps"
                title="Paste a place, address or Google Maps link" onClick={pasteDestination}>
                <i><ClipboardPaste /></i>
                Paste
              </button>
              <button className="saved" onClick={() => open('Saved places')}>
                <i>
                  <Star />
                </i>
                Saved
              </button>
              <button className="share-shortcut" aria-label="Share your drive" onClick={() => open('Share your drive')}>
                <i><QrCode /></i>
                Share
              </button>
            </div>
            {settings.recents.slice(0, 2).map((place, i) => (
              <button className="home-recent" key={i} onClick={() => plan({ To: place })}>
                <Clock3 size={19} />
                <span>{place.name}</span>
                <ChevronRight size={17} />
              </button>
            ))}
            {!online ? (
              <button className="home-location" onClick={() => open('Saved places')}>
                <Navigation size={16} /> Offline · Open saved routes
              </button>
            ) : (
              <button className="home-location" onClick={() => refreshLocation()} disabled={busy}>
                <Navigation size={16} fill="currentColor" />
                {busy
                  ? 'Finding your location…'
                  : fix
                    ? 'My location · ±' + Math.round(fix.accuracy) + ' m'
                    : 'Use my location'}
              </button>
            )}
          </>
        )}
      </section>
    </>
  )
}
