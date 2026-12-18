import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { addressQuery, expandAddress, matchAddress } from './addresses'
import { parsePlaces, searchPlaces } from './providers'
import { inMalaysia } from './malaysia'
import { rankResults, searchShops, shopFolder } from './shops'

afterEach(() => vi.unstubAllGlobals())
const kl = {lat:3.1579,lon:101.7117}
const singapore = {lat:1.303,lon:103.85}

function serveDirectory(file:string) {
  if(!file.startsWith(shopFolder)) throw new Error('Expected a local index request')
  return new Response(new Uint8Array(readFileSync('public/'+file.slice(2))))
}
describe('Malaysian business search',()=>{
  it('matches Malaysian address components before distance and keeps numbered streets distinct', () => {
    const near = {...kl, name: '21 Jalan SS 15/40', detail: '47500 Subang Jaya'}
    const street = {...kl, name: 'Jalan SS 15/4', detail: '47500 Subang Jaya'}
    const branch = {...kl, lon: 101.58, name: 'Bakery', detail: '21, Jln SS15/4, 47500 Subang Jaya'}
    const wrong = {...kl, name: '21 Jalan SS 15/4', detail: '46000 Petaling Jaya'}
    const query = 'No. 21, Jalan SS 15/4, 47500 Subang Jaya'
    expect(rankResults(query, [street, near, wrong, branch], kl)[0]).toEqual(branch)
    expect(rankResults('21 Jln SS15/4', [near, branch], kl)[0]).toEqual(branch)
  })

  it('does not prefer a distant listing just because the postcode immediately follows the street', () => {
    const near = { ...kl, name: 'Local', detail: '1 Jalan Bukit Bintang, Kuala Lumpur 55100' }
    const far = { ...kl, lon: 101.6, name: 'Other', detail: '1 Jalan Bukit Bintang, 55100 Kuala Lumpur' }
    expect(rankResults('1 Jln Bukit Bintang 55100', [far, near], kl)[0]).toEqual(near)
  })

  it('keeps the local address ahead of the same street in another city and distinguishes missing numbers', () => {
    const local = { ...kl, name: 'Restaurant', detail: '1, Jalan P. Ramlee, Kuala Lumpur' }
    const distant = { lat: 1.55, lon: 110.35, name: 'Shopping Centre', detail: '1 Jalan P Ramlee, Kuching', building: true }
    expect(rankResults('1 Jln P Ramlee', [distant, local], kl)[0]).toEqual(local)
    expect(matchAddress(addressQuery('1 Jln P Ramlee')!, { ...kl, name: 'Jalan P Ramlee' }).hasNumber).toBe(false)
    expect(expandAddress('No. 12A, Lrg Bkt Jaya, Tmn Indah, PJ')).toBe('12A, Lorong Bukit Jaya, Taman Indah, Petaling Jaya')
  })

  it('finds a real address from a pasted place with no online geocoder or Google key', async () => {
    vi.stubGlobal('fetch', vi.fn(async (file: string) => serveDirectory(file)))
    const results = await searchPlaces('Pavilion Kuala Lumpur\n168, Jln Bukit Bintang\n55100 Kuala Lumpur\nMalaysia\nhttps://maps.app.goo.gl/example', kl)
    expect(results[0]).toMatchObject({ name: 'Pavilion Kuala Lumpur', source: 'Overture' })
    expect(results[0].detail).toContain('168 Jalan Bukit Bintang')
    expect(results[0].detail).toContain('55100')
    expect(results.every(inMalaysia)).toBe(true)
  })

  it('checks both country metadata and the actual boundary',()=>{
    const feature=(code:string,p=kl)=>({properties:{name:'Sample',countrycode:code},geometry:{coordinates:[p.lon,p.lat]}})
    const hits=parsePlaces({features:[feature('SG'),feature('MY',singapore),feature('my'),feature('MY')]})
    expect(hits).toHaveLength(1)
    expect(hits[0]).toMatchObject(kl)
  })
  it('uses MY filters and ignores foreign GPS bias, keeping local matches if Photon fails', async()=>{
    let url: URL | undefined
    vi.stubGlobal('fetch',vi.fn(async (file:string)=>{
      if(file.startsWith(shopFolder))return serveDirectory(file)
      url=new URL(file)
      throw new TypeError('offline')
    }))
    const hits=await searchPlaces('Kedai Runcit Suraya',singapore)
    expect(url?.searchParams.get('countrycode')).toBe('MY')
    expect(url?.searchParams.get('bbox')).toBeTruthy()
    expect(url?.searchParams.has('lon')).toBe(false)
    expect(hits[0]).toMatchObject({name:'Kedai Runcit Suraya',source:'Overture'})
    expect(hits.every(inMalaysia)).toBe(true)
  })
  it('accepts pin coordinates but rejects foreign pins, viewport-only and shortened URLs locally',async()=>{
    const fetch=vi.fn()
    vi.stubGlobal('fetch',fetch)
    for(const value of ['3.1579,101.7117','https://maps.google.com/?q=3.1579%2C101.7117','https://www.google.com/maps/place/A/@1,2,3z/data=!3d3.1579!4d101.7117']){
      expect((await searchPlaces(value))[0]).toMatchObject(kl)
    }
    for(const value of ['1.305,103.8','https://maps.google.com/?q=4.89,114.94','https://maps.app.goo.gl/example','https://www.google.com/maps/@3.1579,101.7117,17z']){
      await expect(searchPlaces(value)).rejects.toThrow()
    }
    expect(fetch).not.toHaveBeenCalled()
  })
  it('loads real index buckets and finds names without their common prefixes', async()=>{
    vi.stubGlobal('fetch',vi.fn(async (file:string)=>serveDirectory(file)))
    const hits=await searchShops('Huiyang Jitra',kl)
    expect(hits.some(p=>p.name.toLowerCase().includes('huiyang'))).toBe(true)
    expect(hits.every(inMalaysia)).toBe(true)
  })
  it('merges colocated duplicates while retaining distant branches and preferring the nearest one',()=>{
    const p={...kl,name:'Local Café'}
    const results=rankResults('local cafe',[{...p,lat:5.4,lon:100.34},{...p,source:'Overture'},p],kl)
    expect(results).toHaveLength(2)
    expect(results[0]).toEqual(p)
  })
})
