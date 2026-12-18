import type { Place } from '../types'

const abbreviations: Record<string, string> = {
  jln: 'Jalan', lrg: 'Lorong', tmn: 'Taman', kg: 'Kampung', kampong: 'Kampung',
  bdr: 'Bandar', psrn: 'Persiaran', sek: 'Seksyen', kl: 'Kuala Lumpur',
  pj: 'Petaling Jaya', jb: 'Johor Bahru', bkt: 'Bukit', sg: 'Sungai',
  btg: 'Batang', bgn: 'Bangunan', penang: 'Pulau Pinang',
}

// Keep slash-separated street numbers intact for the online geocoders.
export function expandAddress(text: string) {
  return text.trim()
    .replace(/\bno\.?\s*(?=\d)/gi, '')
    .replace(/\b[a-z]+\.?(?=\s|,|$)/gi, word => {
      const key = word.toLowerCase().replace(/\.$/, '')
      return Object.hasOwn(abbreviations, key) ? abbreviations[key] : word
    })
    .replace(/\b(ss|usj|pju|pj|u|bk|pjs|puj|tpp|bdr|ks|psn)(?=\d)/gi, '$1 ')
    .replace(/\s+/g, ' ')
}

// Match the first street keyword in tools/build-addresses.py.
const street = /\b(jalan|lorong|persiaran|lebuhraya|lebuh|laluan|lintang|solok|susuran|lengkok|medan|hala|bulatan|leboh|taman|kampung|bandar|seksyen|pangsapuri|kondominium|apartment)\b/
const postcode = /\b\d{5}\b/

function canonical(text: string) {
  return expandAddress(text).toLowerCase().normalize('NFKD')
    .replace(/[\p{M}'’]/gu, '')
    .replace(/\b(?:wilayah persekutuan|malaysia)\b/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
}

export function addressQuery(text: string) {
  if (!text || /https?:|^geo:|^[+-]?\d+\.\d+\s*,/i.test(text)) return
  const query = canonical(text)
  const code = query.match(postcode)?.[0]
  const marker = street.exec(query)
  if (!marker && !code) return
  const before = marker ? query.slice(0, marker.index).trim() : ''
  const number = before.match(/\b(\d{1,4}[a-z]?)$/)?.[1]
  const name = number ? before.slice(0, -number.length).trim() : before
  const road = marker ? query.slice(marker.index).split(' ') : []
  const key = road[1]
  // Preserve all parts of numbered streets, including SS 15/4 vs SS 15/40.
  let end = 2
  while (end < road.length && /^\d+[a-z]?$/.test(road[end]) && road[end] !== code) end++
  const streetName = road.slice(0, end).join(' ')
  // The locality can appear before or after a postcode in different listings.
  const phrase = road.slice(0, Math.max(4, end)).join(' ').split(postcode)[0].trim()
  const words = [...new Set(query.split(' '))]
  return { code, number, key, streetName, phrase, words, name, query }
}

export type AddressQuery = NonNullable<ReturnType<typeof addressQuery>>

export function matchAddress(query: AddressQuery, place: Place) {
  const name = canonical(place.name)
  const detail = canonical(place.detail ?? '')
  const address = ' ' + name + ' ' + detail + ' '
  const tokens = new Set(address.split(' '))
  // Match "12 Jalan" as a sequence. A number in the postcode or street
  // name alone cannot confirm a house number.
  const hasStreet = !!query.key && address.includes(' ' + query.streetName + ' ')
  const hasNumber = hasStreet && !!query.number &&
    address.includes(' ' + query.number + ' ' + query.streetName + ' ')
  const hasCode = !!query.code && tokens.has(query.code)
  const matched = query.words.filter(word => tokens.has(word)).length
  const exact = matched === query.words.length
  let score = matched * 10
  if (hasStreet) score += 25
  if (hasStreet && address.includes(' ' + query.phrase + ' ')) score += 20
  if (hasNumber) score += 35
  if (hasCode) score += 25
  if (exact) score += 30
  // A mall and its tenants often share every address token. Prefer the
  // named place, then a directly addressed building over an internal unit.
  if (name === query.query || name === query.name) score += 40
  if (hasNumber && exact && place.building) score += 10
  return { score, hasStreet, hasNumber, hasCode, exact, matched }
}
