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
} from 'lucide-react'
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

export function Instruction({
  nav,
  unit,
  details,
}: {
  nav: Drive
  unit: Settings['distanceUnit']
  details: () => void
}) {
  const { next, afterNext } = nav
  const [number, suffix] = formatDistance(nav.nextDistance, unit).split(' ')
  const before =
    next.road && next.instruction.includes(next.road) ? next.instruction.split(next.road)[0].trim() : ''
  const short = before && before.length < 45 && next.road && next.instruction.endsWith(next.road)
  const imminent =
    nav.mode !== 'arrived' &&
    next.event !== 'straight' &&
    next.event !== 'arrived' &&
    nav.nextDistance <= 135
  return (
    <>
      <button
        className={'instruction glass' + (imminent ? ' imminent' : '')}
        onClick={details}
        aria-label={'Route details. ' + next.instruction}
      >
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
      {afterNext && (
        <button className="then-step glass" onClick={details}>
          <span className="then-label">Then</span>
          <Turn step={afterNext} />
          <span className="then-road">{afterNext.road || afterNext.instruction}</span>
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
