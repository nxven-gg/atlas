import { memo } from 'react'
import {
  ArrowUp,
  ArrowUpLeft,
  ArrowUpRight,
  CornerUpLeft,
  CornerUpRight,
  CornerLeftUp,
  Flag,
  Signpost,
  ArrowUpFromDot,
  MapPin,
  ChevronRight,
} from 'lucide-react'
import type { Maneuver, Point, Route } from '../types'
import { sampleRoute, bearing } from '../navigation'
import { formatDistance, type Settings } from '../storage'
import type { useNavigation } from '../navigation'

export type Drive = ReturnType<typeof useNavigation>

function SymbolArrow({ direction }: { direction: string }) {
  const Icon =
    direction === 'uturn'
      ? CornerLeftUp
      : direction === 'left'
        ? CornerUpLeft
        : direction === 'right'
          ? CornerUpRight
          : direction.endsWith('left')
            ? ArrowUpLeft
            : direction.endsWith('right')
              ? ArrowUpRight
              : direction === 'straight'
                ? ArrowUp
                : null
  return Icon ? <Icon size={26} strokeWidth={2.6} /> : <span>–</span>
}
export function Turn({ step }: { step: Maneuver }) {
  if (step.event === 'arrived') return <Flag className="turn" strokeWidth={2.6} />
  if (step.roundabout)
    return (
      <svg className="turn" viewBox="0 0 64 64" fill="none" aria-hidden="true">
        <g stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="6">
          <path d="M30 59V49a17 17 0 1 1 17-11M44 20 57 7M43 7h14v14" />
        </g>
        {step.roundaboutExit && (
          <text x="31" y="38" fill="currentColor" textAnchor="middle" fontSize="17" fontWeight="800">
            {step.roundaboutExit}
          </text>
        )}
      </svg>
    )
  const straight = !step.side && !step.event.includes('left') && !step.event.includes('right')
  const fork = step.event.startsWith('keep') || step.event.includes('highway')
  return (
    <svg
      className="turn"
      viewBox="0 0 64 64"
      fill="none"
      stroke="currentColor"
      strokeWidth="7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <g transform={step.side === 'left' ? 'translate(64 0) scale(-1 1)' : undefined}>
        {step.event === 'uturn' ? (
          <path d="M12 55V28a17 17 0 0134 0v14m-12-11 12 12 12-12" />
        ) : straight ? (
          <path d="M32 56V8M14 26 32 8l18 18" />
        ) : fork ? (
          <>
            <path d="M19 54V11" stroke="#617084" strokeWidth={5} />
            <path d="M19 55V43Q19 35 26 29L48 9M27 9h21v21" />
          </>
        ) : (
          <path d="M14 54V34Q14 21 26 21H55M40 6l15 15-15 15" />
        )}
      </g>
    </svg>
  )
}

export function Instruction({
  nav,
  unit,
  details,
}: {
  nav: Drive
  unit: Settings['distanceUnit']
  details: () => void
}) {
  const { next } = nav
  const [number, suffix] = formatDistance(nav.nextDistance, unit).split(' ')
  const before =
    next.road && next.instruction.includes(next.road) ? next.instruction.split(next.road)[0].trim() : ''
  const short = before && before.length < 45 && next.road && next.instruction.endsWith(next.road)
  return (
    <button className="instruction glass" onClick={details} aria-label={'Route details. ' + next.instruction}>
      <div className="instruction-main">
        <Turn step={next} />
        <div className="numbers">
          {nav.mode === 'arrived' ? (
            'Arrived'
          ) : (
            <>
              {number} <span>{suffix}</span>
            </>
          )}
        </div>
        <ChevronRight className="hint" size={19} />
      </div>
      <div className="instruction-text">
        {short ? (
          <>
            {before} <strong>{next.road}</strong>
          </>
        ) : (
          next.instruction
        )}
      </div>
      {next.lanes?.length ? (
        <div className="lanes" aria-label={next.lanes.length + ' lanes'}>
          {next.lanes.map((lane, i) => (
            <div
              key={i}
              aria-label={
                'Lane ' +
                (i + 1) +
                (lane.recommended ? ' recommended' : lane.valid ? ' valid' : '') +
                ' ' +
                lane.directions.join(' or ')
              }
              className={'lane ' + (lane.recommended ? 'recommended' : lane.valid ? 'valid' : '')}
            >
              {lane.directions.length
                ? lane.directions.map((d) => <SymbolArrow key={d} direction={d} />)
                : '–'}
            </div>
          ))}
        </div>
      ) : (
        <div className="no-lanes">
          {nav.laneCount
            ? nav.laneCount + (nav.laneCount === 1 ? ' lane' : ' lanes') + ' · No turn lane data'
            : 'Lane information unavailable'}
        </div>
      )}
    </button>
  )
}

const JunctionDiagram = memo(function JunctionDiagram({ route, step }: { route: Route; step: Maneuver }) {
  const at = step.at
  const center = sampleRoute(route, at)
  const theta = (bearing(sampleRoute(route, Math.max(0, at - 40)), center) * Math.PI) / 180
  function project(p: Point) {
    const east = (p.lon - center.lon) * 111195 * Math.cos((center.lat * Math.PI) / 180)
    const north = (p.lat - center.lat) * 111195
    const x = east * Math.cos(theta) - north * Math.sin(theta)
    const y = east * Math.sin(theta) + north * Math.cos(theta)
    return [124 + 1.65 * x, 58 - 0.79 * y]
  }
  const roadLine = (points: number[][]) => points.map((pair) => pair.join(',')).join(' ')
  const trace: number[][] = []
  for (let d = -95; d < 112; d += 4) trace.push(project(sampleRoute(route, at + d)))
  const branches = (route.roads || []).map((r) => r.points.map(project))
  const line = roadLine(trace)
  const end = trace[35],
    from = trace[32]
  const angle = (Math.atan2(end[1] - from[1], end[0] - from[0]) * 180) / Math.PI
  return (
    <svg viewBox="0 0 240 112" className="diagram" aria-hidden="true" preserveAspectRatio="xMidYMid slice">
      <defs>
        <pattern id="dots" width="12" height="12" patternUnits="userSpaceOnUse">
          <circle cx="5" cy="5" r="1" fill="#435269" opacity=".55" />
        </pattern>
      </defs>
      <rect width="100%" height="100%" fill="url(#dots)" />
      <g strokeLinejoin="round" strokeLinecap="round" fill="none">
        {branches.map((path, i) => (
          <g key={i}>
            <polyline points={roadLine(path)} stroke="#73829a" strokeWidth={19} />
            <polyline points={roadLine(path)} stroke="#394657" strokeWidth={16} />
            <polyline points={roadLine(path)} stroke="#97a4b5" strokeWidth={1} strokeDasharray="5 6" />
          </g>
        ))}
        <polyline points={line} stroke="#93a3b9" strokeWidth={31} />
        <polyline points={line} stroke="#3c4d65" strokeWidth={28} />
        <polyline points={line} stroke="#229aff" strokeWidth={15} />
        <polyline points={line} stroke="#0973fe" strokeWidth={11} />
      </g>
      {step.event === 'arrived' ? (
        <circle cx="124" cy="58" r="7" fill="#ff7c62" stroke="white" strokeWidth="2" />
      ) : (
        <path
          d="M11 0 -3 -9 -3 -4 -15 -4 -15 4 -3 4 -3 9Z"
          transform={'translate(' + end.join(' ') + ') rotate(' + angle + ')'}
          fill="white"
        />
      )}
    </svg>
  )
})

export function Junction({ route, step, details }: { route: Route; step: Maneuver; details: () => void }) {
  return (
    <button className="junction glass" aria-label="View upcoming maneuver" onClick={details}>
      <div className="junction-label">
        <Signpost size={16} />
        <span>
          {step.exit ? 'Exit ' + step.exit : step.event === 'arrived' ? 'Destination' : 'Junction view'}
        </span>
      </div>
      <JunctionDiagram route={route} step={step} />
    </button>
  )
}
export function Speed({
  speed,
  unit,
  limit,
}: {
  speed: number | null
  unit: Settings['speedUnit']
  limit?: number
}) {
  const value = speed == null ? '–' : Math.round(speed * (unit === 'km/h' ? 3.6 : 2.23694))
  return (
    <div className="speed glass" aria-label={'Speed ' + value + ' ' + unit}>
      {limit != null && limit > 0 && (
        <div className="limit" aria-label={'Mapped limit ' + limit + ' km/h'}>
          {unit === 'mph' ? Math.round(limit / 1.609344) : limit}
        </div>
      )}
      <svg viewBox="0 0 100 100" fill="none" strokeLinecap="round" strokeWidth="4" aria-hidden="true">
        <circle
          cx="50"
          cy="50"
          r="45"
          stroke="#455366"
          strokeDasharray="212 300"
          transform="rotate(135 50 50)"
        />
        <circle
          cx="50"
          cy="50"
          r="45"
          stroke="#4bbdff"
          strokeDasharray={Math.max(4, Math.min(212, (speed ?? 0) * 4.4)) + ' 300'}
          transform="rotate(135 50 50)"
        />
      </svg>
      <b>{value}</b>
      <span>{unit}</span>
    </div>
  )
}

export function Steps({ nav, unit }: { nav: Drive; unit: Settings['distanceUnit'] }) {
  return (
    <>
      <div className="row">
        <ArrowUpFromDot />
        <span>
          {nav.route.origin.name}
          <small>Start</small>
        </span>
      </div>
      <div className="row">
        <MapPin />
        <span>
          {nav.route.destination.name}
          <small>Destination</small>
        </span>
      </div>
      <p className="muted">
        {nav.route.demo
          ? 'Fictional demonstration in Kuala Lumpur. Lane and junction examples are illustrative.'
          : 'Route from Valhalla. Road width, elevation and surroundings are approximate. Follow posted signs.'}
      </p>
      {nav.route.maneuvers.map((step, i) => (
        <div key={i} className={'step ' + (step.at < nav.progress ? 'past' : '')}>
          <Turn step={step} />
          <span>{step.instruction}</span>
          <strong>{step.at < nav.progress ? 'Passed' : formatDistance(step.at - nav.progress, unit)}</strong>
        </div>
      ))}
    </>
  )
}
