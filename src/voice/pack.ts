import type { VoiceEvent } from '../types'
import { decode, eventIds } from './audio'
import { recording, save } from './library'
import type { Clip, Preset, Recording } from './library'

interface Pack {
  format: 'atlas.voice'
  version: 1
  name: string
  cues: Partial<Record<VoiceEvent, { clip: number; start: number; end: number }>>
  clips: { name: string; data: string }[]
}

function readData(blob: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result).split(',')[1])
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(blob)
  })
}

const maxPackBytes = 40 * 1024 * 1024

export async function exportPack(preset: Preset, library: Clip[]) {
  const pack: Pack = { format: 'atlas.voice', version: 1, name: preset.name, clips: [], cues: {} }
  const index = new Map<string, number>()
  let bytes = 0
  for (const event of eventIds) {
    const cue = preset.cues[event]
    if (!cue) continue
    let clip = index.get(cue.clipId)
    if (clip === undefined) {
      const info = library.find((item) => item.id === cue.clipId)
      if (!info) throw new Error('A recording is missing. Reassign the affected prompt and try again.')
      bytes += info.size
      if (bytes > maxPackBytes) throw new Error('This pack exceeds 40 MB. Use smaller recordings to export.')
      clip = pack.clips.length
      index.set(cue.clipId, clip)
      pack.clips.push({ name: info.name, data: await readData(await recording(cue.clipId)) })
    }
    pack.cues[event] = { clip, start: cue.start, end: cue.end }
  }
  const file = new Blob([JSON.stringify(pack)], { type: 'application/json' })
  const anchor = document.createElement('a')
  anchor.href = URL.createObjectURL(file)
  anchor.download = preset.name.replace(/[^\w -]+/g, '_') + '.atlas-voice.json'
  document.body.append(anchor)
  anchor.click()
  anchor.remove()
  window.setTimeout(() => URL.revokeObjectURL(anchor.href), 60_000)
}

function validName(value: unknown, limit: number) {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= limit
}

export function uniqueName(requested: string, items: { name: string }[]) {
  const names = new Set(items.map((item) => item.name.toLowerCase()))
  let name = requested.trim()
  let suffix = 1
  while (names.has(name.toLowerCase())) {
    const tag = ' (' + ++suffix + ')'
    name = requested.trim().slice(0, 48 - tag.length) + tag
  }
  return name
}

export function clipName(filename: string, clips: Clip[]) {
  const title =
    filename
      .replace(/\.[^.]+$/, '')
      .trim()
      .slice(0, 48) || 'Clip'
  const extension = filename.slice(filename.lastIndexOf('.'))
  const names = clips.map((clip) => ({ name: clip.name.replace(/\.[^.]+$/, '') }))
  return uniqueName(title, names) + extension
}

export async function importPack(file: File, presets: Preset[], library: Clip[]): Promise<Preset> {
  if (file.size > 56 * 1024 * 1024) throw new Error('Choose a smaller voice pack.')
  const invalid = new Error('Invalid voice pack. Select an ATLAS voice JSON export.')
  let pack: Pack
  try {
    pack = JSON.parse(await file.text())
  } catch {
    throw invalid
  }
  if (
    pack?.format !== 'atlas.voice' ||
    pack.version !== 1 ||
    !validName(pack.name, 48) ||
    !Array.isArray(pack.clips) ||
    pack.clips.length > eventIds.length ||
    !pack.cues ||
    typeof pack.cues !== 'object' ||
    Array.isArray(pack.cues) ||
    Object.keys(pack.cues).some((event) => !eventIds.includes(event as VoiceEvent))
  )
    throw invalid

  const clips: Recording[] = []
  let total = 0
  for (const entry of pack.clips) {
    if (!validName(entry?.name, 255) || typeof entry.data !== 'string') throw invalid
    const type = mime(entry.name)
    let audio: Blob
    try {
      const bytes = Uint8Array.from(atob(entry.data), (value) => value.charCodeAt(0))
      audio = new Blob([bytes], { type })
    } catch {
      throw invalid
    }
    total += audio.size
    if (total > maxPackBytes) throw new Error('This pack exceeds 40 MB of audio.')
    const buffer = await decode(audio)
    const name = clipName(entry.name, [...library, ...clips])
    clips.push({ id: crypto.randomUUID(), name, audio, duration: buffer.duration, size: audio.size })
  }

  const preset: Preset = { id: crypto.randomUUID(), name: uniqueName(pack.name, presets), cues: {} }
  const used = new Set<number>()
  for (const event of eventIds) {
    const cue = pack.cues[event]
    if (cue === undefined) continue
    if (!cue || !Number.isInteger(cue.clip) || !Number.isFinite(cue.start) || !Number.isFinite(cue.end))
      throw invalid
    const clip = clips[cue.clip]
    if (
      !clip ||
      cue.start < 0 ||
      cue.end > clip.duration + 0.05 ||
      cue.start >= Math.min(cue.end, clip.duration)
    ) {
      throw invalid
    }
    preset.cues[event] = { clipId: clip.id, start: cue.start, end: Math.min(cue.end, clip.duration) }
    used.add(cue.clip)
  }
  if (used.size !== clips.length) throw invalid
  await save(preset, clips)
  return preset
}

export function mime(name: string) {
  if (/\.wav$/i.test(name)) return 'audio/wav'
  if (/\.mp3$/i.test(name)) return 'audio/mpeg'
  if (/\.mp4$/i.test(name)) return 'video/mp4'
  throw new Error('Choose an MP3, WAV or MP4 recording.')
}
