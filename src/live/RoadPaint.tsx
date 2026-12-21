import { xAt, type Markings } from './markings'
import type { roadCue } from './overlay'

type Cue = NonNullable<ReturnType<typeof roadCue>>

export function RoadPaint({ road, cue }: { road: Markings; cue: Cue }) {
  return (
    <svg className="road-paint" viewBox={'0 0 ' + road.width + ' ' + road.height}
      preserveAspectRatio="none" aria-hidden="true">
      <defs>
        <linearGradient id="lane-wash" x1="0" x2="0" y1="0" y2="1">
          <stop stopColor="#12efbd" stopOpacity=".04" />
          <stop offset=".48" stopColor="#02e29c" stopOpacity=".42" />
          <stop offset="1" stopColor="#00dda6" stopOpacity=".09" />
        </linearGradient>
      </defs>
      {cue.indices.map(index => {
        const left = road.lines[index], right = road.lines[index + 1]
        const span = Math.min(road.width, road.height)
        const top = Math.max(left.top, right.top, road.horizon + span * 0.035)
        const bottom = Math.min(left.bottom, right.bottom, road.height * 0.83)
        if (bottom - top < span * 0.055) return null

        // Project fractions across and down the detected strip onto the same
        // video pixels, so the glyph narrows toward the vanishing point.
        function point(across: number, down: number) {
          const y = top + (bottom - top) * down
          const x = xAt(left, y) * (1 - across) + xAt(right, y) * across
          return x + ',' + y
        }
        // Keep the turn symbol upright. Shearing it along a receding outer
        // lane can make a left exit look like a right turn on screen.
        const centerY = top + (bottom - top) * 0.55
        const laneWidth = xAt(right, centerY) - xAt(left, centerY)
        const size = Math.min(laneWidth * 0.66, bottom - top)
        const scale = size / 40
        const turn = cue.exit
          ? 'M-9 15 V8 Q-9 3 -5 -1 L10 -15 M-5 -15 H10 V0'
          : 'M-12 15 V-1 Q-12 -7 -6 -7 H14 M5 -16 L14 -7 L5 2'
        const ink = cue.highlight ? '#00624d' : '#0754c6'
        return <g key={index} className={cue.highlight ? 'lane-highlight' : 'road-symbol'}>
          {cue.highlight && <>
            <polygon fill="url(#lane-wash)" points={[point(.05,0), point(.95,0), point(.95,1), point(.05,1)].join(' ')} />
            <path d={'M' + point(.05,0) + 'L' + point(.05,1) + 'M' + point(.95,0) + 'L' + point(.95,1)}
              stroke="#65ffcf" strokeWidth="3" vectorEffect="non-scaling-stroke" />
          </>}
          {cue.side ? <g fill="none" strokeLinecap="round" strokeLinejoin="round"
            transform={'translate(' + point(0.5, 0.55) + ') scale(' + (cue.side === 'left' ? -scale : scale) + ' ' + scale + ')'}>
            <path d={turn} stroke={ink} strokeWidth="11" />
            <path d={turn} stroke="white" strokeWidth="6.5" />
          </g> : [0.1, 0.54].map(at =>
            <polygon key={at} points={[
              point(0.24, at + 0.2), point(0.5, at), point(0.76, at + 0.2),
              point(0.76, at + 0.32), point(0.5, at + 0.14), point(0.24, at + 0.32),
            ].join(' ')} fill="white" stroke={ink}
              strokeWidth="3" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />)}
        </g>
      })}
    </svg>
  )
}
