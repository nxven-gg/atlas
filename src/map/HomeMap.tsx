import { useEffect, useRef, useState } from 'react'
import { Map as MapLibre, Marker, MercatorCoordinate, type MapMouseEvent } from 'maplibre-gl'
import { Info, MapPinned } from 'lucide-react'
import type { Place, Point } from '../types'
import { baseMap, coords } from './base'
import { addPlaces } from './places'

type Position = Point & { accuracy?: number }
interface Props {
  position?: Position | null
  recenter?: number
  zoomDelta?: number
  night: boolean
  online: boolean
  onChoose: (place: Place) => void
  credits: () => void
}

const city: Point = { lat: 3.1548, lon: 101.7117 }
const localBounds: [number, number, number, number] = [101.6895, 3.1186, 101.7333, 3.1624]

function withinCity({ lon, lat }: Point) {
  return lon >= localBounds[0] && lon <= localBounds[2] && lat >= localBounds[1] && lat <= localBounds[3]
}

function padding(width: number, height: number) {
  if (width >= 800 || (height <= 500 && width > height)) {
    return { left: Math.min(370, width * 0.44), right: 0, top: 0, bottom: 0 }
  }
  return { left: 0, right: 0, top: 0, bottom: Math.min(height * 0.22, 160) }
}

function choosePlace(event: MapMouseEvent, map: MapLibre): Place {
  const { lat, lng: lon } = event.lngLat
  const here = lat.toFixed(5) + ', ' + lon.toFixed(5)
  const hits = map.queryRenderedFeatures(event.point)
  const label = hits.find((feature) => feature.sourceLayer === 'poi' && feature.geometry.type === 'Point')
  if (label?.geometry.type === 'Point') {
    const [x, y] = label.geometry.coordinates
    const name = label.properties.name_en || label.properties.name
    if (name) return { lat: y, lon: x, name: String(name), detail: y.toFixed(5) + ', ' + x.toFixed(5) }
  }
  const street = hits.find((feature) => feature.sourceLayer === 'transportation_name')
  return { lat, lon, name: street?.properties.name || 'Dropped pin', detail: here }
}

export default function HomeMap(props: Props) {
  const { position, night, online, credits, recenter = 0, zoomDelta = 0 } = props
  const latest = useRef(props)
  latest.current = props
  const element = useRef<HTMLDivElement>(null)
  const [map, setMap] = useState<MapLibre>()
  const [failed, setFailed] = useState(false)
  const [local, setLocal] = useState(!online)
  const lastZoom = useRef(zoomDelta)
  const current = useRef<MapLibre | null>(null)
  const remembered = useRef<{ center: Point; zoom: number } | undefined>(undefined)
  const lastFocus = useRef<number | undefined>(undefined)

  useEffect(() => {
    setFailed(false)
    setLocal(!online)
  }, [online])

  useEffect(() => {
    const host = element.current!
    const fix = latest.current.position
    const initial = remembered.current?.center ?? fix ?? city
    const start = local && !withinCity(initial) ? city : initial
    let view: MapLibre
    let disposed = false
    function fallback() {
      if (disposed) return
      if (local) setFailed(true)
      else setLocal(true)
    }
    try {
      view = new MapLibre({
        container: host,
        ...baseMap(night, local, true),
        canvasContextAttributes: { antialias: devicePixelRatio < 2 },
        center: coords(start),
        zoom: remembered.current?.zoom ?? (fix ? 15.6 : 14.45),
        minZoom: local ? 13.8 : 2,
        maxZoom: local ? 17 : 20,
        maxBounds: local ? localBounds : undefined,
        pitch: local ? 0 : 28,
        maxPitch: 50,
        dragRotate: false,
        pitchWithRotate: false,
        doubleClickZoom: false,
        attributionControl: false,
        renderWorldCopies: false,
        fadeDuration: 160,
      })
    } catch {
      setFailed(true)
      return
    }
    current.current = view
    view.touchZoomRotate.disableRotation()
    const resize = () => {
      view.resize()
      view.jumpTo({ padding: padding(host.clientWidth, host.clientHeight) })
    }
    const observer = new ResizeObserver(resize)
    observer.observe(host)
    const timeout = window.setTimeout(() => {
      if (!view.isStyleLoaded()) fallback()
    }, 12000)
    view.on('error', (error) => {
      if (disposed || 'tile' in error) return
      if (('sourceId' in error && error.sourceId === 'openmaptiles') || !view.isStyleLoaded()) fallback()
    })
    view.on('webglcontextlost', () => setFailed(true))
    view.on('webglcontextrestored', () => setFailed(false))
    view.once('load', () => {
      if (disposed) return
      clearTimeout(timeout)
      if (!local) addPlaces(view, night)
      view.on('click', (event) => {
        if (!disposed) latest.current.onChoose(choosePlace(event, view))
      })
      setMap(view)
      setFailed(false)
    })
    return () => {
      disposed = true
      clearTimeout(timeout)
      observer.disconnect()
      const center = view.getCenter()
      if (!local) remembered.current = { center: { lat: center.lat, lon: center.lng }, zoom: view.getZoom() }
      current.current = null
      setMap(undefined)
      view.remove()
    }
  }, [local, night])

  useEffect(() => {
    if (!map || map !== current.current) return
    const change = zoomDelta - lastZoom.current
    lastZoom.current = zoomDelta
    if (!change) return
    map.zoomTo(map.getZoom() + change, { duration: 180 })
  }, [map, zoomDelta])

  useEffect(() => {
    if (!map || map !== current.current || !position || (local && !withinCity(position))) return
    if (lastFocus.current !== recenter) {
      lastFocus.current = recenter
      map.easeTo({ center: coords(position), zoom: 15.6, duration: 500 })
    }
    const marker = document.createElement('div')
    marker.className = 'home-position'
    marker.setAttribute('aria-label', 'Current location')
    const ring = document.createElement('div')
    ring.className = 'home-accuracy'
    marker.appendChild(ring)
    const location = new Marker({ element: marker, pitchAlignment: 'map' })
      .setLngLat(coords(position))
      .addTo(map)
    const resizeRing = () => {
      if (!position.accuracy || !Number.isFinite(position.accuracy)) {
        ring.hidden = true
        return
      }
      const scale = MercatorCoordinate.fromLngLat(coords(position)).meterInMercatorCoordinateUnits()
      const diameter = 2 * position.accuracy * scale * 512 * 2 ** map.getZoom()
      ring.hidden = diameter > 4000
      ring.style.width = ring.style.height = diameter + 'px'
    }
    resizeRing()
    map.on('zoom', resizeRing)
    return () => {
      map.off('zoom', resizeRing)
      location.remove()
    }
  }, [map, local, position, recenter])

  return (
    <div className="home-map">
      <div className="cartography" ref={element} />
      {failed && (
        <div className="home-unavailable" role="status">
          <MapPinned />
          Map unavailable. Search for a place.
        </div>
      )}
      <button className="credits" aria-label="Map credits" onClick={credits}>
        <Info size={12} /> {local && !failed && 'KL offline · '}© OpenStreetMap
      </button>
    </div>
  )
}
