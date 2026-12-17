import { useEffect, useRef, useState } from 'react'
import type { Place, Point } from '../types'
import { googleSelection } from '../navigation/googlePlaces'
import { distance } from '../navigation/geo'
import { formatDistance, type Settings } from '../storage'

let sdk: Promise<void> | undefined
let loadedKey = ''
function loadPlaces(key: string) {
  if (sdk && loadedKey !== key) return Promise.reject(new Error('Reload Atlas to use your updated key.'))
  if (sdk) return sdk
  loadedKey = key
  sdk = new Promise<void>((resolve, reject) => {
    const script = document.createElement('script')
    const url = new URL('https://maps.googleapis.com/maps/api/js')
    url.search = new URLSearchParams({ key, libraries: 'places', region: 'MY', v: 'weekly' }).toString()
    script.src = url.href
    script.async = true
    script.onerror = () => {
      sdk = undefined
      script.remove()
      reject(new Error('Cannot reach Google Maps. Try Atlas search.'))
    }
    script.onload = () => resolve()
    document.head.append(script)
  })
  return sdk
}

type Props = {
  apiKey: string
  query: string
  bias?: Point
  unit: Settings['distanceUnit']
  choose: (place: Place) => void
}

export function GoogleSearch({ apiKey, query, bias, choose, unit }: Props) {
  const host = useRef<HTMLDivElement>(null)
  const [error, setError] = useState('')
  const [selected, select] = useState<Place>()
  const [loading, setLoading] = useState(true)
  const latitude = bias?.lat.toFixed(3), longitude = bias?.lon.toFixed(3)
  useEffect(() => {
    const target = host.current!
    let active = true
    setError('')
    setLoading(true)
    function fail(message: string) {
      if (!active) return
      setError(message)
      setLoading(false)
    }
    const google = window as Window & { gm_authFailure?: () => void }
    const previous = google.gm_authFailure
    let authFailed = false
    google.gm_authFailure = () => {
      authFailed = true
      clearTimeout(timeout)
      fail('Google Maps rejected the key. Check billing, website restrictions and Maps JavaScript API access, then reload Atlas.')
    }
    const timeout = setTimeout(() => fail('Google Maps is taking too long. Check the connection and UI Kit key.'), 12000)
    loadPlaces(apiKey).then(() => {
      if (!active || authFailed) return
      const element = document.createElement(selected ? 'gmp-place-details' : 'gmp-place-search')
      const request = document.createElement(selected ? 'gmp-place-details-place-request' : 'gmp-place-text-search-request')
      if (selected) {
        request.setAttribute('place', selected.googlePlaceId!)
      } else {
        element.setAttribute('selectable', '')
        request.setAttribute('max-result-count', '10')
        request.setAttribute('text-query', query + ' Malaysia')
        if (latitude && longitude) {
          request.setAttribute('location-bias', '25000@'+latitude+','+longitude)
          request.setAttribute('rank-preference', 'distance')
        }
        element.addEventListener('gmp-select', event => {
          if (!active) return
          try {
            select(googleSelection((event as Event & { place: Parameters<typeof googleSelection>[0] }).place, query))
          } catch (error) {
            fail((error as Error).message)
          }
        })
      }
      element.addEventListener('gmp-error', () => {
        clearTimeout(timeout)
        if (!authFailed) fail('Google Maps unavailable. Check billing, Maps JavaScript API and Places UI Kit access.')
      })
      element.addEventListener('gmp-load', () => {
        if (!active || authFailed) return
        clearTimeout(timeout)
        setLoading(false)
        setError('')
        if (!selected && (element as HTMLElement & { places?: unknown[] }).places?.length === 0)
          setError('No Google Maps results. Try adding the town.')
      })
      element.append(request, document.createElement('gmp-place-all-content'))
      target.replaceChildren(element)
    }).catch(error => fail(error.message))
    return () => {
      active = false
      google.gm_authFailure = previous
      clearTimeout(timeout)
      target.replaceChildren()
    }
  }, [apiKey, query, latitude, longitude, selected])
  return (
    <section className="google-results" aria-label="Google Maps places">
      {selected && <div className="google-actions">
        <button className="link" onClick={() => select(undefined)}>Back to results</button>
        <button className="primary" onClick={() => choose(selected)}>
          Use this place {bias && ' · ' + formatDistance(distance(bias, selected), unit)}
        </button>
      </div>}
      {loading && <p role="status">Loading Google Maps…</p>}
      {error && <p className="warning" role="alert">{error}</p>}
      <div ref={host} />
    </section>
  )
}
