import { createRoot } from 'react-dom/client'
import { lazy, Suspense, useEffect, useMemo, useState } from 'react'
import { Camera, CarFront, ChevronLeft, Layers, Search, Settings2, Video, Volume2, VolumeX } from 'lucide-react'
import { Services } from './ui/Services'
import { Regions } from './ui/Regions'
import { readInvite } from './share/invite'
import { useDrive } from './share/useDrive'
import { History, rememberTrip } from './ui/History'
import { journeyOverview, legs } from './navigation/itinerary'
import { DrivingScene } from './world'
import { guidance } from './voice'
import { useSettings } from './storage'
import { isNight, malaysiaTime, useClock } from './time'
import { useNavigation, type Fix } from './navigation'
import type { Route, Point } from './types'
import { Planner, sharedPlan, type Plan } from './ui/Planner'
import { Saved, same } from './ui/Saved'
import { OfflineRoutes, SaveRoute } from './ui/Offline'
import { Home } from './ui/Home'
import { useKeepScreenOn } from './ui/KeepScreenOn'
import { Panel, type Screen } from './ui/Panel'
import { Preferences } from './ui/Preferences'
import { Instruction, Speed, Steps } from './ui/Guidance'
import { Overview, Trip } from './ui/Trip'
import { LiveRoad, RoadSetup } from './live/LiveRoad'
import './style.css'
import './mobile.css'
import './ui/navigation.css'
import './ui/directions.css'
import './ui/drive.css'
import './share/share.css'
import './live/live.css'

const Share = lazy(() => import('./share/Share'))

const MapView = lazy(() => import('./map/MapView'))

function initialShareState(): { screens: Screen[]; plan: Plan; invite?: string } {
  if (location.hash.startsWith('#drive=')) return { screens: ['Share your drive'], plan: {}, invite: readInvite(location.href) ?? '' }
  const params = new URLSearchParams(location.search)
  const plan = sharedPlan(params)
  if (plan) return { screens: ['Plan a drive'], plan }
  return { screens: params.has('directions') ? ['Plan a drive'] : [], plan: {} }
}

function App() {
  const { settings, update, ready, failed } = useSettings()
  const [historyError, historyFailed] = useState(false)
  const [hud, setHud] = useState(false)
  const [cameraOpen, setCameraOpen] = useState(false)
  const [sharedStart, allowJoining] = useState(false)
  const now = useClock()
  const { active: nav, preview } = useNavigation({
    onTrip: settings.keepHistory ? record => { void rememberTrip(record).catch(() => historyFailed(true)) } : undefined,
    sharedStart,
    preferences: settings.preferences,
    highAccuracy: settings.highAccuracy,
    onCue: (event, text) => {
      void guidance.play(event, text)
    },
  })
  const [boot] = useState(initialShareState)
  const [chooseAfterPlan, setChooseAfterPlan] = useState(false)
  const [invite, setInvite] = useState(boot.invite)
  const [screens, push] = useState<Screen[]>(boot.screens)
  const [planning, setPlan] = useState<Plan>(boot.plan)
  useEffect(() => {
    const params = new URLSearchParams(location.search)
    if (
      location.hash.startsWith('#drive=') ||
      params.has('directions') ||
      params.has('share_title') ||
      params.has('share_text') ||
      params.has('share_url') ||
      params.has('q') ||
      params.has('geo')
    )
      history.replaceState(null, '', location.pathname)
  }, [])
  const [routes, setRoutes] = useState<Route[]>([])
  const [picking, setPicking] = useState<Plan>()
  const [mapCenter, setMapCenter] = useState<Point>()
  const [fix, setFix] = useState<Fix>()
  const s = settings.autoLight ? { ...settings, night: isNight(now, nav?.fix ?? fix) } : settings
  const share = useDrive(nav, s.distanceUnit, route => selectRoutes([route], true))
  const home = !nav || !!picking
  const [full, fullMap] = useState(false)
  const [noGL, unavailable] = useState(false)
  const [online, connected] = useState(navigator.onLine)
  const [context, setContext] = useState<{ source: Route; data: Route }>()
  const screen = screens.at(-1)
  const open = (name: Screen) => {
    if (name === 'Share your drive') share.clearError()
    if (name === 'Camera' || name === 'Vehicle') setHud(false)
    if ((name === 'Vehicle' || name === 'Camera') && !noGL) fullMap(false)
    push((list) => [...list, name])
  }
  const close = () => {
    if (share.room && !share.room.joined) share.leave()
    setChooseAfterPlan(false)
    setInvite(undefined)
    push([])
  }
  const details = () => open('Route details')
  const overview =
    !!nav &&
    (nav.mode === 'preview' ||
      nav.gps === 'outside' ||
      nav.waitingForStart ||
      (nav.mode === 'live' && nav.progress === 0 && !nav.fix && !nav.joiningStart && !cameraOpen))
  const dashboard = hud && !overview && !nav?.offRoute && !home
  // A missed turn pauses the overlay. Keep the mounted camera through recalculation.
  const canUseCamera = nav?.mode === 'live' && !home && !overview && !dashboard
  const liveRoad = cameraOpen && canUseCamera && !screen
  useEffect(() => {
    if (!canUseCamera || screen) setCameraOpen(false)
    if (!canUseCamera && screen === 'Live Road') push([])
  }, [canUseCamera, screen])
  const trip = useMemo(() => nav && journeyOverview(nav.route), [nav?.route])
  const world = nav && (nav.route === context?.source ? context.data : nav.route)
  const locatingRoad = !!nav?.offRoute || !!nav?.joiningStart
  // A known route start can be previewed while the GPS marker is still
  // outside the road. A missed turn has no confirmed replacement path yet.
  const showMap = full || !!nav?.offRoute
  const editRoute = () => {
    if (!nav) return
    plan({ From: nav.route.origin, To: trip?.destination, stops: legs(nav.route).slice(0, -1).map(r => r.destination) })
  }
  useKeepScreenOn(nav?.mode === 'live')
  useEffect(() => {
    if (nav?.gps === 'outside' || (locatingRoad && !nav?.rerouting)) guidance.stop()
  }, [nav?.gps, locatingRoad, nav?.rerouting])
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
  function plan(initial: Plan = {}) {
    setPicking(undefined)
    setPlan(initial)
    push(['Plan a drive'])
  }
  function selectRoutes(options: Route[], shared = false) {
    if (!options.length) return
    if (!shared) share.leave()
    allowJoining(shared)
    guidance.stop()
    setRoutes(options)
    const next = options[0]
    preview(next)
    setContext(undefined)
    fullMap(noGL)
    const d = next.following?.at(-1)?.destination ?? next.destination
    if (!d.googlePlaceId) update({ recents: [d, ...s.recents.filter((p) => !same(p, d))].slice(0, 8) })
    setInvite(undefined)
    push(chooseAfterPlan && !shared ? ['Share your drive'] : [])
    setChooseAfterPlan(false)
  }
  function host(item: Route) {
    if (item !== nav?.route) {
      if (routes.includes(item)) pickRoute(item)
      else selectRoutes([item])
      push(['Share your drive'])
    }
    void share.begin(item)
  }
  function pickRoute(next: Route) {
    if (next !== nav?.route) share.leave()
    allowJoining(false)
    guidance.stop()
    preview(next)
    setContext(undefined)
  }
  function start() {
    void guidance.unlock()
    nav?.start()
    close()
  }
  function end() {
    share.leave()
    allowJoining(false)
    if (nav?.fix && nav.fix.accuracy <= 60) setFix(nav.fix)
    setHud(false)
    nav?.stop()
    guidance.stop()
    setRoutes([])
    setContext(undefined)
    fullMap(noGL)
    close()
  }
  function toggleVoice() {
    if (s.muted || !s.volume) {
      void guidance.unlock()
      update({ muted: false, volume: s.volume || 0.85 })
    } else update({ muted: true })
  }
  const status =
    (!home &&
      !overview &&
      !nav.offRoute &&
      !(nav.joiningStart && !nav.fix) &&
      (nav.error ||
        (nav.gps === 'requesting'
          ? 'Waiting for GPS…'
          : noGL
            ? '3D unavailable. Showing route map.'
            : !online
              ? 'Offline · Recalculation unavailable'
              : ''))) ||
    (historyError && 'Trip history could not be saved.') ||
    (failed && 'Local storage unavailable. Changes are temporary.')
  const badge =
    nav?.mode === 'arrived' ? 'Arrived' : 'GPS' + (nav?.fix ? ' ±' + Math.round(nav.fix.accuracy) + ' m' : '')
  if (!ready) return <div className="loading">ATLAS</div>
  return (
    <main
      data-theme={s.theme}
      className={
        'drive ' + (dashboard ? 'dashboard ' : liveRoad ? 'live-road ' : '') +
        (home ? 'home-view ' : overview ? 'route-view ' : showMap ? 'flat ' : 'driving ') +
        (dashboard || liveRoad || s.night ? 'night' : 'day')
      }
    >
      {home ? (
        <Home
          settings={s}
          online={online}
          open={open}
          plan={plan}
          picking={picking}
          onMapCenter={setMapCenter}
          cancelPick={() => plan(picking)}
          fix={fix}
          onFix={setFix}
        />
      ) : (
        <>
          {liveRoad && <LiveRoad nav={nav} unit={s.distanceUnit} online={online} details={details} close={() => setCameraOpen(false)} />}
          {!liveRoad && !dashboard && !overview && !showMap && world && (
            <DrivingScene
              drivers={share.drivers}
              route={world}
              progress={nav.joiningStart ? 0 : nav.progress}
              speed={nav.joiningStart ? 0 : nav.speed}
              fixTimestamp={nav.fixTimestamp}
              nextManeuverAt={nav.next.at}
              nextEvent={nav.next.event}
              live={nav.mode === 'live' && !nav.joiningStart}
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
          {!liveRoad && !dashboard && <Suspense fallback={null}>
            <MapView
              drivers={share.drivers}
              route={overview ? trip! : nav.route}
              routes={routes?.includes(nav.route) && !nav.route.following?.length ? routes : undefined}
              onSelectRoute={pickRoute}
              overview={overview}
              joiningStart={nav.joiningStart}
              hidePosition={nav.joiningStart && !nav.fix}
              position={nav.position}
              motion={nav.motion}
              slowdown={nav.slowdown && nav.slowdown.progress > nav.slowdown.from ? nav.slowdown : undefined}
              heading={nav.heading}
              online={online}
              full={showMap}
              north={s.north}
              night={s.night}
              hidden={!showMap && !s.map}
              expand={() => fullMap(true)}
              credits={() => open('Map credits')}
              onContext={(data) => setContext({ source: nav.route, data })}
            />
          </Suspense>}
          {overview ? (
            <Overview
              key={nav.route.origin.name + nav.route.destination.name}
              nav={nav}
              routes={routes}
              share={() => open('Share your drive')}
              sharing={!!share.room?.joined}
              settings={s}
              details={details}
              edit={editRoute}
              start={start}
              select={selectRoutes}
              pickRoute={pickRoute}
              cancel={() => preview(nav.route)}
            />
          ) : (
            <>
              {!liveRoad && <div className="next">
                <Instruction nav={nav} unit={s.distanceUnit} details={details} online={online} preview3D={nav.joiningStart && !showMap} />
                {share.room?.joined && <button className="drive-peers" onClick={() => open('Share your drive')}
                  aria-label="Shared drive details">
                  <CarFront size={17} />
                  {share.status !== 'Connected' ? share.status : share.drivers.length
                    ? share.drivers[0].name + ' · ' + share.drivers[0].label +
                      (share.drivers.length > 1 ? ' +' + (share.drivers.length-1) : '')
                    : 'Sharing · Waiting for cars'}
                  <span>›</span>
                </button>}
              </div>}
              {dashboard && <button className="exit-hud glass" onClick={() => setHud(false)}>Show map</button>}
              {!nav.offRoute && !dashboard && !liveRoad && <div className="modes glass">
                {canUseCamera && <button className="live-entry" aria-label="Open Live Road" title="Open Live Road"
                  onClick={() => open('Live Road')}><Video size={18} />Live</button>}
                <button aria-label="Driving HUD" onClick={() => setHud(true)}>HUD</button>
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
              </div>}
              <Speed warn={s.speedWarnings && !!nav.fixTimestamp} speed={nav.speed} unit={s.speedUnit} limit={nav.speedLimit} />
              {!liveRoad && (!full || dashboard) && nav.currentRoad && (
                <button className="street" onClick={details}>
                  {/^\d+$/.test(nav.currentRoad) ? 'Route ' : ''}
                  {nav.currentRoad}
                </button>
              )}
              <Trip nav={nav} now={now} unit={s.distanceUnit} stop={end} details={details} />
            </>
          )}
        </>
      )}
      <header className="hud">
        {liveRoad ? (
          <button className="live-close glass" aria-label="Close Live Road" onClick={() => setCameraOpen(false)}>
            <ChevronLeft size={20} /> {full ? 'Map' : '3D view'}
          </button>
        ) : home ? (
          <div className="brand glass">
            <svg viewBox="0 0 40 40" aria-hidden="true">
              <path
                d="M2 34 17.9 4a2.4 2.4 0 0 1 4.2 0L38 34c.8 1.6-.8 3.2-2.5 2.5L20 29 4.5 36.5C2.8 37.2 1.2 35.6 2 34"
                fill="#1963fc"
              />
              <path d="M20 3 38 34c.8 1.6-.8 3.2-2.5 2.5L20 29Z" fill="#02bded" />
              <path d="m20 13-6.6 15L20 24.8 26.6 28Z" fill="white" />
            </svg>
            <span>ATLAS</span>
          </div>
        ) : overview ? (
          <button className="back-home glass" aria-label="Back to map" onClick={end}>
            <ChevronLeft />
          </button>
        ) : (
          <>
            <button className="search glass" aria-label="Plan a drive" onClick={() => plan()}>
              <Search size={21} />
              <span>{nav.route.destination.name}</span>
            </button>
            <span className={'badge ' + nav.mode} title={badge}>
              <i />
              <span>{badge}</span>
            </span>
          </>
        )}
        {liveRoad ? <span className="live-title"><Video size={17} />Live Road</span> :
          <time className="atlas-time glass" aria-label={'Malaysia time ' + malaysiaTime(now)}>{malaysiaTime(now)}</time>}
        <nav className="tools glass" aria-label="Navigation tools">
          <button
            title={s.muted ? 'Enable voice' : 'Mute voice'}
            aria-label={s.muted ? 'Enable voice' : 'Mute voice'}
            onClick={toggleVoice}
          >
            {s.muted ? <VolumeX /> : <Volume2 />}
          </button>
          {!liveRoad && <button title="Themes" aria-label="Themes" onClick={() => open('Themes')}>
            <Layers />
          </button>}
          {!liveRoad && <button title="Settings" aria-label="Settings" onClick={() => open('Settings')}>
            <Settings2 />
          </button>}
        </nav>
      </header>
      {share.error && !screen && <button className="alert glass" onClick={share.clearError}>{share.error} ×</button>}
      {status && !share.error && !liveRoad && (
        <div className="alert glass" role="status">
          {status}
        </div>
      )}
      {screen && (
        <Panel
          title={screen}
          close={close}
          back={screens.length > 1 ? () => push(screens.slice(0, -1)) : undefined}
        >
          {screen === 'Live Road' ? (
            <RoadSetup nav={nav} start={() => { close(); setCameraOpen(true) }} />
          ) : screen === 'Share your drive' ? (
            <Suspense fallback={<p>Opening sharing…</p>}>
              <Share share={share} route={nav?.route} alternatives={routes} unit={s.distanceUnit} live={nav?.mode === 'live'}
                invite={invite} choose={host} close={close} plan={() => { plan(); setChooseAfterPlan(true) }} />
            </Suspense>
          ) : screen === 'Plan a drive' || screen === 'Set home' || screen === 'Set work' ? (
            <Planner
              key={screen + (planning.query ?? '')}
              mapCenter={mapCenter}
              settings={s}
              update={update}
              fix={nav?.fix ?? fix}
              onFix={setFix}
              initial={screen === 'Plan a drive' ? planning : {}}
              saveAs={screen === 'Set home' ? 'home' : screen === 'Set work' ? 'work' : undefined}
              onRoute={selectRoutes}
              close={close}
              onPick={
                home || overview
                  ? (data) => {
                      setPicking(data)
                      close()
                    }
                  : undefined
              }
            />
          ) : screen === 'Highway services' && nav ? (
            <Services route={nav.route} progress={nav.progress} unit={s.distanceUnit} add={stop => plan({
              From: overview ? nav.route.origin : undefined, To: trip?.destination,
              stops: [stop, ...legs(nav.route).slice(0, -1).map(r => r.destination)],
            })} />
          ) : screen === 'Offline maps' ? (
            <Regions here={nav?.fix ?? fix ?? mapCenter} route={nav?.route} />
          ) : screen === 'Trip history' ? (
            <History unit={s.distanceUnit} />
          ) : screen === 'Saved places' ? (
            <>
              <OfflineRoutes unit={s.distanceUnit} open={route => selectRoutes([route])} />
              <Saved settings={s} open={open} update={update} plan={(place) => plan({ To: place })} />
            </>
          ) : screen === 'Route details' && nav ? (
            <>
              {canUseCamera && <button className="row link" onClick={() => open('Live Road')}>
                <Video size={19} /> Open Live Road
              </button>}
              {overview && (
                <div className="route-buttons">
                  {nav.mode === 'preview' && (
                    <button className="primary wide" onClick={start}>
                      {share.room?.joined ? 'Start & share GPS' : 'Start GPS'}
                    </button>
                  )}
                  <button className="row link" onClick={editRoute}>
                    Edit route
                  </button>
                </div>
              )}
              {!overview && nav.mode === 'live' && <button className="row link" onClick={() => plan({
                To: trip?.destination, field: 'Stop', stops: legs(nav.route).slice(0, -1).map(r => r.destination),
              })}>Add a stop</button>}
              <button className="row link" onClick={() => open('Share your drive')}>Share your drive</button>
              <button className="row link" onClick={() => open('Highway services')}>Highway services</button>
              <button className="row link" onClick={() => open('Offline maps')}>Offline maps</button>
              <SaveRoute route={nav.route} />
              <Steps nav={nav} unit={s.distanceUnit} />
              <button className="row link" onClick={() => plan()}>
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
  navigator.serviceWorker
    .register('./sw.js', { updateViaCache: 'none' })
    .catch(() => console.warn('Offline storage unavailable.'))
}
