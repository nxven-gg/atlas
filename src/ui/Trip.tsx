import { useEffect, useState } from 'react'
import { Navigation, Pause, Play, Square, Check } from 'lucide-react'
import type { Drive } from './Guidance'
import { formatDistance, duration, type Settings } from '../storage'

export function Trip({
  nav,
  unit,
  start,
  stop,
  details,
}: {
  nav: Drive
  unit: Settings['distanceUnit']
  start: (mode: 'live' | 'simulation') => void
  stop: () => void
  details: () => void
}) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const tick = setInterval(() => setNow(Date.now()), 10000)
    return () => clearInterval(tick)
  }, [])
  const arrival = new Date(now + nav.seconds * 1000).toLocaleTimeString('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
  })
  const demo = nav.route.demo
  return (
    <div className={'trip glass ' + nav.mode}>
      <button className="stats" onClick={details} aria-label={'Trip to ' + nav.route.destination.name}>
        <span>
          <strong>{arrival}</strong>Arrival
        </span>
        <span>
          <strong>{duration(nav.seconds)}</strong>Time
        </span>
        <span>
          <strong>{formatDistance(nav.remaining, unit)}</strong>Distance
        </span>
      </button>
      <div className="actions">
        {nav.mode === 'preview' ? (
          <>
            {!demo && (
              <button
                className="simulate"
                title="Simulate route"
                aria-label="Simulate route"
                onClick={() => start('simulation')}
              >
                <Play fill="currentColor" size={17} />
              </button>
            )}
            <button className="primary start" onClick={() => start(demo ? 'simulation' : 'live')}>
              <Navigation size={19} fill="currentColor" />
              {demo ? 'Start demo' : 'Start GPS'}
            </button>
          </>
        ) : nav.mode === 'arrived' ? (
          <button className="primary" onClick={stop}>
            <Check size={20} />
            Done
          </button>
        ) : (
          <>
            {nav.mode === 'simulation' && (
              <>
                <button
                  className="rate"
                  aria-label="Simulation speed"
                  title="Change simulation speed"
                  onClick={() => nav.setRate(nav.rate >= 16 ? 1 : nav.rate * 2)}
                >
                  {nav.rate}×
                </button>
                <button
                  className="primary pause"
                  aria-label={nav.paused ? 'Resume' : 'Pause'}
                  onClick={nav.paused ? nav.resume : nav.pause}
                >
                  {nav.paused ? (
                    <Play size={19} fill="currentColor" />
                  ) : (
                    <Pause size={19} fill="currentColor" />
                  )}
                </button>
              </>
            )}
            <button className="stop" aria-label="Stop navigation" title="Stop navigation" onClick={stop}>
              <Square size={16} fill="currentColor" />
              {nav.mode === 'live' ? 'End' : ''}
            </button>
          </>
        )}
      </div>
      <div className="trip-progress">
        <i style={{ width: (nav.progress / nav.route.meters) * 100 + '%' }} />
      </div>
    </div>
  )
}
