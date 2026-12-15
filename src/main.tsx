import { createRoot } from 'react-dom/client'
import { lazy, Suspense, useEffect, useState } from 'react'
import { Camera, CarFront, Clock3, Layers, Search, Settings2, Volume2, VolumeX } from 'lucide-react'
import { DrivingScene } from './world'
import { guidance } from './voice'
import { useSettings } from './storage'
import { useNavigation } from './navigation'
import type { Place, Route } from './types'
import { Planner } from './ui/Planner'
import { Panel, type Screen } from './ui/Panel'
import { Preferences } from './ui/Preferences'
import { Instruction, Junction, Speed, Steps } from './ui/Guidance'
import { Trip } from './ui/Trip'
import './style.css'
import './mobile.css'

const MapView = lazy(() => import('./map/MapView'))

function App() {
  const { settings: s, update, ready, failed } = useSettings()
  const nav = useNavigation({
    preferences: s.preferences,
    highAccuracy: s.highAccuracy,
    onCue: (event, text) => {
      void guidance.play(event, text)
    },
  })
  const [screens, push] = useState<Screen[]>([])
  const [recent, setRecent] = useState<Place>()
  const [full, fullMap] = useState(false)
  const [noGL, unavailable] = useState(false)
  const [online, connected] = useState(navigator.onLine)
  const [context, setContext] = useState<{ source: Route; data: Route }>()
  const screen = screens.at(-1)
  const open = (name: Screen) => {
    if ((name === 'Vehicle' || name === 'Camera') && !noGL) fullMap(false)
    push((list) => [...list, name])
  }
  const close = () => {
    push([])
    setRecent(undefined)
  }
  const details = () => open('Route details')
  const route = nav.route
  const world = route === context?.source ? context.data : route
  const preview = nav.mode === 'preview'
  useEffect(() => {
    guidance.configure({ presetId: s.voiceId, volume: s.muted ? 0 : s.volume })
    if (s.muted) guidance.stop()
  }, [s.muted, s.voiceId, s.volume])
  useEffect(() => {
    const sync = () => connected(navigator.onLine)
    window.addEventListener('online', sync)
    window.addEventListener('offline', sync)
    return () => {
      window.removeEventListener('online', sync)
      window.removeEventListener('offline', sync)
    }
  }, [])
  function select(next: Route) {
    guidance.stop()
    nav.preview(next)
    if (!next.demo) {
      const d = next.destination
      update({ recents: [d, ...s.recents.filter((p) => p.lat !== d.lat || p.lon !== d.lon)].slice(0, 8) })
    }
    close()
  }
  function start(mode: 'simulation' | 'live') {
    void guidance.unlock()
    nav.start(mode)
    close()
  }
  function toggleVoice() {
    if (s.muted || !s.volume) {
      void guidance.unlock()
      update({ muted: false, volume: s.volume || 0.85 })
    } else update({ muted: true })
  }
  const status =
    nav.error ||
    (nav.rerouting
      ? 'Recalculating route…'
      : nav.offRoute
        ? 'Off route'
        : nav.gps === 'requesting'
          ? 'Waiting for GPS…'
          : noGL
            ? '3D unavailable. Showing route map.'
            : !online
              ? 'Offline · Search and new routes unavailable'
              : failed
                ? 'Local storage unavailable. Changes are temporary.'
                : '')
  const badge =
    nav.mode === 'simulation'
      ? nav.paused
        ? 'Paused'
        : 'Simulation'
      : nav.mode === 'live'
        ? 'GPS' + (nav.fix ? ' ±' + Math.round(nav.fix.accuracy) + ' m' : '')
        : nav.mode === 'arrived'
          ? 'Arrived'
          : route.demo
            ? 'Demo'
            : 'Preview'
  if (!ready) return <div className="loading">ATLAS</div>
  return (
    <main className={'drive ' + (full ? 'flat ' : '') + (s.night ? 'night' : 'day')}>
      {!full && (
        <DrivingScene
          route={world}
          progress={nav.progress}
          camera={s.camera}
          vehicle={s.vehicle}
          theme={s.theme}
          night={s.night}
          onError={() => {
            unavailable(true)
            fullMap(true)
          }}
        />
      )}
      <div className="shade" />
      {(full || s.map) && (
        <Suspense fallback={null}>
          <MapView
            route={route}
            position={nav.position}
            heading={nav.heading}
            online={online}
            full={full}
            north={s.north}
            expand={() => fullMap(true)}
            credits={() => open('Map credits')}
            onContext={(data) => setContext({ source: route, data })}
          />
        </Suspense>
      )}
      <header className="hud">
        <div className="brand">
          <svg viewBox="0 0 36 36" aria-hidden="true">
            <path d="M18 1 34 34 18 26 2 34Z" fill="#48caff" />
            <path d="M18 1 34 34 18 26Z" fill="#177bff" />
            <path d="M18 12 24 25 18 22 12 25Z" fill="#0c1626" />
          </svg>
          <span className="wordmark">ATLAS</span>
          <span className={'badge ' + nav.mode}>
            <i />
            {badge}
          </span>
        </div>
        <button className="search glass" aria-label="Plan a drive" onClick={() => open('Plan a drive')}>
          <Search size={21} />
          <span>{preview && route.demo ? 'Where to?' : route.destination.name}</span>
        </button>
        <nav className="tools glass" aria-label="Navigation tools">
          <button
            title={s.muted ? 'Enable voice' : 'Mute voice'}
            aria-label={s.muted ? 'Enable voice' : 'Mute voice'}
            onClick={toggleVoice}
          >
            {s.muted ? <VolumeX /> : <Volume2 />}
          </button>
          <button title="Themes" aria-label="Themes" onClick={() => open('Themes')}>
            <Layers />
          </button>
          <button title="Settings" aria-label="Settings" onClick={() => open('Settings')}>
            <Settings2 />
          </button>
        </nav>
      </header>
      <div className="next">
        <Instruction nav={nav} unit={s.distanceUnit} details={details} />
        {preview && route.demo && s.recents.length > 0 && (
          <button
            className="recent-shortcut glass"
            onClick={() => {
              setRecent(s.recents[0])
              open('Plan a drive')
            }}
          >
            <Clock3 size={16} />
            <span>Recent · {s.recents[0].name}</span>
          </button>
        )}
        {!route.demo && (
          <div className="approx">
            {!full && <span>Approximate road layout</span>}
            <button onClick={() => open('Map credits')}>Valhalla · FOSSGIS</button>
            <a href="https://www.openstreetmap.org/fixthemap" target="_blank" rel="noreferrer">
              Fix the map
            </a>
          </div>
        )}
      </div>
      {status && (
        <div className="alert glass" role="status">
          {status}
        </div>
      )}
      <div className="modes glass">
        <button
          aria-label={full ? '3D driving view' : '2D map'}
          title={full ? '3D driving view' : '2D map'}
          disabled={noGL}
          onClick={() => fullMap(!full)}
        >
          {full ? '3D' : '2D'}
        </button>
        {!full && (
          <>
            <button aria-label="Camera" title="Camera" onClick={() => open('Camera')}>
              <Camera />
            </button>
            <button aria-label="Vehicle" title="Vehicle" onClick={() => open('Vehicle')}>
              <CarFront />
            </button>
          </>
        )}
      </div>
      <Speed speed={nav.speed} unit={s.speedUnit} />
      {!full && <Junction route={world} step={nav.next} details={details} />}
      <Trip
        nav={nav}
        unit={s.distanceUnit}
        start={start}
        stop={() => {
          nav.stop()
          guidance.stop()
        }}
        details={details}
      />
      {screen && (
        <Panel
          title={screen}
          close={close}
          back={screens.length > 1 ? () => push(screens.slice(0, -1)) : undefined}
        >
          {screen === 'Plan a drive' ? (
            <Planner
              settings={s}
              route={route}
              initial={recent}
              onRoute={select}
              clear={() => update({ recents: [] })}
            />
          ) : screen === 'Route details' ? (
            <>
              <Steps nav={nav} unit={s.distanceUnit} />
              {preview && (
                <button className="primary wide" onClick={() => start('simulation')}>
                  Simulate route
                </button>
              )}
              <button className="row link" onClick={() => open('Plan a drive')}>
                Plan another drive
              </button>
            </>
          ) : (
            <Preferences screen={screen} open={open} settings={s} update={update} nav={nav} />
          )}
        </Panel>
      )}
    </main>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js').catch(() => console.warn('Offline storage unavailable.'))
}
