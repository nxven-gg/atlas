import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it, vi } from 'vitest'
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
