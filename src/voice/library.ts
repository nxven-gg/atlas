import { useEffect, useSyncExternalStore } from 'react'
import type { VoiceEvent } from '../types'

export interface Segment {
  clipId: string
  start: number
  end: number
}

export interface Preset {
  id: string
  name: string
  cues: Partial<Record<VoiceEvent, Segment>>
}

export interface Clip {
  id: string
  name: string
  duration: number
  size: number
}

export interface Recording extends Clip {
  audio: Blob
}

export const system: Preset = { id: 'default', name: 'System voice', cues: {} }

type Library = { presets: Preset[]; clips: Clip[]; error?: string }
let snapshot: Library = { presets: [system], clips: [] }
const listeners = new Set<() => void>()
let connection: Promise<IDBDatabase> | undefined
let load: Promise<void> | undefined

function database() {
  if (!connection) {
    connection = new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('atlas-voice-library', 1)
      request.onupgradeneeded = () => {
        const db = request.result
        db.createObjectStore('presets', { keyPath: 'id' })
        db.createObjectStore('clips', { keyPath: 'id' })
        db.createObjectStore('audio')
      }
      request.onerror = () => reject(request.error)
      request.onsuccess = () => {
        const db = request.result
        db.onversionchange = () => {
          db.close()
          connection = undefined
        }
        resolve(db)
      }
    })
  }
  return connection
}

function read<T>(request: IDBRequest<T>) {
  return new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

function notify(value: Library) {
  snapshot = value
  listeners.forEach((listener) => listener())
}

async function refresh() {
  const db = await database()
  const tx = db.transaction(['presets', 'clips'])
  const [presets, clips] = await Promise.all([
    read<Preset[]>(tx.objectStore('presets').getAll()),
    read<Clip[]>(tx.objectStore('clips').getAll()),
  ])
  const alphabetical = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name)
  notify({ presets: [system, ...presets.sort(alphabetical)], clips: clips.sort(alphabetical) })
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function useLibrary() {
  const library = useSyncExternalStore(subscribe, () => snapshot)
  useEffect(() => {
    load ??= refresh().catch(() => {
      notify({
        ...snapshot,
        error: 'Enable browser storage to save voices. System speech is still available.',
      })
    })
  }, [])
  return library
}

export function useVoicePresets() {
  return useLibrary().presets
}

export async function lookupPreset(id: string): Promise<Preset> {
  if (id === system.id) return system
  const db = await database()
  return (await read<Preset | undefined>(db.transaction('presets').objectStore('presets').get(id))) ?? system
}

export async function recording(id: string): Promise<Blob> {
  const db = await database()
  const blob = await read<Blob | undefined>(db.transaction('audio').objectStore('audio').get(id))
  if (!blob) throw new Error('Recording unavailable. Import this clip again.')
  return blob
}

async function edit(change: (tx: IDBTransaction) => void) {
  const db = await database()
  const tx = db.transaction(['presets', 'clips', 'audio'], 'readwrite')
  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve()
    tx.onabort = () => reject(tx.error ?? new Error('Could not update the voice library.'))
    try {
      change(tx)
    } catch (error) {
      tx.abort()
      reject(error)
    }
  })
  await refresh()
}

export function save(preset?: Preset, recordings: Recording[] = []) {
  return edit((tx) => {
    for (const { audio, ...info } of recordings) {
      tx.objectStore('clips').add(info)
      tx.objectStore('audio').add(audio, info.id)
    }
    if (preset) tx.objectStore('presets').put(preset)
  })
}

export function removePreset(id: string) {
  return edit((tx) => tx.objectStore('presets').delete(id))
}

export function references(preset: Preset, clipId: string) {
  return Object.values(preset.cues).some((cue) => cue?.clipId === clipId)
}

export function removeClip(id: string) {
  return edit((tx) => {
    const presets = tx.objectStore('presets').getAll()
    presets.onsuccess = () => {
      if (presets.result.some((preset) => references(preset, id))) {
        tx.abort()
        return
      }
      tx.objectStore('clips').delete(id)
      tx.objectStore('audio').delete(id)
    }
  })
}
