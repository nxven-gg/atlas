import { useEffect, useRef, useState } from 'react'
import type { ChangeEvent } from 'react'
import {
  AudioLines,
  Check,
  Download,
  FileUp,
  Pencil,
  Play,
  Plus,
  RotateCcw,
  Trash2,
  Upload,
  X,
} from 'lucide-react'
import type { VoiceEvent } from '../types'
import { decode, eventIds, events, guidance } from './audio'
import { recording, references, removeClip, removePreset, save, system, useLibrary } from './library'
import type { Preset, Segment } from './library'
import { clipName, exportPack, importPack, mime, uniqueName } from './pack'
import { TrimEditor } from './TrimEditor'
import './voice.css'

interface Props {
  presetId: string
  volume: number
  onSelect: (id: string) => void
}

type Edit = 'new' | 'rename' | 'delete' | 'remove'
type Editor = { buffer: AudioBuffer; trim: Segment }

export function VoiceStudio({ presetId, volume, onSelect }: Props) {
  const { presets, clips, error } = useLibrary()
  const preset = presets.find((item) => item.id === presetId) ?? system
  const custom = preset.id !== system.id
  const [event, setEvent] = useState<VoiceEvent>('left')
  const [mode, setMode] = useState<Edit | null>(null)
  const [name, setName] = useState('')
  const [editor, setEditor] = useState<Editor | null>(null)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [failure, setFailure] = useState('')
  const audioInput = useRef<HTMLInputElement>(null)
  const packInput = useRef<HTMLInputElement>(null)
  const assigned = preset.cues[event]
  const clip = clips.find((item) => item.id === editor?.trim.clipId)
  const usage = clip && presets.find((item) => references(item, clip.id))

  useEffect(() => {
    let cancelled = false
    setEditor(null)
    if (assigned) {
      setBusy(true)
      recording(assigned.clipId)
        .then(decode)
        .then((buffer) => {
          if (!cancelled) setEditor({ buffer, trim: assigned })
        })
        .catch(() => {
          if (!cancelled) setFailure('Could not load the assigned clip. Replace it or restore system speech.')
        })
        .finally(() => {
          if (!cancelled) setBusy(false)
        })
    }
    return () => {
      cancelled = true
      guidance.stopPreview()
    }
  }, [preset.id, event, assigned?.clipId, assigned?.start, assigned?.end])

  function clearMessages() {
    setNotice('')
    setFailure('')
  }

  async function run(action: () => Promise<void>) {
    if (busy) return
    clearMessages()
    guidance.stopPreview()
    setBusy(true)
    try {
      await action()
      setMode(null)
    } catch (reason) {
      setFailure(
        reason instanceof DOMException && reason.name === 'QuotaExceededError'
          ? 'Storage is full. Remove unused recordings or choose a smaller file.'
          : reason instanceof Error
            ? reason.message
            : 'Unable to save. Check storage permissions.',
      )
    } finally {
      setBusy(false)
    }
  }

  function openMode(next: Edit) {
    clearMessages()
    setName(next === 'rename' ? preset.name : uniqueName('My voice', presets))
    setMode(next)
  }

  function editPreset() {
    run(async () => {
      if (mode === 'delete') {
        await removePreset(preset.id)
        onSelect(system.id)
        setNotice('Preset deleted. Recordings are still in the library.')
      } else if (mode === 'remove' && clip) {
        await removeClip(clip.id)
        setEditor(null)
        setNotice('Recording removed.')
      } else if (mode === 'new' || mode === 'rename') {
        const value = name.trim()
        if (!value) throw new Error('Enter a preset name.')
        const id = mode === 'new' ? crypto.randomUUID() : preset.id
        if (presets.some((item) => item.id !== id && item.name.toLowerCase() === value.toLowerCase())) {
          throw new Error('A preset with that name already exists.')
        }
        await save({ id, name: value, cues: mode === 'new' ? {} : preset.cues })
        onSelect(id)
        setNotice(mode === 'new' ? 'New preset selected.' : 'Preset renamed.')
      }
    })
  }

  function assign(trim?: Segment) {
    run(async () => {
      const next: Preset = custom
        ? { ...preset, cues: { ...preset.cues } }
        : { id: crypto.randomUUID(), name: uniqueName('My voice', presets), cues: {} }
      if (trim) next.cues[event] = trim
      else delete next.cues[event]
      await save(next)
      onSelect(next.id)
      setNotice(
        trim
          ? events[event] + ' saved to ' + next.name + '.'
          : 'System speech restored for ' + events[event] + '.',
      )
    })
  }

  function selectFile(change: ChangeEvent<HTMLInputElement>, pack: boolean) {
    const file = change.target.files?.[0]
    change.target.value = ''
    if (!file) return
    run(async () => {
      if (pack) {
        const imported = await importPack(file, presets, clips)
        onSelect(imported.id)
        setNotice(imported.name + ' imported and selected.')
        return
      }
      mime(file.name)
      const buffer = await decode(file)
      const id = crypto.randomUUID()
      const fileName = clipName(file.name, clips)
      await save(undefined, [{ id, name: fileName, size: file.size, duration: buffer.duration, audio: file }])
      setEditor({ buffer, trim: { clipId: id, start: 0, end: buffer.duration } })
      setNotice('Recording saved on this device. Trim and assign it below.')
    })
  }

  function chooseRecording(id: string) {
    run(async () => {
      const buffer = await decode(await recording(id))
      const trim = assigned?.clipId === id ? assigned : { clipId: id, start: 0, end: buffer.duration }
      setEditor({ buffer, trim })
    })
  }

  function previewSaved() {
    clearMessages()
    if (!volume) return setFailure('Increase navigation volume in Settings to preview audio.')
    if (!assigned) {
      guidance.previewSpeech(event, volume, (message) => {
        if (message) setFailure(message)
      })
      return
    }
    run(async () => {
      const buffer = recording(assigned.clipId).then(decode)
      await guidance.preview(buffer, assigned.start, assigned.end, volume)
    })
  }

  return (
    <div className="vs">
      <input
        ref={packInput}
        type="file"
        hidden
        accept=".json,application/json"
        aria-label="Choose voice pack"
        onChange={(change) => selectFile(change, true)}
      />
      <input
        ref={audioInput}
        type="file"
        hidden
        accept=".wav,.mp3,.mp4,audio/wav,audio/mpeg,audio/mp4,video/mp4"
        aria-label="Choose audio file"
        onChange={(change) => selectFile(change, false)}
      />
      <fieldset disabled={busy} aria-busy={busy}>
        <div className="vs-section">
          <label className="vs-label" htmlFor="vs-preset">
            Voice preset
          </label>
          <div className="vs-row">
            <select
              id="vs-preset"
              value={preset.id}
              onChange={(e) => {
                clearMessages()
                setMode(null)
                onSelect(e.target.value)
              }}
            >
              {presets.map((item) => (
                <option value={item.id} key={item.id}>
                  {item.name}
                </option>
              ))}
            </select>
            <button
              className="vs-icon"
              aria-label="New preset"
              title="New preset"
              onClick={() => openMode('new')}
            >
              <Plus />
            </button>
            {custom && (
              <>
                <button
                  className="vs-icon"
                  aria-label="Rename preset"
                  title="Rename preset"
                  onClick={() => openMode('rename')}
                >
                  <Pencil />
                </button>
                <button
                  className="vs-icon"
                  aria-label="Delete preset"
                  title="Delete preset"
                  onClick={() => openMode('delete')}
                >
                  <Trash2 />
                </button>
              </>
            )}
          </div>
          {mode && mode !== 'remove' && (
            <div className="vs-row vs-form">
              {mode === 'delete' ? (
                <span>Delete {preset.name}?</span>
              ) : (
                <input
                  autoFocus
                  value={name}
                  maxLength={48}
                  aria-label="Preset name"
                  onFocus={(e) => e.target.select()}
                  onChange={(e) => setName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') editPreset()
                  }}
                />
              )}
              <button className={mode === 'delete' ? 'vs-danger' : 'vs-confirm'} onClick={editPreset}>
                {mode === 'delete' ? 'Delete' : 'Save'}
              </button>
              <button className="vs-icon" aria-label="Cancel edit" onClick={() => setMode(null)}>
                <X />
              </button>
            </div>
          )}
          <div className="vs-pack">
            <button onClick={() => packInput.current?.click()}>
              <FileUp />
              Import pack
            </button>
            {custom && (
              <button onClick={() => run(() => exportPack(preset, clips))}>
                <Download />
                Export pack
              </button>
            )}
          </div>
          {custom && (
            <small className="vs-note">Exports include full assigned recordings and trim times.</small>
          )}
        </div>

        <div className="vs-section">
          <div className="vs-heading">
            <label className="vs-label" htmlFor="vs-event">
              Navigation prompt
            </label>
            <span>
              {Object.keys(preset.cues).length} / {eventIds.length} custom
            </span>
          </div>
          <div className="vs-row">
            <select
              id="vs-event"
              value={event}
              onChange={(e) => {
                clearMessages()
                setMode(null)
                setEvent(e.target.value as VoiceEvent)
              }}
            >
              {eventIds.map((id) => (
                <option key={id} value={id}>
                  {events[id]}
                  {preset.cues[id] ? ' •' : ''}
                </option>
              ))}
            </select>
            <button
              className="vs-icon"
              title="Play saved prompt"
              aria-label="Play saved prompt"
              onClick={previewSaved}
            >
              <Play size={15} fill="currentColor" />
            </button>
          </div>
          <div className="vs-heading vs-meta">
            <span>
              {assigned ? clips.find((item) => item.id === assigned.clipId)?.name : 'Uses system speech'}
            </span>
            {assigned && (
              <button onClick={() => assign()}>
                <RotateCcw />
                Use speech
              </button>
            )}
          </div>
        </div>

        <div className="vs-section">
          <label className="vs-label" htmlFor={clips.length ? 'vs-library' : undefined}>
            Recordings
          </label>
          {clips.length > 0 ? (
            <div className="vs-row">
              <select
                id="vs-library"
                value={clip?.id ?? ''}
                onChange={(e) => chooseRecording(e.target.value)}
              >
                <option value="" disabled>
                  Choose a recording
                </option>
                {clips.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </select>
              <button
                className="vs-icon"
                aria-label="Upload audio"
                title="Upload audio"
                onClick={() => audioInput.current?.click()}
              >
                <Upload />
              </button>
              {clip && (
                <button
                  className="vs-icon"
                  aria-label="Remove recording"
                  title="Remove recording"
                  onClick={() => {
                    if (usage) {
                      clearMessages()
                      setFailure(
                        'This clip is used by ' +
                          usage.name +
                          '. Restore system speech for its prompts first.',
                      )
                    } else openMode('remove')
                  }}
                >
                  <Trash2 />
                </button>
              )}
            </div>
          ) : (
            <button
              className="vs-upload"
              aria-label="Upload audio"
              onClick={() => audioInput.current?.click()}
            >
              <AudioLines />
              <span>
                Upload audio<small>MP3, WAV or MP4 · Up to 24 MB</small>
              </span>
              <Upload />
            </button>
          )}
          {mode === 'remove' && clip && (
            <div className="vs-row vs-form">
              <span>Delete {clip.name}?</span>
              <button className="vs-danger" onClick={editPreset}>
                Delete
              </button>
              <button className="vs-icon" aria-label="Cancel edit" onClick={() => setMode(null)}>
                <X />
              </button>
            </div>
          )}
          {editor && (
            <>
              <TrimEditor
                buffer={editor.buffer}
                trim={editor.trim}
                volume={volume}
                onError={setFailure}
                onTrim={(trim) => {
                  clearMessages()
                  setEditor({ ...editor, trim })
                }}
              />
              <button className="vs-assign" onClick={() => assign(editor.trim)}>
                <Check />
                {custom ? 'Assign to ' + events[event] : 'Create preset & assign'}
              </button>
            </>
          )}
        </div>
      </fieldset>
      <div aria-live="polite" className={error || failure ? 'vs-error' : 'vs-status'}>
        {error || failure || (busy ? 'Working…' : notice)}
      </div>
    </div>
  )
}
