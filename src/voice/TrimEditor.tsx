import { useEffect, useMemo, useRef, useState } from 'react'
import { Play, Square } from 'lucide-react'
import { guidance } from './audio'
import type { Segment } from './library'

interface Props {
  buffer: AudioBuffer
  trim: Segment
  onTrim: (trim: Segment) => void
  volume: number
  onError: (message: string) => void
}

function waveform(buffer: AudioBuffer) {
  const bins = 96
  const amplitudes = Array<number>(bins).fill(0)
  const stride = Math.max(1, Math.floor(buffer.length / (bins * 1000)))
  for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
    const samples = buffer.getChannelData(channel)
    for (let i = 0; i < samples.length; i += stride) {
      const bin = Math.floor((i / samples.length) * bins)
      amplitudes[bin] = Math.max(amplitudes[bin], Math.abs(samples[i]))
    }
  }
  const peak = Math.max(...amplitudes, 0.001)
  return amplitudes.map((value) => Math.max(3, (90 * value) / peak))
}

function seconds(value: number) {
  return Math.round(value * 1000) / 1000
}

export function TrimEditor({ buffer, trim, onTrim, volume, onError }: Props) {
  const bars = useMemo(() => waveform(buffer), [buffer])
  const duration = buffer.duration
  const { start, end } = trim
  const [playing, setPlaying] = useState(false)
  const [cursor, setCursor] = useState(start)
  const frame = useRef(0)

  useEffect(() => {
    setCursor(start)
    return () => {
      cancelAnimationFrame(frame.current)
      guidance.stopPreview()
    }
  }, [start, end, buffer])

  async function play() {
    if (playing) {
      guidance.stopPreview()
      return
    }
    if (!volume) return onError('Increase navigation volume in Settings to preview audio.')
    try {
      const position = await guidance.preview(buffer, start, end, volume, () => {
        cancelAnimationFrame(frame.current)
        setPlaying(false)
        setCursor(start)
      })
      if (!position) return
      setPlaying(true)
      const draw = () => {
        setCursor(position())
        frame.current = requestAnimationFrame(draw)
      }
      draw()
    } catch (error) {
      onError(error instanceof Error ? error.message : 'Could not play this clip.')
    }
  }

  function update(field: 'start' | 'end', value: number) {
    if (!Number.isFinite(value)) return
    const next =
      field === 'start'
        ? Math.max(0, Math.min(value, end - 0.05))
        : Math.min(duration, Math.max(value, start + 0.05))
    onTrim({ ...trim, [field]: next })
  }

  return (
    <div className="vs-trim">
      <div className="vs-waveform">
        <div className="vs-bars" aria-hidden="true">
          {bars.map((height, i) => {
            const time = ((i + 0.5) / bars.length) * duration
            return (
              <i
                key={i}
                style={{ height: height + '%' }}
                className={time >= start && time <= end ? 'vs-audible' : ''}
              />
            )
          })}
        </div>
        <div
          className="vs-boundary"
          style={{ left: (start / duration) * 100 + '%', right: (1 - end / duration) * 100 + '%' }}
        />
        {playing && <i className="vs-cursor" style={{ left: (cursor / duration) * 100 + '%' }} />}
        {(['start', 'end'] as const).map((field) => (
          <input
            key={field}
            type="range"
            className={'vs-grip vs-' + field}
            aria-label={'Trim ' + field}
            min={0}
            max={duration}
            step="0.001"
            value={trim[field]}
            aria-valuetext={seconds(trim[field]) + ' seconds'}
            onChange={(event) => update(field, event.target.valueAsNumber)}
          />
        ))}
      </div>
      <div className="vs-trim-row">
        <button
          className="vs-icon vs-play"
          aria-label={playing ? 'Stop preview' : 'Play selection'}
          onClick={play}
        >
          {playing ? <Square fill="currentColor" size={15} /> : <Play fill="currentColor" size={16} />}
        </button>
        {(['start', 'end'] as const).map((field) => (
          <label key={field}>
            {field === 'start' ? 'Start (s)' : 'End (s)'}
            <input
              key={trim[field]}
              type="number"
              inputMode="decimal"
              min={0}
              max={duration}
              step={0.01}
              defaultValue={seconds(trim[field])}
              onKeyDown={(event) => {
                if (event.key === 'Enter') event.currentTarget.blur()
              }}
              onBlur={(event) => {
                update(field, event.target.valueAsNumber)
                event.target.value = String(seconds(trim[field]))
              }}
            />
          </label>
        ))}
        <output>{(playing ? cursor - start : end - start).toFixed(2)} s</output>
      </div>
    </div>
  )
}
