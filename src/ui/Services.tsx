import { useEffect, useMemo, useState } from 'react'
import { Fuel, Coffee, Coins } from 'lucide-react'
import type { Route, Place } from '../types'
import { matchPosition } from '../navigation/geo'
import { folder } from '../map/regional'
import { formatDistance, type Settings } from '../storage'

type Service = [number, number, 'Petrol' | 'R&R' | 'Toll', string]
const icons = { Petrol: Fuel, 'R&R': Coffee, Toll: Coins }
export function Services({ route, progress, unit, add }: {
  route: Route; progress: number; unit: Settings['distanceUnit']; add: (stop: Place) => void
}) {
  const [source, setSource] = useState<Service[]>()
  const [error, setError] = useState(false)
  const [kind, choose] = useState('All')
  useEffect(() => {
    const controller = new AbortController()
    fetch('./' + folder + 'services.json', { signal: controller.signal })
      .then(r => {
        if (!r.ok) throw new Error('Services unavailable')
        return r.json()
      }).then(setSource).catch(() => { if (!controller.signal.aborted) setError(true) })
    return () => controller.abort()
  }, [])
  const services = useMemo(() => {
    const entries = []
    for (const [lon, lat, type, name] of source ?? []) {
      const match = matchPosition(route, { lat, lon })
      const radius = type === 'Toll' ? 26 : type === 'Petrol' ? 120 : 230
      if (match.offset > radius || match.progress >= route.meters) continue
      entries.push({ lat, lon, name: name || type, type, at: match.progress })
    }
    return entries.sort((a,b) => a.at - b.at).filter((entry, i, list) => {
      const prev = list[i-1]
      return !prev || entry.type !== prev.type || entry.at - prev.at > 130 ||
        (entry.type !== 'Toll' && entry.name !== prev.name)
    })
  }, [source, route])
  const ahead = services.filter(s => s.at > progress && (kind === 'All' || s.type === kind))
  return <>
    <div className="segments">{['All','R&R','Petrol','Toll'].map(label =>
      <button key={label} aria-pressed={label === kind} onClick={() => choose(label)}>{label}</button>)}</div>
    <p className="muted">Near this leg, ordered by distance along the route. Access may require a detour.</p>
    {error ? <p role="status">Service data unavailable. Reopen ATLAS online.</p>
      : !source ? <p>Finding services…</p> : !ahead.length && <p>No mapped services ahead in this category.</p>}
    {ahead.slice(0, 40).map(({ at, lat, lon, name, type }, i) => {
      const Icon = icons[type]
      return <div className="row" key={i}>
        <Icon />
        <span>{name}<small>{type} · {formatDistance(at - progress, unit)} ahead</small></span>
        {type !== 'Toll' && <button className="link" aria-label={'Add ' + name + ' as stop'}
          onClick={() => add({ name, lat, lon, source: 'OSM' })}>+ Stop</button>}
      </div>
    })}
    <p className="muted">© OpenStreetMap contributors</p>
  </>
}
