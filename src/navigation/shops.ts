import type { Place, Point } from '../types'
import { addressQuery, matchAddress, type AddressQuery } from './addresses'
import { distance } from './geo'
import { inMalaysia } from './malaysia'

export const shopFolder = './my-202611/'
const cache = new Map<string,Promise<string>>()

// The build script uses the same Unicode normalization and three-character prefix.
export function shopWords(name: string): string[] {
  return name.toLowerCase().normalize('NFKD').replace(/[\p{M}'’]/gu,'').match(/[\p{L}\p{N}]+/gu) ?? []
}

export function shardNumber(word:string) {
  let h=0
  for (const c of Array.from(word).slice(0,3)) h=(h*31+c.codePointAt(0)!)%384
  return h
}

async function loadFile(file:string) {
  const response=await fetch(shopFolder+file+'.gz', {signal:AbortSignal.timeout?.(8000)})
  if (!response.ok) throw new Error('Business directory unavailable.')
  const data = new Uint8Array(await response.arrayBuffer())
  // Static hosts can either serve a gzip file or decode it via Content-Encoding.
  if (data[0]===31 && data[1]===139) {
    const stream=new Blob([data]).stream().pipeThrough(new DecompressionStream('gzip'))
    return new Response(stream).text()
  }
  return new TextDecoder().decode(data)
}

export async function shopFile(file:string) {
  const hit=cache.get(file)
  if(hit) return hit
  if(cache.size>=8) cache.delete(cache.keys().next().value!)
  const pending=loadFile(file).catch(error=>{
    cache.delete(file)
    throw error
  })
  cache.set(file,pending)
  return pending
}

export function readShop(row:string) {
  const [lat,lon,name,town,state,category]=row.split('\t')
  return {lat:Number(lat)/1e5,lon:Number(lon)/1e5,name,town,state,category}
}

const common = new Set(['kedai','runcit','restoran','restaurant','cafe','pasar','mini','shop','warung','klinik','bengkel','sdn','bhd','the','dan'])
function label(category:string) {
  if (/auto|vehicle/.test(category)) return 'Automotive'
  if (/cafe|coffee/.test(category)) return 'Café'
  if (/restaurant|eatery/.test(category)) return 'Restaurant'
  if (/clinic/.test(category)) return 'Clinic'
  if (/beauty/.test(category)) return 'Beauty'
  if (/store|shopping|market/.test(category)) return 'Shop'
  return category?.replaceAll('_',' ').replace(/^./,c=>c.toUpperCase())
}

export async function searchShops(query:string, bias?:Point, signal?:AbortSignal):Promise<Place[]>{
  const words=shopWords(query)
  const keys=words.filter(w=>w.length>=2 && w!=='sdn' && w!=='bhd')
  if (!keys.length) return []
  // One bucket for the distinctive name and at most one for a common prefix.
  const primary=keys.find(k=>k.length>=3 && !common.has(k)) ?? keys[0]
  const wanted=[...new Set([primary,keys[0]].map(shardNumber))]
  const files=await Promise.all(wanted.map(n=>shopFile(String(n))))
  signal?.throwIfAborted()
  let hits:Place[]=[]
  let lastYield=performance.now()
  let rows=0
  for (const file of files) {
    for (const row of file.split('\n')) {
      if(!row) continue
      // A broad query like "kedai" can match thousands of shops. Keep typing
      // responsive and drop obsolete results while the user refines a name.
      if (++rows%400===0 && performance.now()-lastYield>9) {
        await new Promise(resolve=>setTimeout(resolve,0))
        signal?.throwIfAborted()
        lastYield=performance.now()
      }
      const start=row.indexOf('\t',row.indexOf('\t')+1)+1
      const name=row.slice(start,row.indexOf('\t',start))
      const tokens=shopWords(name)
      if(!tokens.some(t=>keys.some(q=>t.startsWith(q))))continue
      const shop=readShop(row)
      const terms=tokens.concat(shopWords(shop.town+' '+shop.state))
      if(!words.every(q=>terms.some(w=>w.startsWith(q))) || !inMalaysia(shop)) continue
      const detail = [...new Set([label(shop.category),shop.town,shop.state].filter(Boolean))].join(' · ')
      hits.push({lat:shop.lat,lon:shop.lon,name,detail,source:'Overture'})
      if (hits.length>=500) hits=rankResults(query,hits,bias,24)
    }
  }
  return rankResults(query,hits,bias,14)
}

// Address files are separate from the name and map indexes. One street key
// and one postcode at most, even for a long pasted business listing.
export async function searchAddresses(query: AddressQuery, bias?: Point, signal?: AbortSignal) {
  const keys = new Set<number>()
  if (query.key) keys.add(shardNumber(query.key))
  if (query.code) keys.add(shardNumber(query.code))
  const files = await Promise.allSettled([...keys].map(key => shopFile('address-' + key)))
  signal?.throwIfAborted()
  let hits: Place[] = []
  let lastYield = performance.now()
  for (const file of files) {
    if (file.status !== 'fulfilled') continue
    const rows = file.value.split('\n')
    for (const [i, row] of rows.entries()) {
      if (!row) continue
      if (i % 200 === 0 && performance.now() - lastYield > 9) {
        await new Promise(resolve => setTimeout(resolve, 0))
        signal?.throwIfAborted()
        lastYield = performance.now()
      }
      const [lat, lon, name, address, code, town, building] = row.split('\t')
      if (query.code && code && code !== query.code) continue
      const area = [code, town].filter(value =>
        value && !address.toLowerCase().includes(value.toLowerCase())).join(' ')
      const place: Place = {
        lat: Number(lat)/1e5, lon: Number(lon)/1e5, name,
        building: building === '1',
        detail: [address, area].filter(Boolean).join(', '), source: 'Overture',
      }
      const match = matchAddress(query, place)
      if (query.key && !match.hasStreet) continue
      if (query.number && !match.hasNumber) continue
      if (query.code && !match.hasCode) continue
      if (!match.exact && match.matched < Math.max(3, query.words.length * 0.65)) continue
      if (!inMalaysia(place)) continue
      hits.push(place)
      if (hits.length >= 300) hits = rankResults(query.query, hits, bias)
    }
  }
  return rankResults(query.query, hits, bias)
}

// Distance breaks ties between matching addresses. Keep nearby category
// and branch searches ordered by distance.
export function rankResults(query:string,results:Place[],bias?:Point,limit=20) {
  const words=shopWords(query)
  const search=words.join(' ')
  const address = addressQuery(query)
  const nearby = categories.some(([pattern]) => pattern.test(search.replace(/ (near me|berdekatan)$/, '')))
  const ranked=results.map((place,index)=>{
    const tokens=shopWords(place.name)
    const name=tokens.join(' ')
    const matches=words.filter(w=>tokens.some(t=>t.startsWith(w))).length
    const meters=bias ? distance(place,bias) : 0
    const lexical=name===search ? 75 : name.startsWith(search) ? 49 : name.includes(search) ? 41 : 0
    const sourceBonus=place.hours ? 10 : place.source ? 0 : 5
    const score=lexical+matches/Math.max(1,words.length)*40+sourceBonus
    let relevance = 0
    if (address) {
      const match = matchAddress(address, place)
      relevance = match.score
      // A local exact match should outrank a building on the same street in another city.
      if (match.exact && bias && !address.code && !address.name && meters < 30000) relevance += 15
    } else if (!nearby && words.length > 1) {
      const all = tokens.concat(shopWords(place.detail ?? ''))
      if (words.every(word => all.some(token => token.startsWith(word)))) relevance = 1
    }
    return {place,score,index,name,meters,relevance}
  }).sort((a,b)=>b.relevance-a.relevance || a.meters-b.meters || b.score-a.score || a.index-b.index)
  const selected:typeof ranked=[]
  for(const hit of ranked) {
    const duplicate = selected.find(s => s.name === hit.name &&
      (!address || s.place.detail === hit.place.detail || distance(s.place, hit.place) < 5) &&
      distance(s.place, hit.place) < 75)
    if(duplicate) {
      if(hit.place.hours && !duplicate.place.hours) duplicate.place={...duplicate.place,hours:hit.place.hours}
      continue
    }
    selected.push(hit)
    if(selected.length===limit)break
  }
  return selected.map(hit=>hit.place)
}

// A nearby category may never appear in the business name, so search the
// existing geographic shards as well as the national name index.
const categories: [RegExp, RegExp][] = [
  [/^(petrol|fuel|gas station|stesen minyak)$/, /gas_station|fuel/],
  [/^(cafe|coffee|kopi)$/, /cafe|coffee/],
  [/^(food|makan|restoran|restaurant|restaurants)$/, /restaurant|eatery|food_court|food_truck/],
  [/^(klinik|clinic|doctor)$/, /clinic|doctor/],
  [/^(pharmacy|farmasi)$/, /pharmacy/],
  [/^(hotel|hotels)$/, /hotel/],
  [/^(groceries|supermarket|pasar raya)$/, /grocery|supermarket/],
  [/^(atm|bank)$/, /atm|bank/],
]
type Bounds = [number,number,number,number]
let areas: Bounds[] | undefined

export async function nearbyShops(query: string, bias?: Point, signal?: AbortSignal) {
  const text = shopWords(query).join(' ').replace(/ (near me|berdekatan)$/, '')
  const match = categories.find(([pattern]) => pattern.test(text))
  if (!bias || !match) return []
  if (!areas) {
    const response = await fetch(shopFolder+'tiles.json', {signal})
    if (!response.ok) return []
    areas = await response.json() as Bounds[]
  }
  const tiles = areas.map(([w,s,e,n],index) => ({
    index, meters:distance(bias,{lat:Math.max(s,Math.min(n,bias.lat)),lon:Math.max(w,Math.min(e,bias.lon))}),
  })).filter(item => item.meters < 15000).sort((a,b) => a.meters-b.meters).slice(0,5)
  const files = await Promise.allSettled(tiles.map(tile => shopFile('area-'+tile.index)))
  const hits:Place[] = []
  for (const file of files) {
    signal?.throwIfAborted()
    if (file.status !== 'fulfilled') continue
    for (const row of file.value.split('\n')) {
      if (!match[1].test(row.slice(row.lastIndexOf('\t')+1))) continue
      const {lat,lon,name,town,state,category} = readShop(row)
      if (distance(bias,{lat,lon}) > 15000 || !inMalaysia({lat,lon})) continue
      hits.push({lat,lon,name,source:'Overture',detail:[label(category),town,state].filter(Boolean).join(' · ')})
    }
  }
  return rankResults(query,hits,bias)
}
