import { useEffect, useRef, useState } from 'react'
import {
  AudioLines,
  CarFront,
  Check,
  Clock3,
  ChevronRight,
  Camera,
  Download,
  Layers,
  Moon,
  RotateCcw,
  Sun,
  Upload,
} from 'lucide-react'
import { ThemeManager } from '../world'
import { defaultCamera, type Settings } from '../storage'
import { useVoicePresets, VoiceStudio, guidance } from '../voice'
import type { Screen } from './Panel'
import type { Drive } from './Guidance'

interface Props {
  settings: Settings
  update: (patch: Partial<Settings>) => void
  open: (name: Screen) => void
  screen: Screen
  nav: Drive | null
}
function Slider({
  label,
  min = 0,
  max = 100,
  value,
  unit,
  change,
}: {
  label: string
  min?: number
  max?: number
  value: number
  unit: string
  change: (value: number) => void
}) {
  return (
    <label className="slider">
      <span>
        {label}
        <b>
          {value}
          {unit}
        </b>
      </span>
      <input
        type="range"
        min={min}
        max={max}
        value={value}
        onChange={(e) => change(e.target.valueAsNumber)}
      />
    </label>
  )
}
function Toggle({ label, on, change }: { label: string; on: boolean; change: (value: boolean) => void }) {
  return (
    <label className="row setting">
      {label}
      <input type="checkbox" role="switch" checked={on} onChange={(e) => change(e.target.checked)} />
    </label>
  )
}
type InstallPrompt = Event & { prompt: () => Promise<void> }
let prompt: InstallPrompt | undefined
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault()
  prompt = e as InstallPrompt
})
window.addEventListener('appinstalled', () => {
  prompt = undefined
})
function Install() {
  const [canInstall, setCanInstall] = useState(!!prompt)
  useEffect(() => {
    function update() {
      setCanInstall(!!prompt)
    }
    window.addEventListener('beforeinstallprompt', update)
    return () => window.removeEventListener('beforeinstallprompt', update)
  }, [])
  if (matchMedia('(display-mode: standalone)').matches) return <p>ATLAS is running as an installed app.</p>
  return (
    <>
      {canInstall && (
        <button
          className="primary wide"
          onClick={async () => {
            const request = prompt
            prompt = undefined
            setCanInstall(false)
            await request?.prompt().catch(() => {})
          }}
        >
          Install ATLAS
        </button>
      )}
      <p>On Android (Chrome), installing ATLAS also adds <strong>ATLAS</strong> to your Share menu so you can tap <strong>Share → ATLAS</strong> directly inside Google Maps.</p>
      <p>On iPhone, open ATLAS in Safari and choose Share → Add to Home Screen.</p>
      <p>In Chrome or Edge, choose Install app or Add to Home screen from the browser menu.</p>
      <p className="muted">
        ATLAS stores your saved places, settings and voice packs on this device. Maps, search and new routes
        need a connection.
      </p>
    </>
  )
}

function GoogleKey({ settings, update }: Pick<Props, 'settings' | 'update'>) {
  const file = useRef<HTMLInputElement>(null)
  const [message, notify] = useState('')
  async function importKey(input: HTMLInputElement) {
    const selected = input.files?.[0]
    input.value = ''
    if (!selected) return
    try {
      if (selected.size > 4096) throw new Error()
      const data = JSON.parse(await selected.text())
      const key = typeof data?.googleApiKey === 'string' ? data.googleApiKey.trim() : ''
      if (!/^[A-Za-z0-9_-]{20,128}$/.test(key) || Object.keys(data).length !== 1) throw new Error()
      update({ googleApiKey: key })
      notify('Key imported on this device. Choose Google Maps in search to try it.')
    } catch {
      // A parser error can contain parts of a credential. Never display it.
      notify('Choose atlas-google.json with a single filled googleApiKey field.')
    }
  }
  return (
    <>
      <h3>Google Maps places</h3>
      <div className="place api-key-box">
        <input type="password" aria-label="Google Places API key" autoComplete="off"
          placeholder="Optional Google Maps browser key"
          value={settings.googleApiKey ?? ''}
          onChange={e => {
            notify('')
            update({ googleApiKey: e.target.value.trim() || undefined })
          }}
        />
      </div>
      <input type="file" ref={file} accept=".json,application/json" hidden
        aria-label="Google key file" onChange={e => void importKey(e.currentTarget)} />
      <div className="key-actions">
        <button className="link" onClick={() => file.current?.click()}><Upload size={17} /> Import JSON</button>
        {settings.googleApiKey && <button className="link" onClick={() => {
          update({ googleApiKey: undefined })
          notify('Key removed. Reload to unload Google Maps.')
        }}>Remove key</button>}
      </div>
      {message && <p role="status">{message}</p>}
      <p className="muted">
        Use a Google Maps browser key restricted to {location.origin}/* with billing, Maps JavaScript API
        and Places UI Kit enabled. Google may charge for searches and details. Atlas reads the file locally
        and sends the key to Google when you choose Google Maps. Reload after changing keys.
      </p>
    </>
  )
}

export function Preferences({ settings: s, update, open, screen, nav }: Props) {
  const presets = useVoicePresets()
  const camera = s.camera
  const vehicle = s.vehicle
  const color = (color: string) => update({ vehicle: { ...vehicle, color } })
  const light = (
    <>
    <div className="segments">
      <button aria-pressed={s.autoLight} onClick={() => update({ autoLight: true })}>
        <Clock3 /> Auto
      </button>
      {[false, true].map((n) => (
        <button key={String(n)} aria-pressed={!s.autoLight && s.night === n} onClick={() => update({ autoLight: false, night: n })}>
          {n ? <Moon /> : <Sun />}
          {n ? 'Night' : 'Day'}
        </button>
      ))}
    </div>
    {s.autoLight && <p className="muted">Switches at local sunrise and sunset. Uses Kuala Lumpur until GPS is available.</p>}
    </>
  )
  if (screen === 'Install ATLAS') return <Install />
  if (screen === 'Voice studio')
    return <VoiceStudio presetId={s.voiceId} volume={s.volume} onSelect={(voiceId) => update({ voiceId })} />
  if (screen === 'Themes')
    return (
      <>
        {light}
        <div className="themes">
          {ThemeManager.list.map(({ id, name }) => (
            <button key={id} aria-pressed={s.theme === id} onClick={() => update({ theme: id })}>
              <img src={'./themes/' + id + (s.night ? '' : '-day') + '.webp'} alt="" />
              <span>
                {name}
                {s.theme === id && <Check size={18} />}
              </span>
            </button>
          ))}
        </div>
      </>
    )
  if (screen === 'Vehicle')
    return (
      <>
        <div className="segments vehicle-grid">
          {(
            [
              ['sport', 'Sport coupe'],
              ['sedan', 'Sport sedan'],
              ['suv', 'SUV'],
              ['supercar', 'Supercar'],
            ] as const
          ).map(([model, label]) => (
            <button
              key={model}
              aria-pressed={vehicle.model === model}
              onClick={() => update({ vehicle: { ...vehicle, model } })}
            >
              {label}
            </button>
          ))}
        </div>
        <h3>Paint</h3>
        <div className="swatches">
          {Object.entries({
            Pearl: '#edf4ff',
            Titanium: '#899eb5',
            Obsidian: '#1e2430',
            Cobalt: '#1976ff',
            Crimson: '#e0243c',
            Amber: '#ffb430',
            Emerald: '#1dd69a',
            Violet: '#8d52ff',
          }).map(([name, paint]) => (
            <button
              key={paint}
              aria-label={name}
              aria-pressed={vehicle.color === paint}
              style={{ background: paint }}
              onClick={() => color(paint)}
            />
          ))}
        </div>
        <label className="row setting">
          Custom colour
          <input type="color" value={vehicle.color} onChange={(e) => color(e.target.value)} />
        </label>
      </>
    )
  if (screen === 'Camera')
    return (
      <>
        <div className="segments">
          <button
            aria-pressed={!camera.overhead}
            onClick={() => update({ camera: { ...camera, overhead: false } })}
          >
            Follow
          </button>
          <button
            aria-pressed={camera.overhead}
            onClick={() => update({ camera: { ...camera, overhead: true } })}
          >
            Overhead
          </button>
        </div>
        {!camera.overhead && (
          <Slider
            label="Pitch"
            min={8}
            max={65}
            value={camera.pitch}
            unit="°"
            change={(pitch) => update({ camera: { ...camera, pitch } })}
          />
        )}
        <Slider
          label="Distance"
          min={9}
          max={30}
          value={camera.distance}
          unit=" m"
          change={(distance) => update({ camera: { ...camera, distance } })}
        />
        <Slider
          label="Rotation"
          min={-180}
          max={180}
          value={camera.rotation}
          unit="°"
          change={(rotation) => update({ camera: { ...camera, rotation } })}
        />
        <button className="row link" onClick={() => update({ camera: defaultCamera })}>
          <RotateCcw />
          Reset camera
        </button>
      </>
    )
  if (screen === 'Map credits')
    return (
      <div className="about">
        <p>
          <a href="https://openfreemap.org/" target="_blank" rel="noreferrer">
            OpenFreeMap
          </a>{' '}
          ·{' '}
          <a href="https://openmaptiles.org/" target="_blank" rel="noreferrer">
            © OpenMapTiles
          </a>{' '}
          ·{' '}
          <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">
            © OpenStreetMap contributors
          </a>
        </p>
        <p>
          Business listings from <a href="https://docs.overturemaps.org/guides/places/" target="_blank" rel="noreferrer">Overture Maps</a> · November 2026.
          {' '}<a href="./PLACES-LICENSES.txt" target="_blank" rel="noreferrer">Sources and licences</a>
        </p>
        <p>
          <a href="https://github.com/nxven-gg/atlas/blob/main/src/navigation/malaysia.geojson" target="_blank" rel="noreferrer">Malaysia boundary</a>
          {' '}adapted from OpenStreetMap under the{' '}
          <a href="https://opendatacommons.org/licenses/odbl/1-0/" target="_blank" rel="noreferrer">Open Database License</a>.
        </p>
        <p>
          MapLibre GL JS · Photon by komoot · Routing by Valhalla and FOSSGIS.{' '}
          <a target="_blank" rel="noreferrer" href="https://www.openstreetmap.org/fixthemap">
            Fix the map
          </a>
        </p>
        <p className="muted">
          Road widths, slopes and scenery are approximate. Check signs and traffic conditions.
        </p>
      </div>
    )
  return (
    <>
      {light}
      {(
        [
          ['Themes', Layers],
          ['Vehicle', CarFront],
          ['Camera', Camera],
          ['Voice studio', AudioLines],
        ] as const
      ).map(([name, Icon]) => (
        <button key={name} aria-label={name} className="row" onClick={() => open(name)}>
          <Icon />
          <span>{name}</span>
          <ChevronRight />
        </button>
      ))}
      <button className="row" onClick={() => open('Offline maps')}><Download /><span>Offline maps</span><ChevronRight /></button>
      <button className="row" onClick={() => open('Trip history')}><Clock3 /><span>Trip history</span><ChevronRight /></button>
      <Toggle label="Save trip history on this device" on={s.keepHistory} change={keepHistory => update({ keepHistory })} />
      <h3>Guidance</h3>
      <Toggle label="Speed warnings" on={s.speedWarnings} change={speedWarnings => update({ speedWarnings })} />
      <label className="row setting">
        Voice preset
        <select value={s.voiceId} onChange={(e) => update({ voiceId: e.target.value })}>
          {presets.map((p) => (
            <option value={p.id} key={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </label>
      <Slider
        label="Navigation volume"
        value={Math.round(s.volume * 100)}
        unit="%"
        change={(v) => {
          void guidance.unlock()
          update({ volume: v / 100, muted: !v })
        }}
      />
      <label className="row setting">
        Speed
        <select
          value={s.speedUnit}
          onChange={(e) => update({ speedUnit: e.target.value as Settings['speedUnit'] })}
        >
          <option>km/h</option>
          <option>mph</option>
        </select>
      </label>
      <label className="row setting">
        Distance
        <select
          value={s.distanceUnit}
          onChange={(e) => update({ distanceUnit: e.target.value as Settings['distanceUnit'] })}
        >
          <option value="km">Kilometres</option>
          <option value="mi">Miles</option>
        </select>
      </label>
      <h3>Map and location</h3>
      <Toggle label="Show minimap" on={s.map} change={(map) => update({ map })} />
      <Toggle label="North up" on={s.north} change={(north) => update({ north })} />
      <Toggle
        label="High accuracy GPS"
        on={s.highAccuracy}
        change={(highAccuracy) => update({ highAccuracy })}
      />
      <p className="muted">
        GPS is {nav?.gps ?? 'idle'}
        {nav?.fix ? ' · ±' + Math.round(nav.fix.accuracy) + ' m' : ''}. Accuracy settings apply when you next
        start GPS.
      </p>
      <h3>New routes</h3>
      <Toggle
        label="Avoid tolls"
        on={s.preferences.avoidTolls}
        change={(avoidTolls) => update({ preferences: { ...s.preferences, avoidTolls } })}
      />
      <Toggle
        label="Avoid highways"
        on={s.preferences.avoidHighways}
        change={(avoidHighways) => update({ preferences: { ...s.preferences, avoidHighways } })}
      />
      <p className="muted">These preferences apply when a suitable alternative is available.</p>
      <GoogleKey settings={s} update={update} />
      <button className="row" onClick={() => open('Install ATLAS')}>
        <Download />
        <span>Install ATLAS</span>
        <ChevronRight />
      </button>
      <button className="row link" onClick={() => open('Map credits')}>
        Map credits
      </button>
    </>
  )
}
