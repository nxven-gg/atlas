import { useEffect, useRef, useState } from 'react'
import { Map as MapLibre, Marker, LngLatBounds, setWorkerUrl, type StyleSpecification } from 'maplibre-gl'
import worker from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
import 'maplibre-gl/dist/maplibre-gl.css'
import { Expand, Info, LocateFixed, Route as RouteIcon } from 'lucide-react'
import type { Point, Route } from '../types'
import { distance } from '../navigation'
import { enrich, styleURL } from './context'

setWorkerUrl(worker)
const coords = (p: Point): [number, number] => [p.lon, p.lat]
const localStyle: StyleSpecification = {
  version: 8,
  sources: { city: { type: 'geojson', data: new URL('kl.json', document.baseURI).href } },
  layers: [
    { id: 'land', type: 'background', paint: { 'background-color': '#172232' } },
    {
      id: 'green',
      type: 'fill',
      source: 'city',
      filter: ['==', 'kind', 'green'],
      paint: { 'fill-color': '#183e3a' },
    },
    {
      id: 'water',
      type: 'fill',
      source: 'city',
      filter: ['==', 'kind', 'water'],
      paint: { 'fill-color': '#134571' },
    },
    {
      id: 'minor',
      type: 'line',
      source: 'city',
      filter: ['==', 'kind', 'minor'],
      paint: { 'line-color': '#344255', 'line-width': 1.8 },
    },
    {
      id: 'main',
      type: 'line',
      source: 'city',
      filter: ['==', 'kind', 'main'],
      paint: { 'line-color': '#4a5a6b', 'line-width': 4 },
    },
  ],
}
interface Props {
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

function Sketch({ position, route, heading }: Props) {
  const latScale = 111195
  const scale = Math.cos((position.lat * Math.PI) / 180)
  const point = (p: Point) =>
    [(p.lon - position.lon) * scale * latScale, (position.lat - p.lat) * latScale].join(',')
  return (
    <svg className="sketch" viewBox="-340 -425 680 680">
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
      <path
        d="M0 -30L23 23L0 14L-23 23Z"
        fill="#067aff"
        stroke="white"
        strokeWidth={6}
        transform={'rotate(' + heading + ')'}
      />
    </svg>
  )
}

export default function MapView(props: Props) {
  const { route, position, heading, full, north, online } = props
  const latest = useRef(props)
  latest.current = props
  const div = useRef<HTMLDivElement>(null)
  const [map, setMap] = useState<MapLibre>()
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
        style: route.demo ? localStyle : styleURL,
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
    const timer = setTimeout(() => {
      if (!disposed && !view.isStyleLoaded()) fail(true)
    }, 15000)
    const marker = document.createElement('div')
    marker.className = 'map-car'
    marker.innerHTML =
      '<svg width="34" height="34" viewBox="0 0 34 34"><path d="M17 3 29 30 17 25 5 30Z" fill="#239fff" stroke="white" stroke-width="2.5" stroke-linejoin="round"/></svg>'
    arrow.current = new Marker({ element: marker, rotationAlignment: 'map' })
      .setLngLat(coords(latest.current.position))
      .addTo(view)
    view.on('dragstart', () => setFollow(false))
    view.on('error', (e) => {
      if (!disposed && !view.getSource('atlas') && !('tile' in e)) fail(true)
    })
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
        id: 'line-border',
        type: 'line',
        source: 'atlas',
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': '#092144', 'line-width': 9 },
      })
      view.addLayer({
        id: 'line',
        type: 'line',
        source: 'atlas',
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': '#2da7ff', 'line-width': 5 },
      })
      const pin = document.createElement('div')
      pin.className = 'map-destination'
      new Marker({ element: pin }).setLngLat(coords(route.points.at(-1)!)).addTo(view)
      setMap(view)
      setFollow(true)
    })
    let last: Point | undefined
    view.on('idle', () => {
      if (disposed || route.demo || view.getZoom() < 14 || !view.isStyleLoaded()) return
      const here = latest.current.position
      const center = view.getCenter()
      if ((last && distance(last, here) < 140) || distance(here, { lon: center.lng, lat: center.lat }) > 200)
        return
      last = here
      latest.current.onContext(enrich(route, view, here))
    })
    return () => {
      disposed = true
      clearTimeout(timer)
      observer.disconnect()
      setMap(undefined)
      arrow.current = null
      view.remove()
    }
  }, [route, available])
  useEffect(() => {
    if (!map || !arrow.current) return
    map.resize()
    setFollow(true)
    map.setZoom(full ? 16 : zoom)
  }, [map, full, zoom])
  useEffect(() => {
    if (!map || !arrow.current) return
    arrow.current.setLngLat(coords(position)).setRotation(heading)
    if (follow)
      map.jumpTo({
        center: coords(position),
        bearing: north ? 0 : heading,
        padding: { top: full ? 36 : 28, bottom: 0, left: 0, right: 0 },
      })
  }, [map, follow, position.lat, position.lon, heading, north, full])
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
    <div className={'map-shell ' + (full ? 'map-full' : 'mini glass')}>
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
