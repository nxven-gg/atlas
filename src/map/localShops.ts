import type { Map as MapLibre, GeoJSONSource } from 'maplibre-gl'
import { distance } from '../navigation/geo'
import { inMalaysia } from '../navigation/malaysia'
import { readShop, shopFile, shopFolder, shopWords } from '../navigation/shops'
import type { Point } from '../types'

function icon(kind: string) {
  if (/auto|vehicle/.test(kind)) return 'car'
  if (/cafe|coffee/.test(kind)) return 'cafe'
  if (/restaurant|food_truck|eatery|food_court/.test(kind)) return 'restaurant'
  if (/clinic|pharmacy/.test(kind)) return 'pharmacy'
  if (/convenience|market|food_and_beverage_store/.test(kind)) return 'grocery'
  if (/hotel/.test(kind)) return 'lodging'
  if (/fuel|gas_station/.test(kind)) return 'fuel'
  return 'shop'
}

type Bounds = [number,number,number,number]
let tileBounds: Bounds[] | undefined

export function addShopLayer(map:MapLibre, night:boolean) {
  if(!map.getLayer('atlas-places') || !('DecompressionStream' in globalThis)) return
  const zoom=16
  map.addSource('my-businesses',{type:'geojson',data:{type:'FeatureCollection',features:[]}})
  map.addLayer({
    id:'atlas-businesses',source:'my-businesses',type:'symbol', minzoom:zoom,
    layout: {
      'icon-image':['get','icon'], 'icon-size':0.77,'icon-padding':5,
      'text-field':['get','name'],'text-font':['Noto Sans Regular'],'text-size':12,
      'text-radial-offset':1.1,'text-variable-anchor':['top','bottom','right','left'],
      'text-optional':true, 'text-max-width':11, 'text-padding':3,
    },
    paint:{'text-color':night?'#fff':'#294563','text-halo-color':night?'#122237':'#fff','text-halo-width':1.8},
  })
  let version=0
  async function refresh() {
    const ticket=++version
    if (map.getZoom()<zoom) return
    const area=map.getBounds()
    if (!tileBounds) {
      const response=await fetch(shopFolder+'tiles.json')
      if(!response.ok)return
      tileBounds=await response.json() as Bounds[]
    }
    if(ticket!==version)return
    const files=tileBounds.flatMap(([w,s,e,n],i)=>w<=area.getEast() && e>=area.getWest() && s<=area.getNorth() && n>=area.getSouth() ? [shopFile('area-'+i)]:[])
    const tiles=await Promise.allSettled(files)
    if(ticket!==version)return
    // Do not add a second marker for a nearby branch already named on the base map.
    const known=new Map<string,Point[]>()
    function duplicate(name:string,p:Point){
      const key=shopWords(name).join('')
      const found=known.get(key) ?? []
      if(found.some(place=>distance(place,p)<80)) return true
      found.push(p)
      known.set(key,found)
      return false
    }
    for(const feature of map.querySourceFeatures('openmaptiles',{sourceLayer:'poi'})){
      if(feature.geometry.type!=='Point') continue
      const [lon,lat]=feature.geometry.coordinates
      const name=feature.properties.name_en || feature.properties.name
      if(name) duplicate(String(name),{lon,lat})
    }
    const features:GeoJSON.Feature<GeoJSON.Point>[]=[]
    for(const tile of tiles) {
      if(tile.status!=='fulfilled')continue
      for(const row of tile.value.split('\n')){
        if(!row)continue
        const shop=readShop(row)
        const {lat,lon,name,town,state,category}=shop
        if(!area.contains([lon,lat]) || !inMalaysia(shop) || duplicate(name,shop)) continue
        features.push({type:'Feature',geometry:{type:'Point', coordinates:[lon,lat]},properties:{
          name,icon:'atlas-'+icon(category),detail:[town,state].filter(Boolean).join(', ') || lat.toFixed(5)+', '+lon.toFixed(5),
        }})
      }
    }
    map.getSource<GeoJSONSource>('my-businesses')?.setData({type:'FeatureCollection',features})
  }
  // Keep the base layer interactive when the optional directory is offline.
  const update=()=>void refresh().catch(()=>{})
  map.on('moveend',update)
  map.once('remove',()=>{version++})
  update()
}
