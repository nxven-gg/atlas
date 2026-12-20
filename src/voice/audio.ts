import type { VoiceEvent } from '../types'
import { lookupPreset, recording, system } from './library'

export const events: Record<VoiceEvent, string> = {
  left: 'Turn left',
  right: 'Turn right',
  'keep-left': 'Keep left',
  'keep-right': 'Keep right',
  straight: 'Continue straight',
  uturn: 'Make a U-turn',
  'enter-highway': 'Enter highway',
  'exit-highway': 'Exit highway',
  'change-lane': 'Change lane',
  junction: 'Approaching junction',
  recalculating: 'Recalculating route',
  approaching: 'Approaching destination',
  arrived: 'Arrived',
}

export const eventIds = Object.keys(events) as VoiceEvent[]
let context: AudioContext | undefined

function audioContext() {
  if (!context || context.state === 'closed') {
    if (!window.AudioContext) throw new Error('This browser cannot edit audio. Try another browser.')
    context = new AudioContext()
  }
  return context
}

export const maxFileBytes = 24 * 1024 * 1024

export async function decode(file: Blob) {
  if (!file.size) throw new Error('The recording is empty.')
  if (file.size > maxFileBytes) throw new Error('Choose a recording under 24 MB.')
  const ctx = audioContext()
  let buffer: AudioBuffer
  try {
    buffer = await ctx.decodeAudioData(await file.arrayBuffer())
  } catch {
    throw new Error(
      'This browser could not decode the audio. For MP4, use a supported audio track or convert to MP3 or WAV.',
    )
  }
  if (buffer.duration < 0.05 || buffer.duration > 300) {
    throw new Error('Choose a recording between 0.05 seconds and 5 minutes.')
  }
  return buffer
}

type Playback = {
  stop: () => void
  volume?: GainNode
}

type VoiceSettings = { presetId: string; volume: number }

class Guidance {
  private settings: VoiceSettings = { presetId: system.id, volume: 0.8 }
  private generation = 0
  private current?: Playback
  private previewing = false

  configure(settings: VoiceSettings) {
    this.settings = settings
    const volume = this.current?.volume
    if (volume) volume.gain.value = settings.volume
    if (settings.volume === 0) this.stop()
  }

  speedChime() {
    const ctx = context
    if (!ctx || ctx.state !== 'running' || !this.settings.volume) return
    const tone = ctx.createOscillator()
    const gain = ctx.createGain()
    const now = ctx.currentTime
    tone.frequency.setValueAtTime(740, now)
    tone.frequency.setValueAtTime(540, now + 0.14)
    gain.gain.setValueAtTime(0, now)
    gain.gain.linearRampToValueAtTime(0.15 * this.settings.volume, now + 0.025)
    gain.gain.linearRampToValueAtTime(0, now + 0.34)
    tone.connect(gain).connect(ctx.destination)
    tone.start(now)
    tone.stop(now + 0.35)
  }

  async unlock() {
    try {
      const ctx = audioContext()
      if (ctx.state !== 'running') await ctx.resume()
    } catch {
      // Speech synthesis can still run without a Web Audio output device.
    }
  }

  stop() {
    this.generation++
    this.previewing = false
    const active = this.current
    this.current = undefined
    active?.stop()
  }

  stopPreview() {
    if (this.previewing) this.stop()
  }

  private speak(text: string, volume: number, done?: (error?: string) => void) {
    if (!window.speechSynthesis || !window.SpeechSynthesisUtterance) {
      done?.('System speech is unavailable in this browser.')
      return
    }
    const utterance = new SpeechSynthesisUtterance(text)
    utterance.volume = volume
    utterance.lang = 'en-GB'
    const finish = (error?: string) => {
      utterance.onend = utterance.onerror = null
      this.current = undefined
      done?.(error)
    }
    utterance.onend = () => finish()
    utterance.onerror = () => finish('System speech could not start. Check installed voices.')
    this.current = {
      stop() {
        finish()
        window.speechSynthesis.cancel()
      },
    }
    window.speechSynthesis.speak(utterance)
  }

  private output(buffer: AudioBuffer, start: number, end: number, volume: number, done?: () => void) {
    const ctx = audioContext()
    if (ctx.state !== 'running') throw new Error('Tap play to enable audio on this device.')
    if (start < 0 || start >= end || start >= buffer.duration) throw new Error('Choose a valid trim range.')
    const source = ctx.createBufferSource()
    const gain = ctx.createGain()
    source.buffer = buffer
    gain.gain.value = volume
    source.connect(gain).connect(ctx.destination)
    const finish = () => {
      source.onended = null
      source.disconnect()
      gain.disconnect()
      this.current = undefined
      done?.()
    }
    this.current = {
      volume: gain,
      stop() {
        source.stop()
        finish()
      },
    }
    source.onended = finish
    source.start(0, start, end - start)
    const started = ctx.currentTime
    return () => Math.min(end, start + ctx.currentTime - started)
  }

  async play(event: VoiceEvent, text = events[event]) {
    this.stop()
    const { presetId, volume } = this.settings
    if (!volume) return
    const generation = this.generation
    if (presetId !== system.id) {
      try {
        const preset = await lookupPreset(presetId)
        const segment = preset.cues[event]
        if (segment && generation === this.generation) {
          const buffer = await decode(await recording(segment.clipId))
          if (generation !== this.generation) return
          this.output(buffer, segment.start, segment.end, this.settings.volume)
          return
        }
      } catch {
        // A missing recording or unsupported codec falls back to speech.
      }
    }
    if (generation === this.generation) this.speak(text || events[event], this.settings.volume)
  }

  previewSpeech(event: VoiceEvent, volume: number, done: (error?: string) => void) {
    this.stop()
    this.previewing = true
    this.speak(events[event], volume, done)
  }

  async preview(
    audio: AudioBuffer | Promise<AudioBuffer>,
    start: number,
    end: number,
    volume: number,
    done?: () => void,
  ) {
    this.stop()
    this.previewing = true
    const generation = this.generation
    const [buffer] = await Promise.all([audio, this.unlock()])
    if (generation !== this.generation) return
    return this.output(buffer, start, end, volume, done)
  }
}

export const guidance = new Guidance()
