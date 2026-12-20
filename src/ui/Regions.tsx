import { useEffect, useMemo, useRef, useState } from 'react'
import { Download, Trash2 } from 'lucide-react'
import type { Point, Route } from '../types'
import { distance } from '../navigation/geo'
import { legs } from '../navigation/itinerary'
import { areaOf, centerOf, folder, savedAreas, updateArea, type Directory } from '../map/regional'

export function Regions({ here, route }: { here?: Point | null; route?: Route }) {
  const [areas, setAreas] = useState<Directory>({})
  const [stored, setStored] = useState<string[]>([])
  const [progress, setProgress] = useState('')
  const [query, search] = useState('')
  const [error, report] = useState('')
  const [remove, confirm] = useState('')
  const request = useRef<AbortController | null>(null)
  const along = useMemo(() => new Set(route ? legs(route).flatMap(part => part.points.map(areaOf)) : []), [route])
  const point = here ?? route?.origin ?? { lon: 101.7, lat: 3.15 }
  useEffect(() => {
    Promise.all([fetch('./' + folder + 'regions.json').then(r => r.json()), savedAreas()])
      .then(([data, current]) => { setAreas(data); setStored(current) })
      .catch(() => report('Map directory unavailable. Reopen ATLAS online.'))
    return () => request.current?.abort()
  }, [])
  async function change(id: string, download: boolean) {
    if (request.current) return
    const controller = new AbortController()
    request.current = controller
    report('')
    confirm('')
    const region = areas[id]
    const status = (n: number) => setProgress(download ? 'Downloading ' + n + ' / ' + Object.keys(region.files).length : 'Removing…')
    status(0)
    try {
      await updateArea(id, region, download ? controller.signal : undefined, status)
      setStored(await savedAreas())
    } catch {
      if (!controller.signal.aborted) report('Map update failed. Check your connection and available storage.')
      controller.abort()
    } finally {
      request.current = null
      setProgress('')
    }
  }
  const priority = (id: string) => stored.includes(id) ? 0 : along.has(id) ? 1 : areaOf(point) === id ? 2 : 3
  const list = Object.keys(areas).filter(id => [id, ...areas[id].names].join(' ').toLowerCase().includes(query.trim().toLowerCase()))
    .sort((a,b) => priority(a)-priority(b) || distance(point, centerOf(a))-distance(point, centerOf(b)))
  return <>
    <p className="muted">Download road maps for saved drives. Each area spans about 55 km across. New directions and rerouting need internet.</p>
    <div className="place"><input aria-label="Find map area" placeholder="Search by town or area number" value={query} onChange={e => search(e.target.value)} /></div>
    {error && <p className="warning" role="alert">{error}</p>}
    {progress && <div className="key-actions" role="status">{progress}<button className="link" onClick={() => request.current?.abort()}>Cancel</button></div>}
    {!list.length && query && <p>Try a nearby town.</p>}
    {list.map(id => {
      const region = areas[id]
      const saved = stored.includes(id)
      const bytes = Object.values(region.files).reduce((sum, size) => sum + size, 0)
      const center = centerOf(id)
      const match = region.names.find(name => name.toLowerCase().includes(query.trim().toLowerCase()))
      const names = match ? [match, ...region.names.filter(name => name !== match)] : region.names
      const label = names.slice(0,2).join(' · ') || center.lat + '°N ' + center.lon + '°E'
      return <button key={id} disabled={!!progress} className="row" onClick={() => {
        if (saved && remove !== id) confirm(id)
        else void change(id, !saved)
      }}>
        {saved ? <Trash2 /> : <Download />}
        <span>{label}<small>{remove === id ? 'Tap again to remove' : saved ? 'Downloaded' : along.has(id) ? 'On route' : areaOf(point) === id ? 'Current area' : 'Area ' + id}
          {' · '}{Math.max(0.1, bytes/1e6).toFixed(1)} MB</small></span>
      </button>
    })}
    <p className="muted">© OpenStreetMap contributors · ODbL · Geofabrik, December 2026</p>
  </>
}
