import type { Point, Road } from '../types'
import { database } from '../storage'

export const folder = 'roads-261219/'
export type Region = { names: string[]; files: Record<string, number> }
export type Directory = Record<string, Region>
export type Street = Road & { rank: number; name: string }
const regionKey = folder + 'area/'
const memory = new Map<string, Promise<Street[]>>()

export function areaOf(p: Point) {
  return Math.floor(p.lon * 2) + '-' + Math.floor(p.lat * 2)
}

export function centerOf(key: string) {
  const [x, y] = key.split('-').map(Number)
  return { lon: x / 2 + 0.25, lat: y / 2 + 0.25 }
}

export async function savedAreas() {
  const db = await database()
  return new Promise<string[]>((resolve, reject) => {
    const request = db.transaction('app').objectStore('app').getAllKeys(IDBKeyRange.bound(regionKey, regionKey + '~'))
    request.onsuccess = () => resolve(request.result.map(key => String(key).slice(regionKey.length)))
    request.onerror = () => reject(request.error)
  })
}

async function readFile(id: string) {
  const db = await database()
  return new Promise<Blob | undefined>((resolve, reject) => {
    const request = db.transaction('app').objectStore('app').get(folder + id)
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

async function getFile(id: string, signal?: AbortSignal) {
  const response = await fetch('./' + folder + id + '.gz', { signal: signal ?? AbortSignal.timeout(10000) })
  if (!response.ok) throw new Error('Road file unavailable')
  const blob = await response.blob()
  const prefix = new Uint8Array(await blob.slice(0, 2).arrayBuffer())
  if (prefix[0] !== 31 && prefix[0] !== 91) throw new Error('Invalid road file')
  return blob
}

// Store the complete pack and its marker together. A dropped connection or
// storage quota failure leaves any previous copy usable.
export async function updateArea(id: string, region: Region, signal?: AbortSignal, progress?: (count: number) => void) {
  const files = Object.keys(region.files)
  const data = new Map<string, Blob>()
  if (signal) {
    for (let i = 0; i < files.length; i += 4) {
      await Promise.all(files.slice(i, i+4).map(async file => {
        const blob = await getFile(file, signal)
        const magic = new Uint8Array(await blob.slice(0, 2).arrayBuffer())
        if (magic[0] === 31 && (magic[1] !== 139 || blob.size !== region.files[file]))
          throw new Error('Incomplete road file')
        data.set(file, blob)
        progress?.(data.size)
      }))
    }
  }
  const db = await database()
  signal?.throwIfAborted()
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction('app', 'readwrite')
    const store = tx.objectStore('app')
    tx.oncomplete = () => resolve()
    tx.onabort = () => reject(tx.error)
    for (const file of files) {
      if (signal) store.put(data.get(file), folder + file)
      else store.delete(folder + file)
    }
    if (signal) store.put(true, regionKey + id)
    else store.delete(regionKey + id)
  })
  memory.clear()
  window.dispatchEvent(new Event('atlas-maps'))
}

async function decode(blob: Blob): Promise<Street[]> {
  const magic = new Uint8Array(await blob.slice(0, 2).arrayBuffer())
  const text = magic[0] === 31
    ? await new Response(blob.stream().pipeThrough(new DecompressionStream('gzip'))).text()
    : await blob.text()
  return text.trim().split('\n').map(line => {
    const [rank, level, name, values]: [number, number, string, number[]] = JSON.parse(line)
    let x = 0, y = 0
    const points: Point[] = []
    for (let i = 0; i < values.length; i += 2) {
      x += values[i]
      y += values[i+1]
      points.push({ lon: x/1e5, lat: y/1e5 })
    }
    return { rank, name, bridge: level > 0, tunnel: level < 0, points }
  })
}

function streets(id: string, online: boolean) {
  const key = (online ? 'live:' : 'saved:') + id
  const cached = memory.get(key)
  if (cached) return cached
  if (memory.size >= 5) memory.delete(memory.keys().next().value!)
  const result = readFile(id).catch(() => undefined).then(async saved => {
    if (saved) return decode(saved)
    if (!online) return []
    return decode(await getFile(id))
  }).catch(() => {
    memory.delete(key)
    return []
  })
  memory.set(key, result)
  return result
}

export async function roadsNear(p: Point, radius: number, online = false) {
  const delta = radius / 109000
  const files: Promise<Street[]>[] = []
  for (let x = Math.floor((p.lon-delta)*10); x <= Math.floor((p.lon+delta)*10); x++) {
    for (let y = Math.floor((p.lat-delta)*10); y <= Math.floor((p.lat+delta)*10); y++)
      files.push(streets(x + '-' + y, online))
  }
  const nearby: Street[] = []
  const seen = new Set<string>()
  for (const list of await Promise.all(files)) for (const road of list) {
    const pts = road.points
    if (!pts.some((q, i) => {
      const prev = pts[i-1] ?? q
      return Math.min(prev.lon, q.lon) <= p.lon+delta && Math.max(prev.lon, q.lon) >= p.lon-delta &&
        Math.min(prev.lat, q.lat) <= p.lat+delta && Math.max(prev.lat, q.lat) >= p.lat-delta
    })) continue
    const key = [pts[0].lat, pts[0].lon, pts.at(-1)!.lat, pts.at(-1)!.lon, pts.length, pts[1].lon, pts[1].lat].join(',')
    if (!seen.has(key)) nearby.push(road)
    seen.add(key)
  }
  return nearby
}
