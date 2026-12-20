import { lazy, Suspense, useEffect, useState } from 'react'
import { QRCodeSVG } from 'qrcode.react'
import { CarFront, Check, ChevronRight, Copy, MapPinned, Plus, QrCode, ScanLine, UsersRound } from 'lucide-react'
import { duration, formatDistance, type Settings } from '../storage'
import type { Route } from '../types'
import { savedRoutes } from '../ui/Offline'
import { journeyOverview, legs } from '../navigation/itinerary'
import { assertDomesticRoute } from '../navigation/domestic'
import { driveUrl } from './invite'
import type { DriveShare } from './useDrive'

const Scanner = lazy(() => import('./Scanner').then(m => ({ default: m.Scanner })))
type Props = {
  share: DriveShare; route?: Route; alternatives: Route[]; unit: Settings['distanceUnit']; live: boolean; invite?: string
  choose: (route: Route) => void; plan: () => void; close: () => void
}

export default function Share({ share, route, alternatives, unit, live, invite, choose, plan, close }: Props) {
  const { room, status, drivers, error } = share
  const [tab, setTab] = useState<'show'|'scan'|'link'>(invite ? 'link' : 'show')
  const [rows, setRows] = useState<Route[]>([])
  const [message, setMessage] = useState('')
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    if (room || live) return
    savedRoutes().then(list => setRows(list.map(item => item.route)))
      .catch(() => setMessage('Saved routes unavailable. Plan a new drive.'))
  }, [room, live])
  const url = room ? driveUrl(room.invite) : ''
  async function copy() {
    try { await navigator.clipboard.writeText(url); setCopied(true) }
    catch { setMessage('Copy unavailable. Scan the QR instead.') }
  }
  function row(item: Route, kind: 'current'|'saved'|'alternative', index = 0) {
    const trip = journeyOverview(item)
    return <button className="row" key={kind + index}
      onClick={() => {
        try { legs(item).forEach(assertDomesticRoute); choose(item) }
        catch { setMessage('This drive is unavailable. Plan it again.') }
      }}>
      <MapPinned />
      <span>{trip.destination.name}<small>{kind === 'saved' ? 'From ' + trip.origin.name : kind === 'current' ? 'Selected route' : trip.label || 'Alternative'}
        {' · '}{formatDistance(trip.meters, unit)} · {duration(trip.seconds)}</small>
        {trip.via && <small>Via {trip.via}</small>}
      </span><ChevronRight />
    </button>
  }
  const consent = <p className="share-note">Anyone with this QR or link can see the route and each driver’s
    live location during GPS navigation. Share only with people you trust. ATLAS encrypts updates before sending
    them through a public relay. Keep ATLAS open on both phones.</p>
  return <section className="share-panel">
    {invite === '' && <p role="alert">This invitation is invalid or expired. Scan a new QR.</p>}
    {!room && tab !== 'link' && <div className="segments">
      <button aria-pressed={tab === 'show'} onClick={() => setTab('show')}><QrCode /> Show QR</button>
      <button aria-pressed={tab === 'scan'} disabled={live} onClick={() => setTab('scan')}><ScanLine /> Scan QR</button>
    </div>}
    {(error || message) && <p role="alert" className="warning">{error || message}</p>}
    {!room && tab === 'link' && <>
      <h3>Join a shared drive</h3>
      {consent}
      <button className="primary wide" onClick={() => void share.begin(undefined, invite)}>Open shared route</button>
    </>}
    {!room && tab === 'scan' && <>
      <p className="muted">Scan to load the same route. Your position stays private until you start GPS.</p>
      <Suspense fallback={<p>Opening camera…</p>}><Scanner join={code => void share.begin(undefined, code)} /></Suspense>
      {consent}
    </>}
    {!room && tab === 'show' && <>
      <h3>Choose a route</h3>
      {consent}
      {live && <p className="muted">Selecting this route starts live sharing now. End navigation to scan a new drive.</p>}
      {route && row(route, 'current')}
      {!live && route && alternatives.includes(route) && alternatives.map((item, i) =>
        item !== route && row(item, 'alternative', i))}
      {!live && <button className="row link" onClick={plan}><Plus /> Plan a new route</button>}
      {rows.length > 0 && <h3>Saved routes</h3>}
      {rows.map((item, i) => row(item, 'saved', i))}
    </>}
    {room && <>
      <div className="share-status" role="status"><UsersRound size={17} />
        {status}{room.joined && status === 'Connected' && (drivers.length ? ' · ' + drivers.length + (drivers.length === 1 ? ' other car live' : ' other cars live') : ' · Waiting for cars')}
      </div>
      {room.host && <div className="drive-qr">
        <QRCodeSVG value={url} title="ATLAS drive QR" size={224} marginSize={4} level="M" fgColor="#081933" />
        <strong>{route && journeyOverview(route).destination.name}</strong>
        <small>Scan in ATLAS or with your phone camera</small>
        <button className="link" onClick={copy}>{copied ? <Check /> : <Copy />}{copied ? 'Copied' : 'Copy drive link'}</button>
      </div>}
      {!room.joined && <p>Waiting for the host to send the route. Keep both phones online.</p>}
      {drivers.map(driver => <div className="row" key={driver.id}>
        <CarFront /><span>{driver.name}</span><b>{driver.label}</b>
      </div>)}
      {room.joined && <p className="share-note">{live ? 'Live GPS sharing is on.' : 'Starting GPS shares your position.'}
        {' '}Sharing ends when you leave, finish the drive or after 8 hours. Positions are estimates and can lag.</p>}
      {room.joined && <button className="primary wide" onClick={close}>{live ? 'Back to drive' : 'View route'}</button>}
      <button className="stop-sharing" onClick={() => { share.leave(); close() }}>
        {!room.joined ? 'Cancel' : room.host ? 'Stop sharing' : 'Leave shared drive'}
      </button>
    </>}
  </section>
}
