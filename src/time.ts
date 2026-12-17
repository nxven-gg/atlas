import { useEffect, useState } from 'react'
import type { Point } from './types'

const clock = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Kuala_Lumpur', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
})
export const malaysiaTime = (now: number) => clock.format(now)

export function useClock() {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    let timer: number
    function sync() {
      clearTimeout(timer)
      const time = Date.now()
      setNow(time)
      timer = window.setTimeout(sync, 60000 - time % 60000)
    }
    sync()
    document.addEventListener('visibilitychange', sync)
    window.addEventListener('pageshow', sync)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', sync)
      window.removeEventListener('pageshow', sync)
    }
  }, [])
  return now
}

// NOAA solar position approximation, in UTC. KL is the default before a location fix.
// https://gml.noaa.gov/grad/solcalc/solareqns.PDF
export function isNight(now: number, point: Point = { lat: 3.139, lon: 101.687 }) {
  const year = new Date(now).getUTCFullYear()
  const start = Date.UTC(year, 0)
  const gamma = 2 * Math.PI * (now - start - 43200000) / (Date.UTC(year + 1, 0) - start)
  const { sin, cos, PI } = Math
  const equation = 229.18 * (0.000075 + 0.001868*cos(gamma) - 0.032077*sin(gamma)
    - 0.014615*cos(2*gamma) - 0.040849*sin(2*gamma))
  const declination = 0.006918 - 0.399912*cos(gamma) + 0.070257*sin(gamma)
    - 0.006758*cos(2*gamma) + 0.000907*sin(2*gamma) - 0.002697*cos(3*gamma) + 0.00148*sin(3*gamma)
  const latitude = point.lat * PI / 180
  const hourAngle = ((now % 86400000) / 240000 + equation / 4 + point.lon - 180) * PI / 180
  const altitude = sin(latitude)*sin(declination) + cos(latitude)*cos(declination)*cos(hourAngle)
  return altitude < sin(-0.833 * PI / 180)
}
