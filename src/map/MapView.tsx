import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Map as MapLibre, Marker, LngLatBounds, MercatorCoordinate } from 'maplibre-gl'
import { baseMap, coords } from './base'
import { Expand, Info, LocateFixed, Route as RouteIcon } from 'lucide-react'
import type { Point, Route } from '../types'
import { distance, sampleRoute } from '../navigation'
import type { Motion } from '../navigation/motion'
import { useProgress } from '../navigation/useProgress'
import { enrich } from './context'
import { malaysiaCamera, showCoverage } from './places'

interface Props {
  night?: boolean
  hidden?: boolean
  overview?: boolean
  joiningStart?: boolean
  route: Route
  routes?: Route[]
  onSelectRoute?: (route: Route) => void
  position: Point
  motion: Motion
  heading: number
  full: boolean
  north: boolean
  online: boolean
  expand: () => void
  credits: () => void
  onContext: (route: Route) => void
}

function overviewPadding(width: number, height: number) {
  const side = Math.min(width * 0.17, 100)
  return {
    left: side,
    right: side,
    top: Math.min(108, height * 0.21),
    bottom: Math.min(width >= 850 ? 290 : 340, height * 0.54),
  }
}

function fitTrip(map: MapLibre, bounds: LngLatBounds, duration = 0) {
  const host = map.getContainer()
  const options = {
    padding: overviewPadding(host.clientWidth, host.clientHeight),
    maxZoom: 19,
    bearing: 0,
    duration,
  }
  map.setTransformConstrain(malaysiaCamera(map.cameraForBounds(bounds, options)))
  map.fitBounds(bounds, options)
}

// Show the actual trip even while the base style loads, or if WebGL is unavailable.
function RouteOutline({
  route,
  routes,
  bounds,
}: {
  route: Route
  routes?: Route[]
  bounds: LngLatBounds
}) {
  const [size, resize] = useState([innerWidth, innerHeight])
  const element = useRef<SVGSVGElement>(null)
  useLayoutEffect(() => {
    const observer = new ResizeObserver(([{ contentRect }]) => {
      resize([contentRect.width, contentRect.height])
    })
    observer.observe(element.current!)
    return () => observer.disconnect()
  }, [])
  const [width, height] = size
  const { path, alts } = useMemo(() => {
    const { left, right, top, bottom } = overviewPadding(width, height)
    const nw = MercatorCoordinate.fromLngLat(bounds.getNorthWest())
    const se = MercatorCoordinate.fromLngLat(bounds.getSouthEast())
    const scale = Math.min(
      (width - left - right) / Math.max(se.x - nw.x, 1e-10),
      (height - top - bottom) / Math.max(se.y - nw.y, 1e-10),
      512 * 2 ** 19,
    )
    const x = (width + left - right - (nw.x + se.x) * scale) / 2
    const y = (height + top - bottom - (nw.y + se.y) * scale) / 2
    const project = (r: Route) =>
      r.points.map((point) => {
        const p = MercatorCoordinate.fromLngLat(coords(point))
        return (x + p.x * scale).toFixed(1) + ',' + (y + p.y * scale).toFixed(1)
      })
    return {
      path: project(route),
      alts: (routes ?? []).filter((r) => r !== route).map((r) => project(r).join(' ')),
    }
  }, [bounds, route, routes, width, height])
  const points = path.join(' ')
  return (
    <svg
      ref={element}
      className="sketch outline"
      role="img"
      aria-label={route.origin.name + ' to ' + route.destination.name}
    >
      <g fill="none" strokeLinejoin="round">
        {alts.map((pts, i) => (
          <polyline key={i} points={pts} stroke="#6c829e" strokeWidth="6" strokeOpacity="0.65" />
        ))}
        <polyline points={points} stroke="#0756ce" strokeWidth="9" />
        <polyline points={points} stroke="#25c6ff" strokeWidth="5" />
      </g>
      {[path[0], path.at(-1)].map((point, i) => (
        <g transform={'translate(' + point + ')'} key={i}>
          <circle r="16" fill={i ? '#d61f53' : '#105bde'} stroke="white" strokeWidth="3" />
          <text fill="white" textAnchor="middle" y="5" fontWeight="800">
            {i ? 'B' : 'A'}
          </text>
        </g>
      ))}
    </svg>
  )
}

function Sketch({ position, route, heading, north, full, motion, joiningStart }: Props) {
  const latScale = 111195
  const scale = Math.cos((position.lat * Math.PI) / 180)
  const point = (p: Point) =>
    [(p.lon - position.lon) * scale * latScale, (position.lat - p.lat) * latScale].join(',')
  const index = Math.floor(motion.progress / 500)
  const local = useMemo(() => {
    const start = route.distances.findIndex(d => d >= index * 500 - 1200)
    const end = route.distances.findIndex(d => d > index * 500 + 1700)
    return route.points.slice(Math.max(0, start-1), end < 0 ? undefined : end+1)
  }, [route, index])
  const points = local.map(point).join(' ')
  const radius = joiningStart ? Math.max(60, distance(position, route.points[0]) * 1.6) : 400
  const view = [-radius, -radius * 1.2, radius * 2, radius * 2].join(' ')
  return (
    <svg className="sketch" viewBox={full ? view : '-340 -135 680 215'}
      preserveAspectRatio={full ? 'xMidYMid meet' : 'xMidYMid slice'} strokeLinejoin="round" strokeLinecap="round">
      <g transform={'rotate(' + (north ? 0 : -heading) + ')'} fill="none">
        <polyline points={points} stroke="#081937" strokeWidth={19 * radius / 400} />
        <polyline points={points} stroke="#19caff" strokeWidth={11 * radius / 400} />
        {route.signals?.filter(at => Math.abs(at-motion.progress) < 550).map(at => (
          <circle key={at} transform={'translate('+point(sampleRoute(route,at))+') scale('+radius/400+')'} r="9" fill="#172337" stroke="#fff" strokeWidth="3"/>
        ))}
        {joiningStart && <g transform={'translate('+point(route.points[0])+') rotate('+(north ? 0 : heading)+') scale('+radius/400+')'}>
          <circle r="32" fill="#105bde" stroke="white" strokeWidth="5" />
          <text textAnchor="middle" y="11" fill="white" fontSize="32" fontWeight="800">A</text>
        </g>}
      </g>
      <path d="M0 -28L21 21L0 13L-21 21Z" fill="#067aff" stroke="white" strokeWidth={5}
        transform={'rotate(' + (north ? heading : 0) + ') scale('+radius/400+')'}/>
    </svg>
  )
}

function routeGeoJson(route: Route) {
  return {
    type: 'Feature' as const,
    properties: {},
    geometry: { type: 'LineString' as const, coordinates: route.points.map(coords) },
  }
}

function altsGeoJson(route: Route, routes?: Route[], overview?: boolean) {
  const list = overview ? (routes ?? []) : []
  return {
    type: 'FeatureCollection' as const,
    features: list
      .map((r, index) => ({ r, index }))
      .filter(({ r }) => r !== route)
      .map(({ r, index }) => ({
        type: 'Feature' as const,
        properties: { index },
        geometry: { type: 'LineString' as const, coordinates: r.points.map(coords) },
      })),
  }
}

export default function MapView(props: Props) {
  const { route, routes, motion, heading, overview = false, joiningStart, north, online, night = false } = props
  const progress = useProgress(motion)
  const position = motion.fixTimestamp && !overview ? sampleRoute(route, progress) : props.position
  const full = props.full || overview
  const hidden = !!props.hidden && !overview
  const bounds = useMemo(() => {
    const box = new LngLatBounds()
    const list = overview && routes?.length ? routes : [route]
    for (const item of list) {
      for (const p of item.points) box.extend(coords(p))
    }
    return box
  }, [route, routes, overview])
  const latest = useRef(props)
  latest.current = { ...props, position }
  const latestBounds = useRef(bounds)
  latestBounds.current = bounds
  const div = useRef<HTMLDivElement>(null)
  const [map, setMap] = useState<MapLibre>()
  const current = useRef<MapLibre | null>(null)
  const [failed, fail] = useState(false)
  const [follow, setFollow] = useState(true)
  const arrow = useRef<Marker | null>(null)
  const zoom = 15.35
  useEffect(() => {
    fail(false)
    if (!online) return
    let view: MapLibre
    let disposed = false
    try {
      view = new MapLibre({
        container: div.current!,
        center: coords(latest.current.position),
        zoom,
        ...baseMap(night, false),
        transformConstrain: malaysiaCamera(),
        minZoom: 3,
        maxZoom: 20,
        attributionControl: false,
        interactive: true,
        dragRotate: false,
        pitchWithRotate: false,
        fadeDuration: 0,
        renderWorldCopies: false,
      })
    } catch {
      fail(true)
      return
    }
    current.current = view
    view.touchZoomRotate.disableRotation()
    if (latest.current.overview) fitTrip(view, latestBounds.current)
    const timer = setTimeout(() => {
      if (!disposed && !view.getSource('atlas')) fail(true)
    }, 15000)
    view.on('dragstart', () => setFollow(false))
    view.on('error', (error) => {
      if (disposed || 'tile' in error) return
      if (('sourceId' in error && error.sourceId === 'openmaptiles') || !view.getSource('atlas')) fail(true)
    })
    view.on('webglcontextlost', () => fail(true))
    view.on('webglcontextrestored', () => fail(false))
    const observer = new ResizeObserver(() => {
      view.resize()
      if (latest.current.overview) fitTrip(view, latestBounds.current)
    })
    observer.observe(div.current!)
    view.once('load', () => {
      if (disposed) return
      clearTimeout(timer)
      fail(false)
      showCoverage(view, night)
      view.addSource('atlas-alts', {
        type: 'geojson',
        data: altsGeoJson(latest.current.route, latest.current.routes, latest.current.overview),
      })
      view.addLayer({
        id: 'alts-halo',
        type: 'line',
        source: 'atlas-alts',
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': night ? '#081326' : '#ffffff', 'line-width': 11, 'line-opacity': 0.75 },
      })
      view.addLayer({
        id: 'alts-line',
        type: 'line',
        source: 'atlas-alts',
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': night ? '#5f7696' : '#7b93b3', 'line-width': 6, 'line-opacity': 0.88 },
      })
      view.addLayer({
        id: 'alts-hit',
        type: 'line',
        source: 'atlas-alts',
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': '#000000', 'line-width': 24, 'line-opacity': 0 },
      })
      const selectAlt = (e: { features?: { properties?: { index?: number } }[] }) => {
        const idx = Number(e.features?.[0]?.properties?.index)
        const picked = latest.current.routes?.[idx]
        if (picked) latest.current.onSelectRoute?.(picked)
      }
      view.on('click', 'alts-hit', selectAlt)
      view.on('mouseenter', 'alts-hit', () => {
        view.getCanvas().style.cursor = 'pointer'
      })
      view.on('mouseleave', 'alts-hit', () => {
        view.getCanvas().style.cursor = ''
      })
      view.addSource('atlas', {
        type: 'geojson',
        data: routeGeoJson(latest.current.route),
      })
      view.addLayer({
        id: 'atlas-halo',
        type: 'line',
        source: 'atlas',
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': night ? '#061635' : '#ffffff', 'line-width': 12, 'line-opacity': 0.84 },
      })
      view.addLayer({
        id: 'line-border',
        type: 'line',
        source: 'atlas',
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': night ? '#0485fc' : '#0756ce', 'line-width': 9 },
      })
      view.addLayer({
        id: 'line',
        type: 'line',
        source: 'atlas',
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': night ? '#48ddff' : '#25c6ff', 'line-width': 5 },
      })
      setMap(view)
      setFollow(true)
    })
    let last: Point | undefined
    let lastRoute: Route | undefined
    const refreshContext = () => {
      if (disposed || latest.current.overview || view.getZoom() < 14 || !view.isStyleLoaded()) return
      const currentRoute = latest.current.route
      if (currentRoute !== lastRoute) {
        lastRoute = currentRoute
        last = undefined
      }
      const here = latest.current.position
      const center = view.getCenter()
      if ((last && distance(last, here) < 140) || distance(here, { lon: center.lng, lat: center.lat }) > 200)
        return
      const next = enrich(currentRoute, view, here)
      if (next !== currentRoute) {
        last = here
        latest.current.onContext(next)
      }
    }
    view.on('idle', refreshContext)
    view.on('moveend', refreshContext)
    return () => {
      disposed = true
      clearTimeout(timer)
      observer.disconnect()
      setMap(undefined)
      current.current = null
      arrow.current = null
      view.remove()
    }
  }, [online, night])
  useEffect(() => {
    if (!map || map !== current.current) return
    const activeSrc = map.getSource('atlas') as { setData?: (data: unknown) => void } | undefined
    const altSrc = map.getSource('atlas-alts') as { setData?: (data: unknown) => void } | undefined
    activeSrc?.setData?.(routeGeoJson(route))
    altSrc?.setData?.(altsGeoJson(route, routes, overview))
  }, [map, route, routes, overview])
  useLayoutEffect(() => {
    if (!map || map !== current.current) return
    map.stop()
    map.resize()
    setFollow(true)
    if (overview) {
      fitTrip(map, bounds)
      const pins = [route.points[0], route.points.at(-1)!].map((point, i) => {
        const pin = document.createElement('div')
        pin.className = 'map-endpoint ' + (i ? 'map-end' : 'map-start')
        pin.textContent = i ? 'B' : 'A'
        pin.title = i ? route.destination.name : route.origin.name
        pin.setAttribute('aria-label', pin.textContent + ' · ' + pin.title)
        return new Marker({ element: pin }).setLngLat(coords(point)).addTo(map)
      })
      return () => pins.forEach((pin) => pin.remove())
    }
    const marker = document.createElement('div')
    marker.className = 'map-car'
    marker.innerHTML =
      '<svg width="34" height="34" viewBox="0 0 34 34"><path d="M17 3 29 30 17 25 5 30Z" fill="#239fff" stroke="white" stroke-width="2.5" stroke-linejoin="round"/></svg>'
    const car = new Marker({ element: marker, rotationAlignment: 'viewport' })
      .setLngLat(coords(latest.current.position))
      .addTo(map)
    arrow.current = car
    const rotate = () => {
      car.setRotation(latest.current.heading - map.getBearing())
    }
    map.on('rotate', rotate)
    rotate()
    const pin = document.createElement('div')
    pin.className = 'map-destination'
    const destination = new Marker({ element: pin, rotation: -45, offset: [0, -15] })
      .setLngLat(coords(route.points.at(-1)!))
      .addTo(map)
    let join: Marker | undefined
    if (joiningStart) {
      const start = document.createElement('div')
      start.className = 'map-endpoint map-start'
      start.textContent = 'A'
      start.title = 'Route start'
      join = new Marker({ element: start }).setLngLat(coords(route.points[0])).addTo(map)
    }
    map.setZoom(joiningStart ? (distance(latest.current.position, route.points[0]) < 50 ? 17.5 : 16.25) : full ? 16 : zoom)
    return () => {
      map.off('rotate', rotate)
      car.remove()
      join?.remove()
      destination.remove()
      arrow.current = null
    }
  }, [map, route, full, overview, bounds, zoom, joiningStart])
  useEffect(() => {
    if (!map || map !== current.current || !arrow.current) return
    if (hidden && distance(position, { lat: map.getCenter().lat, lon: map.getCenter().lng }) < 65) return
    arrow.current.setLngLat(coords(position)).setRotation(heading - map.getBearing())
    if (follow)
      map.jumpTo({
        center: coords(position),
        bearing: north ? 0 : heading,
        padding: { top: full ? 36 : north ? 0 : 22, bottom: 0, left: 0, right: 0 },
      })
  }, [map, follow, position.lat, position.lon, heading, north, full, hidden, overview])
  // Only instantiate signals in the local window, even on long trips.
  const bucket = Math.floor(progress / 200)
  useEffect(() => {
    if (!map || map !== current.current || overview || hidden) return
    const signals = route.signals?.filter(at => at >= bucket*200-400 && at <= bucket*200+600)
    const markers = signals?.map(at => {
      const element = document.createElement('div')
      element.className = 'signal-pin'
      element.title = 'Mapped traffic lights'
      return new Marker({ element }).setLngLat(coords(sampleRoute(route, at))).addTo(map)
    })
    return () => markers?.forEach(marker => marker.remove())
  }, [map, route, overview, hidden, bucket])
  function fit() {
    if (!map) return
    if (overview) return fitTrip(map, bounds, 300)
    setFollow(false)
    const options = {
      padding: {
        left: 55,
        right: 55,
        top: Math.min(235, innerHeight * 0.31),
        bottom: Math.min(140, innerHeight * 0.25),
      },
      maxZoom: 17,
      duration: 350,
    }
    map.setTransformConstrain(malaysiaCamera(map.cameraForBounds(bounds, options)))
    map.fitBounds(bounds, options)
  }
  const fallback = failed || !online
  return (
    <div
      className={
        'map-shell ' +
        (full ? 'map-full' : 'mini glass') +
        (hidden ? ' map-silent' : '') +
        (overview ? ' map-overview' : '')
      }
      aria-hidden={hidden}
    >
      <div className="cartography" ref={div} />
      {overview && (fallback || !map) && <RouteOutline route={route} routes={routes} bounds={bounds} />}
      {!overview && (fallback || !map) && <Sketch {...props} position={position} />}
      {fallback && <span className="map-failed">Route only</span>}
      {!full && (
        <button className="enlarge" aria-label="Expand map" onClick={props.expand}>
          <Expand size={16} />
        </button>
      )}
      {!full && (
        <div className="north" style={{ transform: 'rotate(' + (north ? 0 : -heading) + 'deg)' }}>
          N
        </div>
      )}
      {full && map && !fallback && (
        <div className="map-tools glass">
          <button aria-label="Fit whole route" title="Fit whole route" onClick={fit}>
            <RouteIcon />
          </button>
          {!overview && (
            <button
              aria-label="Follow location"
              onClick={() => {
                map.stop()
                map.jumpTo({ center: coords(position), zoom: 16, bearing: north ? 0 : heading })
                setFollow(true)
              }}
            >
              <LocateFixed />
            </button>
          )}
        </div>
      )}
      <button className="credits" aria-label="Map credits" onClick={props.credits}>
        <Info size={12} /> © OpenStreetMap
      </button>
    </div>
  )
}
