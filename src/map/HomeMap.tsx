import { useEffect, useRef, useState } from 'react'
import { Map as MapLibre, Marker, MercatorCoordinate, type MapMouseEvent } from 'maplibre-gl'
import { Info, MapPinned } from 'lucide-react'
import type { Place, Point } from '../types'
import { offlineStyle, followOfflineMap } from './offline'
import { baseMap, coords } from './base'
import { addPlaces, malaysiaCamera, showCoverage } from './places'
import { addShopLayer } from './localShops'
import { inMalaysia } from '../navigation/malaysia'

type Position = Point & { accuracy?: number }
interface Props {
  position?: Position | null
  recenter?: number
  zoomDelta?: number
  night: boolean
  online: boolean
  onChoose: (place: Place) => void
  onMapCenter?: (point: Point) => void
  credits: () => void
}

const city: Point = { lat: 3.1548, lon: 101.7117 }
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
  let label = hits.find(
    (feature) =>
      (feature.sourceLayer === 'poi' || feature.layer.id === 'atlas-businesses') &&
      feature.geometry.type === 'Point',
  )
  if (!label && map.getZoom() >= 16) {
    // Give small icons a little touch slop. An exact label hit always wins.
    const { x, y } = event.point
    const layers = ['atlas-places', 'atlas-businesses'].filter((id) => map.getLayer(id))
    const nearby = layers.length
      ? map.queryRenderedFeatures(
          [
            [x - 6, y - 6],
            [x + 6, y + 6],
          ],
          { layers },
        )
      : []
    let best = 20
    for (const item of nearby) {
      if (item.geometry.type !== 'Point') continue
      const [lng, lat] = item.geometry.coordinates
      const gap = event.point.dist(map.project([lng, lat]))
      if (gap < best) {
        label = item
        best = gap
      }
    }
  }
  if (label?.geometry.type === 'Point') {
    const [x, y] = label.geometry.coordinates
    const name = label.properties.name_en || label.properties.name || label.properties['name:ms']
    if (name)
      return {
        lat: y,
        lon: x,
        name: String(name),
        detail: label.properties.detail || y.toFixed(5) + ', ' + x.toFixed(5),
        source: label.source === 'my-businesses' ? 'Overture' : undefined,
      }
  }
  const street = hits.find((feature) => feature.sourceLayer === 'transportation_name' || feature.layer.id === 'streets')
  return { lat, lon, name: street?.properties.name || 'Dropped pin', detail: here, source: 'Pin' }
}

export default function HomeMap(props: Props) {
  const { position, night, online, credits, recenter = 0, zoomDelta = 0 } = props
  const latest = useRef(props)
  latest.current = props
  const element = useRef<HTMLDivElement>(null)
  const [map, setMap] = useState<MapLibre>()
  const [failed, setFailed] = useState(false)
  const [coverage, covered] = useState(false)
  const [outside, setOutside] = useState(false)
  const [attempt, retry] = useState(0)
  const [unavailable, setUnavailable] = useState(false)
  const local = !online || unavailable
  useEffect(() => setUnavailable(false), [online, attempt])
  const lastZoom = useRef(zoomDelta)
  const current = useRef<MapLibre | null>(null)
  const remembered = useRef<{ center: Point; zoom: number } | undefined>(undefined)
  const lastFocus = useRef<number | undefined>(undefined)
  const lastCenter = useRef<Point | undefined>(undefined)

  useEffect(() => {
    setFailed(false)
    setOutside(false)
    covered(false)
    const host = element.current!
    const gps = latest.current.position
    const fix = gps && inMalaysia(gps) ? gps : undefined
    const start = remembered.current?.center ?? fix ?? city
    let view: MapLibre
    let disposed = false
    function fallback() {
      if (disposed) return
      if (local) setFailed(true)
      else setUnavailable(true)
    }
    try {
      view = new MapLibre({
        container: host,
        ...(!local ? baseMap(night, true) : { style: offlineStyle(night) }),
        canvasContextAttributes: { antialias: devicePixelRatio < 2 },
        center: coords(start),
        zoom: remembered.current?.zoom ?? (fix ? 15.6 : 14.45),
        minZoom: 4,
        maxZoom: 20,
        transformConstrain: malaysiaCamera(),
        pitch: 28,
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
    function reportCenter() {
      const { lat, lng: lon } = view.getCenter()
      if (!inMalaysia({ lat, lon })) return
      const last = lastCenter.current
      if (last && Math.abs(last.lat - lat) < 0.0005 && Math.abs(last.lon - lon) < 0.0005) return
      lastCenter.current = { lat, lon }
      latest.current.onMapCenter?.({ lat, lon })
    }
    let warning: number | undefined
    view.once('load', () => {
      if (disposed) return
      clearTimeout(timeout)
      if (!local) {
        addPlaces(view, night)
        addShopLayer(view, night)
        showCoverage(view, night)
      } else followOfflineMap(view, roads => covered(roads.length > 0))
      reportCenter()
      view.on('moveend', reportCenter)
      view.on('click', (event) => {
        if (disposed) return
        const place = choosePlace(event, view)
        clearTimeout(warning)
        if (!inMalaysia(place)) {
          setOutside(true)
          warning = window.setTimeout(() => setOutside(false), 3400)
          return
        }
        setOutside(false)
        latest.current.onChoose(place)
      })
      setMap(view)
      setFailed(false)
    })
    return () => {
      disposed = true
      clearTimeout(timeout)
      clearTimeout(warning)
      observer.disconnect()
      const center = view.getCenter()
      remembered.current = { center: { lat: center.lat, lon: center.lng }, zoom: view.getZoom() }
      current.current = null
      setMap(undefined)
      view.remove()
    }
  }, [local, night, attempt])

  useEffect(() => {
    if (!map || map !== current.current) return
    const change = zoomDelta - lastZoom.current
    lastZoom.current = zoomDelta
    if (!change) return
    map.zoomTo(map.getZoom() + change, { duration: 180 })
  }, [map, zoomDelta])

  useEffect(() => {
    if (!map || map !== current.current || !position || !inMalaysia(position)) return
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
  }, [map, position, recenter])

  return (
    <div className="home-map">
      <div className="cartography" ref={element} />
      {outside && (
        <div className="outside-malaysia glass" role="status">
          <MapPinned size={18} /> Choose a location in Malaysia.
        </div>
      )}
      {(failed || (local && !coverage)) && (
        <div className="home-unavailable" role="status">
          <MapPinned />
          {online ? (
            <>
              Map unavailable. Search for a place.
              <button className="link" onClick={() => retry((x) => x + 1)}>
                Retry map
              </button>
            </>
          ) : (
            'Offline · No downloaded roads here'
          )}
        </div>
      )}
      {local && coverage && <span className="map-failed">Offline map</span>}
      <button className="credits" aria-label="Map credits" onClick={credits}>
        <Info size={12} /> © OpenStreetMap · Overture
      </button>
    </div>
  )
}
