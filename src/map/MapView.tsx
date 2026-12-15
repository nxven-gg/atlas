import { useEffect, useRef, useState } from 'react'
import { Map as MapLibre, Marker, LngLatBounds } from 'maplibre-gl'
import { baseMap, coords } from './base'
import { Expand, Info, LocateFixed, Route as RouteIcon } from 'lucide-react'
import type { Point, Route } from '../types'
import { distance } from '../navigation'
import { enrich } from './context'

interface Props {
  night?: boolean
  hidden?: boolean
  route: Route
  position: Point
  heading: number
  full: boolean
  north: boolean
  online: boolean
  expand: () => void
  credits: () => void
  onContext: (route: Route) => void
}

function Sketch({ position, route, heading, north }: Props) {
  const latScale = 111195
  const scale = Math.cos((position.lat * Math.PI) / 180)
  const point = (p: Point) =>
    [(p.lon - position.lon) * scale * latScale, (position.lat - p.lat) * latScale].join(',')
  return (
    <svg className="sketch" viewBox="-340 -425 680 680">
      <g transform={'rotate(' + (north ? 0 : -heading) + ')'}>
        {route.roads?.map((road, i) => (
          <polyline
            key={i}
            points={road.points.map(point).join(' ')}
            fill="none"
            stroke="#536880"
            strokeWidth="10"
          />
        ))}
        <polyline points={route.points.map(point).join(' ')} fill="none" stroke="#239aff" strokeWidth="16" />
      </g>
      <path
        d="M0 -30L23 23L0 14L-23 23Z"
        fill="#067aff"
        stroke="white"
        strokeWidth={6}
        transform={'rotate(' + (north ? heading : 0) + ')'}
      />
    </svg>
  )
}

export default function MapView(props: Props) {
  const { route, position, heading, full, north, online, night = false, hidden = false } = props
  const latest = useRef(props)
  latest.current = props
  const div = useRef<HTMLDivElement>(null)
  const [map, setMap] = useState<MapLibre>()
  const current = useRef<MapLibre | null>(null)
  const [failed, fail] = useState(false)
  const [follow, setFollow] = useState(true)
  const arrow = useRef<Marker | null>(null)
  const available = route.demo || online
  const zoom = route.demo ? 13.9 : 14.8
  useEffect(() => {
    fail(false)
    if (!available) return
    let view: MapLibre
    let disposed = false
    try {
      view = new MapLibre({
        container: div.current!,
        center: coords(latest.current.position),
        zoom,
        ...baseMap(night, !!route.demo),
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
    const timer = setTimeout(() => {
      if (!disposed && !view.getSource('atlas')) fail(true)
    }, 15000)
    const marker = document.createElement('div')
    marker.className = 'map-car'
    marker.innerHTML =
      '<svg width="34" height="34" viewBox="0 0 34 34"><path d="M17 3 29 30 17 25 5 30Z" fill="#239fff" stroke="white" stroke-width="2.5" stroke-linejoin="round"/></svg>'
    arrow.current = new Marker({ element: marker, rotationAlignment: 'map' })
      .setLngLat(coords(latest.current.position))
      .addTo(view)
    view.on('dragstart', () => setFollow(false))
    view.on('error', (error) => {
      if (disposed || 'tile' in error) return
      if (('sourceId' in error && error.sourceId === 'openmaptiles') || !view.getSource('atlas')) fail(true)
    })
    view.on('webglcontextlost', () => fail(true))
    view.on('webglcontextrestored', () => fail(false))
    const observer = new ResizeObserver(() => view.resize())
    observer.observe(div.current!)
    view.once('load', () => {
      if (disposed) return
      clearTimeout(timer)
      fail(false)
      view.addSource('atlas', {
        type: 'geojson',
        data: {
          type: 'Feature',
          properties: {},
          geometry: { type: 'LineString', coordinates: route.points.map(coords) },
        },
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
      const pin = document.createElement('div')
      pin.className = 'map-destination'
      new Marker({ element: pin, rotation: -45, offset: [0, -15] })
        .setLngLat(coords(route.points.at(-1)!))
        .addTo(view)
      setMap(view)
      setFollow(true)
    })
    let last: Point | undefined
    const refreshContext = () => {
      if (disposed || route.demo || view.getZoom() < 14 || !view.isStyleLoaded()) return
      const here = latest.current.position
      const center = view.getCenter()
      if ((last && distance(last, here) < 140) || distance(here, { lon: center.lng, lat: center.lat }) > 200)
        return
      const next = enrich(route, view, here)
      if (next !== route) {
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
  }, [route, available, night])
  useEffect(() => {
    if (!map || map !== current.current || !arrow.current) return
    map.resize()
    setFollow(true)
    map.setZoom(full ? 16 : zoom)
  }, [map, full, zoom])
  useEffect(() => {
    if (!map || map !== current.current || !arrow.current) return
    if (hidden && distance(position, { lat: map.getCenter().lat, lon: map.getCenter().lng }) < 65) return
    arrow.current.setLngLat(coords(position)).setRotation(heading)
    if (follow)
      map.jumpTo({
        center: coords(position),
        bearing: north ? 0 : heading,
        padding: { top: full ? 36 : 28, bottom: 0, left: 0, right: 0 },
      })
  }, [map, follow, position.lat, position.lon, heading, north, full, hidden])
  function overview() {
    if (!map) return
    const bounds = new LngLatBounds()
    for (const p of route.points) bounds.extend(coords(p))
    setFollow(false)
    map.fitBounds(bounds, {
      padding: {
        left: 55,
        right: 55,
        top: Math.min(235, innerHeight * 0.31),
        bottom: Math.min(140, innerHeight * 0.25),
      },
      maxZoom: 17,
      duration: 350,
    })
  }
  const fallback = failed || !available
  return (
    <div
      className={'map-shell ' + (full ? 'map-full' : 'mini glass') + (hidden ? ' map-silent' : '')}
      aria-hidden={hidden}
    >
      <div className="cartography" ref={div} />
      {fallback && (
        <>
          <Sketch {...props} />
          <span className="map-failed">Route only</span>
        </>
      )}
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
          <button aria-label="Fit whole route" onClick={overview}>
            <RouteIcon />
          </button>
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
        </div>
      )}
      <button className="credits" aria-label="Map credits" onClick={props.credits}>
        <Info size={12} /> © OpenStreetMap
      </button>
    </div>
  )
}
