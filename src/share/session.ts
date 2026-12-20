import mqtt from 'mqtt'
import { z } from 'zod'
import type { Route } from '../types'
import { inMalaysia } from '../navigation/malaysia'
import { randomId, roomCipher } from './invite'
import { encodeRoute, decodeRoute } from './route'

const chunkSize = 24000
const maxParts = 160
const maxAge = 15000
const car = z.object({
  lat: z.number(), lon: z.number(), heading: z.number(), accuracy: z.number().min(0).max(50),
  timestamp: z.number(), offRoute: z.boolean(),
})
export type Car = z.infer<typeof car>
export type Peer = Car & { id: string; host: boolean }
export type Status = 'Connecting' | 'Waiting for route' | 'Connected' | 'Reconnecting' | 'Waiting for host'
const idType = z.string().regex(/^[a-f0-9]{24}$/)
const packet = z.object({
  sender: idType, sent: z.number(), host: z.boolean(),
  body: z.discriminatedUnion('type', [
    z.object({ type: z.literal('join') }),
    z.object({ type: z.literal('bye') }),
    z.object({ type: z.literal('state'), position: car.nullable() }),
    z.object({ type: z.literal('route'), target: idType, index: z.number().int().nonnegative(),
      total: z.number().int().positive().max(maxParts), data: z.string().max(chunkSize * 4 / 3) }),
  ]),
})
type Body = z.infer<typeof packet>['body']
type Hooks = {
  route: (route: Route) => void
  status: (status: Status) => void
  peers: (peers: Peer[]) => void
  end: (message: string) => void
}

// No retained messages or offline send queue. Rejoining clients request the
// route directly from the host. A missing host cannot collect new positions.
export async function connectDrive(invite: string, route: Route | undefined, hooks: Hooks, signal: AbortSignal) {
  const [room, , expiry] = invite.split('.')
  const host = !!route
  const id = randomId()
  const topic = 'atlas-drive/v1/' + room
  const cipher = await roomCipher(invite)
  const parts: string[] = []
  if (route) {
    const bytes = await encodeRoute(route)
    if (bytes.length > maxParts * chunkSize) throw new Error('Drive too large')
    for (let i = 0; i < bytes.length; i += chunkSize)
      parts.push(btoa(String.fromCharCode(...bytes.subarray(i, i+chunkSize))))
  }
  signal.throwIfAborted()
  const client = mqtt.connect(import.meta.env.VITE_DRIVE_RELAY || 'wss://test.mosquitto.org:8081/mqtt', {
    clean: true, keepalive: 20, reconnectPeriod: 4000, connectTimeout: 30000,
    queueQoSZero: false, resubscribe: false, clientId: 'atlas_' + id.slice(0, 16),
  })
  const peers = new Map<string, Peer>()
  const latest = new Map<string, number>()
  const answered = new Map<string, number>()
  const incoming = new Map<number, Uint8Array<ArrayBuffer>>()
  let ready = false, joined = host, decoding = false, closed = false
  let hostId = '', lastHost = 0, lastJoin = 0, lastUpdate = 0, lastSent = 0
  let position: Car | null = null
  const started = Date.now()
  let status: Status = 'Connecting'
  function report(next: Status) {
    if (status !== next) hooks.status(status = next)
  }
  function transmit(body: Body) {
    const sent = lastSent = Math.max(Date.now(), lastSent + 1)
    const plain = new TextEncoder().encode(JSON.stringify({ sender: id, sent, host, body }))
    return cipher.seal(plain).then(bytes => {
      if ((!closed || body.type === 'bye') && ready && client.connected)
        client.publish(topic, btoa(String.fromCharCode(...bytes)), { qos: 0, retain: false })
    }).catch(() => {})
  }
  function remove(sender: string) {
    if (peers.delete(sender)) hooks.peers([...peers.values()])
  }
  function announce() {
    if (!ready || !joined || closed || (!host && Date.now()-lastHost > maxAge)) return
    lastUpdate = Date.now()
    const visible = !document.hidden && position && lastUpdate-position.timestamp < maxAge
    void transmit({ type: 'state', position: visible ? position : null })
  }
  function tick() {
    const now = Date.now()
    if (now > +expiry) return hooks.end('This shared drive has expired.')
    if (!joined && now - started > 65000) return hooks.end('No route received. Keep both phones online and scan again.')
    for (const peer of peers.values()) if (now - peer.timestamp >= maxAge) remove(peer.id)
    if (!ready || closed) return
    if (!joined) {
      report('Waiting for route')
      if (now - lastJoin > 6000) {
        lastJoin = now
        void transmit({ type: 'join' })
      }
    } else if (!host && now - lastHost > maxAge) {
      report('Waiting for host')
      if (now - lastHost > 90000) hooks.end('Host disconnected. Location sharing has stopped.')
    } else {
      report('Connected')
      if (now - lastUpdate >= 4500) announce()
    }
  }
  async function receive(bytes: Uint8Array) {
    if (closed || bytes.length > 35000 || bytes.length < 29) return
    const data = await cipher.open(bytes)
    if (closed) return
    const { sender, host: owner, sent, body } = packet.parse(JSON.parse(new TextDecoder().decode(data)))
    const now = Date.now()
    if (sender === id || Math.abs(now - sent) > 30000 || (owner && (host || (hostId && sender !== hostId)))) return
    if (owner) { hostId = sender; lastHost = now }
    if (body.type === 'join') {
      if (!host || now - (answered.get(sender) ?? 0) < 4000 || answered.size >= 64 && !answered.has(sender)) return
      answered.set(sender, now)
      for (let index = 0; index < parts.length && !closed && ready; index++) {
        await transmit({ type: 'route', target: sender, index, total: parts.length, data: parts[index] })
      }
      announce()
      return
    }
    if (body.type === 'route') {
      if (!owner || joined || decoding || body.target !== id || body.index >= body.total) return
      incoming.set(body.index, Uint8Array.from(atob(body.data), ch => ch.charCodeAt(0)))
      if (incoming.size !== body.total) return
      decoding = true
      try {
        const sorted = Array.from({length: body.total}, (_, i) => incoming.get(i)!)
        const trip = await decodeRoute(new Blob(sorted))
        if (closed) return
        incoming.clear()
        joined = true
        hooks.route(trip)
        report('Connected')
        announce()
      } catch {
        if (!closed) hooks.end('Could not verify this route. Ask for a new QR.')
      }
      return
    }
    if (sent <= (latest.get(sender) ?? 0) || latest.size >= 64 && !latest.has(sender)) return
    latest.set(sender, sent)
    if (body.type === 'bye') {
      if (owner) hooks.end('The host ended sharing.')
      else remove(sender)
      return
    }
    const p = body.position
    if (!p || now - p.timestamp >= maxAge || p.timestamp > now+5000 || !inMalaysia(p)) return remove(sender)
    if (peers.size >= 8 && !peers.has(sender)) return
    peers.set(sender, { ...p, id: sender, host: owner })
    hooks.peers([...peers.values()])
  }
  client.on('message', (name, bytes) => {
    if (name !== topic || bytes.length > 47000) return
    try {
      void receive(Uint8Array.from(atob(bytes.toString()), c => c.charCodeAt(0))).catch(() => {})
    } catch { /* Ignore unrelated packets on this public relay. */ }
  })
  client.on('connect', () => {
    if (closed) return
    client.subscribe(topic, (error, granted) => {
      if (closed) return
      if (error || granted?.[0]?.qos === 128) return hooks.end('Drive connection unavailable. Please try again.')
      ready = true
      lastJoin = lastUpdate = 0
      tick()
    })
  })
  function disconnected() {
    ready = false
    if (!closed) report('Reconnecting')
  }
  client.on('close', disconnected)
  client.on('error', disconnected)
  const timer = setInterval(tick, 1000)
  document.addEventListener('visibilitychange', announce)
  signal.addEventListener('abort', () => {
    closed = true
    clearInterval(timer)
    document.removeEventListener('visibilitychange', announce)
    if (ready && client.connected)
      void transmit({ type: 'bye' }).finally(() => client.end())
    else client.end(true)
  }, { once: true })
  return (next: Car | null) => {
    const wasVisible = !!position
    position = next
    if (!next || !wasVisible || Date.now()-lastUpdate >= 1200) announce()
  }
}
