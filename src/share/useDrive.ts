import { useEffect, useMemo, useRef, useState } from 'react'
import type { Route } from '../types'
import type { Drive } from '../ui/Guidance'
import type { Settings } from '../storage'
import type { Car, Peer, Status } from './session'
import { relativeDriver } from './relative'
import { createInvite } from './invite'

type Room = { invite: string; host: boolean; joined: boolean }
export function useDrive(nav: Drive | null, unit: Settings['distanceUnit'], received: (route: Route) => void) {
  const [room, setRoom] = useState<Room>()
  const [status, setStatus] = useState<Status>('Connecting')
  const [error, setError] = useState('')
  const [peers, setPeers] = useState<Peer[]>([])
  const control = useRef<AbortController | null>(null)
  const send = useRef<((position: Car | null) => void) | undefined>(undefined)
  const position = useRef<Car | null>(null)
  function leave(reason = '') {
    control.current?.abort()
    control.current = null
    send.current = undefined
    setRoom(undefined)
    setPeers([])
    setError(reason)
  }
  async function begin(route?: Route, invite = createInvite()) {
    leave()
    const controller = new AbortController()
    control.current = controller
    const host = !!route
    setRoom({ invite, host, joined: host })
    setStatus('Connecting')
    try {
      const { connectDrive } = await import('./session')
      const { signal } = controller
      signal.throwIfAborted()
      const publish = await connectDrive(invite, route, {
        status: setStatus, peers: setPeers, end: leave,
        route: trip => {
          if (signal.aborted) return
          setRoom({ invite, host, joined: true })
          received(trip)
        },
      }, signal)
      if (signal.aborted) return
      send.current = publish
      publish(position.current)
    } catch {
      if (!controller.signal.aborted) leave('Sharing unavailable. Check the route, browser support and connection.')
    }
  }
  useEffect(() => {
    const close = () => leave()
    addEventListener('pagehide', close)
    return () => { removeEventListener('pagehide', close); control.current?.abort() }
  }, [])
  useEffect(() => {
    if (!room?.joined) return
    if (!nav || nav.mode === 'arrived' && !nav.route.following?.length) {
      leave()
      return
    }
    const fix = nav.mode === 'live' && nav.gps === 'tracking' && !nav.waitingForStart ? nav.fix : null
    position.current = fix && fix.accuracy <= 50 ? {
      lat: fix.lat, lon: fix.lon, timestamp: fix.timestamp, accuracy: fix.accuracy,
      heading: nav.heading, offRoute: nav.offRoute || nav.joiningStart,
    } : null
    send.current?.(position.current)
    return () => { position.current = null }
  }, [nav?.fix, nav?.mode, nav?.gps, nav?.offRoute, nav?.joiningStart, nav?.waitingForStart, room])
  const drivers = useMemo(() => {
    if (!nav || !room?.joined) return []
    const tracking = !!nav.fixTimestamp && !nav.offRoute
    return peers.map(p => relativeDriver(p, nav.route, nav.progress, tracking, unit)).sort((a,b) => a.gap-b.gap)
  }, [peers, nav?.route, nav?.progress, nav?.fixTimestamp, nav?.offRoute, room, unit])
  return { room, status, error, drivers, begin, leave, clearError: () => setError('') }
}

export type DriveShare = ReturnType<typeof useDrive>
