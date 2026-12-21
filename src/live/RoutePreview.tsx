import type { Drive } from '../ui/Guidance'
import { approachShape, turnShape, type TurnPreview } from './overlay'

export function RoutePreview({ nav, progress, turn, openingY }: {
  nav: Drive
  progress: number
  turn?: TurnPreview
  openingY?: number
}) {
  const points = turn ? turnShape(turn, nav.next.at - progress, openingY) : approachShape(nav, progress)
  // Offset both edges perpendicular to travel, including along a horizontal exit.
  const path = points.map(({ x, y, half }, i) => {
    const ahead = points[Math.max(i - 1, 0)]
    const behind = points[Math.min(i + 1, points.length - 1)]
    const angle = Math.atan2(ahead.y - behind.y, ahead.x - behind.x)
    const dx = -Math.sin(angle) * half
    const dy = Math.cos(angle) * half
    return { x, y, angle, left: [x + dx, y + dy], right: [x - dx, y - dy] }
  })
  const left = path.map(p => p.left).join(' ')
  const right = path.map(p => p.right).reverse().join(' ')
  const arrows = turn ? [1, 4, 8] : nav.next.at - progress > 12 ? [4, 8] : []

  return <svg className="route-preview" data-turn={turn?.side} viewBox="0 0 320 120"
    preserveAspectRatio="none" aria-hidden="true">
    <defs>
      <linearGradient id="preview-asphalt" x1="0" y1="0" x2="0" y2="1">
        <stop stopColor="#009cff" stopOpacity=".22" />
        <stop offset=".6" stopColor="#0087ff" stopOpacity=".16" />
        <stop offset="1" stopColor="#0087ff" stopOpacity="0" />
      </linearGradient>
      <linearGradient id="preview-edge" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="0" y2="120">
        <stop stopColor="#94f6ff" />
        <stop offset=".7" stopColor="#48cfff" />
        <stop offset="1" stopColor="#48cfff" stopOpacity="0" />
      </linearGradient>
    </defs>
    <polygon points={left + ' ' + right} fill="url(#preview-asphalt)" />
    <g fill="none" stroke="url(#preview-edge)" strokeOpacity=".68" strokeWidth="1.8" strokeLinejoin="round">
      <polyline points={left} vectorEffect="non-scaling-stroke" />
      <polyline points={right} vectorEffect="non-scaling-stroke" />
    </g>
    {arrows.map(i => {
      const { x, y, angle } = path[i]
      return <path key={i} d="M-4 -7 L3 0 L-4 7" fill="none" stroke="#e0fcff" strokeOpacity=".8"
        strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke"
        transform={'translate(' + x + ' ' + y + ') rotate(' + angle * 180 / Math.PI + ')'} />
    })}
  </svg>
}
