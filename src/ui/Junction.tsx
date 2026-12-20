import { useEffect, useMemo, useState, type ReactNode } from 'react'
import type { Route, Point } from '../types'
import { bearing, sampleRoute, routeSection } from '../navigation/geo'
import { roadsNear, type Street } from '../map/regional'

export function Junction({ route, at, remaining, online, children }: {
  route: Route; at: number; remaining: number; online: boolean; children: ReactNode
}) {
  const center = useMemo(() => sampleRoute(route, at), [route, at])
  const [tile, setTile] = useState<{ center: Point; roads: Street[] }>()
  const near = remaining <= 800
  useEffect(() => {
    if (!near) return
    let active = true
    void roadsNear(center, 230, online).then(roads => {
      if (active) setTile({ center, roads })
    })
    return () => { active = false }
  }, [center, near, online])
  const diagram = useMemo(() => {
    if (tile?.center !== center || !tile.roads.length) return
    const heading = bearing(sampleRoute(route, at - 35), center) * Math.PI / 180
    const cos = Math.cos(heading), sin = Math.sin(heading)
    function project(point: Point) {
      const dx = (point.lon - center.lon) * 111195 * Math.cos(center.lat * Math.PI / 180)
      const dy = (point.lat - center.lat) * 111195
      return Math.round(dx*cos - dy*sin) + ',' + Math.round(-dx*sin - dy*cos)
    }
    const roads = tile.roads.map(road => 'M' + road.points.map(project).join('L')).join('')
    const path = routeSection(route, Math.max(0, at-170), Math.min(route.meters, at+200)).map(project).join(' ')
    return { roads, path }
  }, [tile, center, at, route])
  if (!near || !diagram) return children
  const zoom = Math.max(0, Math.min(1, (300 - remaining) / 200))
  const span = 280 - 145 * zoom
  const width = span / 20
  const arrowAt = Math.min(route.meters, at + span * 0.26)
  const arrow = sampleRoute(route, arrowAt)
  const heading = bearing(sampleRoute(route, at - 35), center)
  const rotation = bearing(sampleRoute(route, arrowAt-6), arrow) - heading
  const x = (arrow.lon-center.lon) * 111195 * Math.cos(center.lat * Math.PI/180)
  const y = (arrow.lat-center.lat) * 111195
  const theta = heading * Math.PI/180
  const right = x*Math.cos(theta)-y*Math.sin(theta)
  const up = x*Math.sin(theta)+y*Math.cos(theta)
  return <svg className="split-diagram mapped-fork" role="img" aria-label="Mapped junction"
    viewBox={[-span/2, -span*0.48, span, span*0.8].join(' ')} fill="none" strokeLinecap="round" strokeLinejoin="round">
    <path d={diagram.roads} stroke="#728aa4" strokeWidth={width} />
    <polyline points={diagram.path} stroke="#071832" strokeWidth={width*2.4} />
    <polyline points={diagram.path} stroke="#68e4ff" strokeWidth={width*1.95} />
    <polyline points={diagram.path} stroke={remaining <= 100 ? '#0065ff' : '#1679ed'} strokeWidth={width*1.45} />
    <path transform={'translate(' + right + ' ' + -up + ') rotate(' + rotation + ') scale(' + width*0.1 + ')'}
      stroke="white" strokeWidth="5" d="M-10 5L0 -7L10 5" />
  </svg>
}
