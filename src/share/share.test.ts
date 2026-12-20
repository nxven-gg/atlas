import { describe, expect, it } from 'vitest'
import type { Route } from '../types'
import { cumulativeDistances } from '../navigation/geo'
import { createInvite, readInvite, roomCipher } from './invite'
import { encodeRoute, decodeRoute, packLegs, unpackLegs } from './route'
import { relativeDriver } from './relative'

const points = [{ lat: 3.15, lon: 101.7 }, { lat: 3.152, lon: 101.7 }, { lat: 3.155, lon: 101.7 }]
const distances = cumulativeDistances(points)
const route: Route = {
  points, distances, meters: distances[2], seconds: 70,
  origin: { ...points[0], name: 'Start', device: true, detail: 'private' },
  destination: { ...points[2], name: 'Stop', googlePlaceId: 'private' },
  maneuvers: [
    { at: 240, event: 'keep-left', side: 'left', instruction: 'Keep left.', fork: true },
    { at: distances[2], event: 'arrived', instruction: 'Arrived.' },
  ],
  signals: [230], segments: [{ start: 0, end: distances[2], speedLimit: 80 }],
}
describe('drive invitations', () => {
  it('reads only unexpired invitations for this deployment', () => {
    const site = 'https://example.com/atlas/'
    const invite = createInvite()
    const link = site + '#drive=' + invite
    expect(readInvite(link, site)).toBe(invite)
    expect(readInvite(link, 'https://other.example/atlas/')).toBeUndefined()
    expect(readInvite(link, site + 'other/')).toBeUndefined()
    expect(readInvite(link.replace(/\d{13}$/, '1500000000000'), site)).toBeUndefined()
    expect(readInvite('https://maps.google.com', site)).toBeUndefined()
  })
  it('opens encrypted payloads only for the same invitation', async () => {
    const invite = createInvite()
    const sender = await roomCipher(invite)
    const recipient = await roomCipher(invite)
    const frame = new TextEncoder().encode('synthetic drive data')
    const packet = await sender.seal(frame)
    expect(await recipient.open(packet)).toEqual(frame)
    expect(await sender.seal(frame)).not.toEqual(packet)
    const other = await roomCipher(createInvite())
    await expect(other.open(packet)).rejects.toThrow()
  })
  it('preserves ordered legs, shape and speed limits without device or provider metadata', async () => {
    const other = { ...route, destination: { ...points[2], name: 'Finish' } }
    const bytes = await encodeRoute({ ...route, following: [other] })
    const decoded = await decodeRoute(new Blob([bytes]))
    expect(decoded.points).toEqual(route.points)
    expect(decoded.following?.[0].destination.name).toBe('Finish')
    expect(decoded.maneuvers).toEqual(route.maneuvers)
    expect(decoded.segments).toEqual(route.segments)
    expect(JSON.stringify(decoded)).not.toContain('private')
    expect(decoded.origin.device).toBeUndefined()
  })
  it('rejects invalid instructions, geometry and out-of-country second legs', () => {
    const [part] = packLegs(route)
    expect(() => unpackLegs([{ ...part, maneuvers: [] }])).toThrow()
    expect(() => unpackLegs([{ ...part, points: [points[0]] }])).toThrow()
    expect(() => unpackLegs([part, { ...part, destination: { ...part.destination, lat: 1.29, lon: 103.85 } }])).toThrow()
  })
  it('reports direction along the active road and avoids snapping a distant car onto it', () => {
    const peer = { ...points[1], timestamp: 1, heading: 0, accuracy: 5, host: true, id: 'ab', offRoute: false }
    expect(relativeDriver(peer, route, 140, true, 'km').label).toMatch(/ahead/)
    expect(relativeDriver(peer, route, 400, true, 'km').label).toMatch(/behind/)
    expect(relativeDriver(peer, route, 222, true, 'km').label).toBe('Nearby')
    expect(relativeDriver({ ...peer, lon: 101.706 }, route, 125, true, 'km').at).toBeUndefined()
    expect(relativeDriver({ ...peer, offRoute: true }, route, 125, true, 'km').label).toMatch(/away/)
  })
})
