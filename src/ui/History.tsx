import { useEffect, useState } from 'react'
import { database, duration, formatDistance, type Settings } from '../storage'
import { formatRM } from '../navigation'
import { delayTime } from '../navigation/slowdown'
import type { TripRecord } from '../navigation/engine'

const key = 'trip-history'

async function history(change?: (rows: TripRecord[]) => TripRecord[]) {
  const db = await database()
  return new Promise<TripRecord[]>((resolve, reject) => {
    const tx = db.transaction('app', change ? 'readwrite' : 'readonly')
    const store = tx.objectStore('app')
    const req = store.get(key)
    let rows: TripRecord[] = []
    req.onsuccess = () => {
      rows = req.result ?? []
      if (change) {
        rows = change(rows)
        store.put(rows, key)
      }
    }
    tx.oncomplete = () => resolve(rows)
    tx.onabort = () => reject(tx.error)
  })
}

export function rememberTrip(record: TripRecord) {
  return history(rows => [record, ...rows].slice(0, 100))
}

export function History({ unit }: { unit: Settings['distanceUnit'] }) {
  const [rows, setRows] = useState<TripRecord[]>([])
  const [confirm, ask] = useState(false)
  const [error, report] = useState(false)
  useEffect(() => { void history().then(setRows).catch(() => report(true)) }, [])
  return <>
    {error && <p className="warning">Trip storage unavailable.</p>}
    {!rows.length && <p className="muted">Drives you finish or end will appear here.</p>}
    {rows.map(row => <article className="history-row" key={row.started}>
      <small>{new Date(row.started).toLocaleString('en-MY')} · {row.completed ? 'Arrived' : 'Ended early'}</small>
      <strong>{row.from} → {row.to}</strong>
      <div>{duration(row.seconds)} · {formatDistance(row.meters, unit)} · {delayTime(row.delay)} lost</div>
      {row.toll != null && <small>Planned tolls ~{formatRM(row.toll)}</small>}
    </article>)}
    {rows.length > 0 && (confirm ? <div className="key-actions">
      <button onClick={() => ask(false)}>Cancel</button>
      <button className="warning" onClick={() => void history(() => []).then(setRows).catch(() => report(true))}>Delete all trips</button>
    </div> : <button className="row link" onClick={() => ask(true)}>Clear history</button>)}
  </>
}
