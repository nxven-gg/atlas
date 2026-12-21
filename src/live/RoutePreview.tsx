import { RotateCw } from 'lucide-react'
import { formatDistance, type Settings } from '../storage'
import { Turn, type Drive } from '../ui/Guidance'
import { approachShape } from './overlay'

export function RoutePreview({ nav, progress, unit }: {
  nav: Drive
  progress: number
  unit: Settings['distanceUnit']
}) {
  const { next } = nav
  const remaining = Math.max(0, next.at - progress)
  const points = approachShape(nav, progress)
  const tip = points[0]
  const left = points.map(p => (p.x - p.half) + ',' + p.y)
  const right = points.map(p => (p.x + p.half) + ',' + p.y)
  const exit = next.roundabout === 'enter' && next.roundaboutExit
  const label = exit ? 'Exit ' + exit : formatDistance(remaining, unit)

  return <div className="route-preview" role="img" aria-label={'Route preview. ' + next.instruction}>
    <svg viewBox="0 0 320 120" preserveAspectRatio="none" aria-hidden="true">
      <defs>
        <linearGradient id="preview-asphalt" x1="0" y1="0" x2="0" y2="1">
          <stop stopColor="#028dff" stopOpacity=".9" />
          <stop offset=".55" stopColor="#0065fe" stopOpacity=".63" />
          <stop offset="1" stopColor="#0065fe" stopOpacity="0" />
        </linearGradient>
        <linearGradient id="preview-edge" x1="0" y1="0" x2="0" y2="1">
          <stop stopColor="#92f6ff" />
          <stop offset=".65" stopColor="#48cfff" />
          <stop offset="1" stopColor="#48cfff" stopOpacity="0" />
        </linearGradient>
      </defs>
      <polygon points={[...left, ...right.reverse()].join(' ')} fill="url(#preview-asphalt)"
        stroke="url(#preview-edge)" strokeWidth="2" vectorEffect="non-scaling-stroke" />
      {remaining > 12 && [points[4], points[8]].map(({ x, y, half }) =>
        <path key={y} d={'M' + (x - half * 0.55) + ' ' + (y + 7) + ' L' + x + ' ' + (y - 2) +
          ' L' + (x + half * 0.55) + ' ' + (y + 7)}
          stroke="white" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" fill="none" />)}
    </svg>
    <span className="preview-turn" style={{ left: tip.x / 320 * 100 + '%', top: tip.y / 120 * 100 + '%' }}>
      {exit ? <RotateCw size={24} strokeWidth={3} /> : <Turn step={next} />}
      {label}
    </span>
  </div>
}
