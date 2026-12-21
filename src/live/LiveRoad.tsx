import { useEffect, useState } from 'react'
import { ArrowUp, ScanLine, Smartphone, Video } from 'lucide-react'
import type { Settings } from '../storage'
import { useProgress } from '../navigation/useProgress'
import { Instruction, type Drive } from '../ui/Guidance'
import { Panel } from '../ui/Panel'
import { approachLanes, reliablePosition, roadCue } from './overlay'
import { RoadPaint } from './RoadPaint'
import { useRoadCamera } from './useRoadCamera'

export function RoadSetup({ nav, start }: { nav: Drive | null; start: () => void }) {
  if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
    return <p role="alert">Open ATLAS over HTTPS in a browser with camera access to use Live Road.</p>
  }
  const moving = (nav?.speed ?? 0) > 1.2
  return <div className="road-setup">
    <div className="mount-tip">
      <Smartphone size={27} />
      <div><strong>Set up while parked</strong>
        <p>Secure your phone in a stand with a clear view ahead. Aim the rear camera straight down the road and keep the horizon near the centre.</p>
      </div>
    </div>
    <p>Keep your eyes on the road and follow posted signs. Experimental arrows and lane highlights can be wrong or disappear.</p>
    <p className="muted">ATLAS processes video on this phone without recording or uploading it.</p>
    {moving && <p role="status" className="warning">Park before starting the camera.</p>}
    <button className="primary wide" disabled={!nav || moving} onClick={start}><Video size={19} /> Start camera</button>
  </div>
}

function LaneGuide({ nav }: { nav: Drive }) {
  const lanes = approachLanes(nav)
  if (!lanes) return null
  const recommended = lanes.some(lane => lane.recommended && lane.valid)
  return <div className="road-lanes">
    <span>{recommended ? 'Suggested lanes' : 'Available lanes'}</span>
    {lanes.map((lane, i) => {
      const active = lane.valid && (!recommended || lane.recommended)
      return <span key={i} className={active ? 'selected' : ''}
        aria-label={'Lane ' + (i + 1) + (active ? ' selected' : '')}>
        {active ? <ArrowUp size={20} strokeWidth={3}
          style={{ transform: nav.next.side ? 'rotate(' + (nav.next.side === 'left' ? -40 : 40) + 'deg)' : undefined }} /> : <i />}
      </span>
    })}
  </div>
}

type Props = {
  nav: Drive
  unit: Settings['distanceUnit']
  online: boolean
  details: () => void
  close: () => void
}

export function LiveRoad({ nav, unit, online, details, close }: Props) {
  const { video, error, ready, road } = useRoadCamera(close, !!approachLanes(nav))
  const progress = useProgress(nav.motion)
  // GPS can go silent without firing an error, even while the camera runs.
  const [, refresh] = useState(0)
  useEffect(() => {
    if (!nav.fixTimestamp) return
    const timeout = setTimeout(() => refresh(n => n + 1), Math.max(0, nav.fixTimestamp + 3001 - Date.now()))
    return () => clearTimeout(timeout)
  }, [nav.fixTimestamp])
  const reliable = reliablePosition(nav, Date.now())
  const cue = reliable && road ? roadCue(nav, road, progress) : undefined
  // A brief gap between dashed stripes should not flash a status message.
  const [searching, setSearching] = useState(false)
  const tracking = !!road
  useEffect(() => {
    if (tracking) {
      setSearching(false)
      return
    }
    const timeout = setTimeout(() => setSearching(true), 1200)
    return () => clearTimeout(timeout)
  }, [tracking])
  const status = !ready ? 'Opening rear camera…'
    : nav.joiningStart ? 'Waiting for the route'
    : !reliable ? 'Checking GPS · Overlay paused'
    : searching ? 'Looking for lane markings' : ''

  return <>
    <video className="road-video" ref={video} autoPlay playsInline muted aria-hidden="true" />
    {road && cue && <RoadPaint road={road} cue={cue} />}
    <div className="next">
      <Instruction nav={nav} unit={unit} details={details} online={online} preview3D={false} />
      {reliable && <LaneGuide nav={nav} />}
    </div>
    {status && !error && <div className="road-status" role="status">
      <ScanLine size={16} /> {status}
    </div>}
    {error && <Panel title="Live Road" close={close}>
      <p role="alert">{error}</p>
      <button className="primary wide" onClick={close}>Back to navigation</button>
    </Panel>}
  </>
}
