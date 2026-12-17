import {
  ArrowUp,
  ArrowUpLeft,
  ArrowUpRight,
  CornerUpLeft,
  CornerUpRight,
  CornerLeftUp,
  Flag,
  Coins,
  ArrowUpFromDot,
  MapPin,
  ChevronRight,
  RefreshCw,
} from 'lucide-react'
import { useProgress } from '../navigation/useProgress'
import type { Maneuver } from '../types'
import { formatRM } from '../navigation'
import { formatDistance, type Settings } from '../storage'
import type { useNavigation } from '../navigation'

export type Drive = NonNullable<ReturnType<typeof useNavigation>['active']>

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

function action(step: Maneuver) {
  if (step.roundabout === 'enter' && step.roundaboutExit) return 'Roundabout · Exit ' + step.roundaboutExit
  if (step.roundabout === 'exit') return 'Leave roundabout'
  if (step.exit) return 'Exit ' + step.exit
  if (step.event === 'arrived') return 'Destination'
  if (step.event === 'uturn') return 'U-turn'
  if (step.event === 'right' || step.event === 'left') return 'Turn ' + step.event
  if (step.event.startsWith('keep-')) return step.side === 'left' ? 'Keep left' : 'Keep right'
  if (step.event === 'straight') return 'Continue'
  return ''
}

export function Instruction({
  nav,
  unit,
  details,
  online,
  preview3D,
}: {
  nav: Drive
  unit: Settings['distanceUnit']
  details: () => void
  online: boolean
  preview3D: boolean
}) {
  const { next, afterNext } = nav
  const progress = useProgress(nav.motion)
  const remaining = Math.max(0, next.at - progress)
  const [number, suffix] = formatDistance(remaining, unit).split(' ')
  const arrived = nav.mode === 'arrived'
  const imminent = !arrived && next.event !== 'straight' && next.event !== 'arrived' && remaining <= 135
  const label = action(next)
  const road = next.road || (next.roundabout === 'enter' ? afterNext?.road : undefined)
  const showLanes = nav.gps === 'tracking' && nav.progress >= (next.lanePreviewStart ?? next.laneStart ?? next.at - 120) &&
    (!nav.laneCount || nav.laneCount === next.lanes?.length)
  if (nav.joiningStart) {
    const startRoad = nav.route.startRoad || nav.route.segments?.[0]?.name
    return (
      <button className="instruction recovery" onClick={details}>
        <b className="start-pin">A</b>
        <div>
          <strong className="start-distance">
            {nav.startDistance == null ? 'Waiting for GPS' : formatDistance(nav.startDistance, unit) + ' to start'}
            {preview3D && <small>3D preview</small>}
          </strong>
          <span>{nav.error || 'Guidance starts on ' + (startRoad || 'the blue route') + '.'}</span>
        </div>
        <ChevronRight size={18} />
      </button>
    )
  }
  if (nav.offRoute) {
    const retry = online && !nav.rerouting && nav.gps === 'tracking'
    return (
      <div className="instruction recovery">
        <div role="status">
          <strong>{nav.rerouting ? 'Finding a new route…' : !online ? 'Offline' : nav.error ? 'Guidance paused' : 'Checking your route…'}</strong>
          <span>{nav.error || 'Follow road signs while Atlas checks your position.'}</span>
        </div>
        {retry && <button className="retry-route" onClick={nav.retryRoute}>
          <RefreshCw size={16} /> Retry
        </button>}
      </div>
    )
  }
  return (
    <>
      <button className={'instruction glass' + (imminent ? ' imminent' : '')}
        onClick={details} aria-label={'Route details. ' + formatDistance(remaining, unit) + '. ' + next.instruction +
          (showLanes && next.lanes ? next.lanes.map((lane, i) => lane.recommended ?
            ' Lane ' + (i+1) + ' from the left recommended.' : '').join('') : '') +
          (nav.nextSignal != null ? ' Traffic lights ahead.' : '')}>
        <div className="turn-tile"><Turn step={next} /></div>
        <div className="cue-copy">
          <div className="cue-head">
            <div className="numbers">
              {arrived ? 'Arrived' : <>{number} <span>{suffix}</span></>}
            </div>
            {!arrived && label && <b>{label}</b>}
          </div>
          <div className="instruction-text" hidden={!road && next.instruction.replace(/\.$/, '') === label}>
            {arrived ? nav.route.destination.name : label && road ? road : next.instruction}
          </div>
        </div>
        <ChevronRight className="hint" size={17} />
        {showLanes && next.lanes?.length ? (
          <div className="lanes" aria-label={next.lanes.length + ' lanes'}>
            {next.lanes.length <= 5 && <span className="lane-caption">At turn</span>}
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
        ) : null}
      </button>
      {(nav.nextSignal != null || (afterNext && next.roundabout !== 'enter')) && (
        <button className="then-step glass" onClick={details}>
          {nav.nextSignal != null ? (
            <>
              <i className="signal-pin" aria-hidden="true" />
              Traffic lights · {formatDistance(Math.max(0, nav.nextSignal-progress), unit)}
            </>
          ) : afterNext && (
            <>
              <span className="then-label">Then</span>
              <Turn step={afterNext} />
              <span className="then-road">{afterNext.road || afterNext.instruction}</span>
            </>
          )}
        </button>
      )}
    </>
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
  const toll = nav.route.toll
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
      {toll && (
        <div className="row">
          <Coins />
          <span>
            {toll.hasToll
              ? `Estimated toll: ${toll.exact ? '' : '~'}${formatRM(toll.estimatedRM)} (Class 1)`
              : 'No tolls on this route'}
            {toll.hasToll && (toll.plazas.length > 0 || toll.highways.length > 0) && (
              <small>{toll.plazas.length ? toll.plazas.join(' · ') : toll.highways.join(', ')}</small>
            )}
          </span>
        </div>
      )}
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
