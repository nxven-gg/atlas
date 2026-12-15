import { setWorkerUrl, type StyleSpecification } from 'maplibre-gl'
import worker from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
import 'maplibre-gl/dist/maplibre-gl.css'
import './map.css'
import type { Point } from '../types'
import { styleURL, nightStyleURL } from './context'

setWorkerUrl(worker)

export const coords = (p: Point): [number, number] => [p.lon, p.lat]

function localStyle(night: boolean): StyleSpecification {
  return {
    version: 8,
    sources: { city: { type: 'geojson', data: new URL('kl.json', document.baseURI).href } },
    layers: [
      { id: 'land', type: 'background', paint: { 'background-color': night ? '#172232' : '#e9eef3' } },
      {
        id: 'green',
        type: 'fill',
        source: 'city',
        filter: ['==', 'kind', 'green'],
        paint: { 'fill-color': night ? '#183e3a' : '#a3e2bc' },
      },
      {
        id: 'water',
        type: 'fill',
        source: 'city',
        filter: ['==', 'kind', 'water'],
        paint: { 'fill-color': night ? '#134571' : '#83d9f5' },
      },
      {
        id: 'minor',
        type: 'line',
        source: 'city',
        filter: ['==', 'kind', 'minor'],
        paint: { 'line-color': night ? '#344255' : '#fff', 'line-width': 2 },
      },
      {
        id: 'main',
        type: 'line',
        source: 'city',
        filter: ['==', 'kind', 'main'],
        paint: { 'line-color': night ? '#4a5a6b' : '#fff', 'line-width': 5 },
      },
    ],
  }
}

const fillColors: Record<string, string> = {
  water: '#81d6f8',
  park: '#9fe4b8',
  landcover_grass: '#c0eece',
  landcover_wood: '#96dcb3',
  landuse_school: '#f9ecd9',
  landuse_hospital: '#ffe4ea',
  landuse_pitch: '#93ddad',
  building: '#d1dce7',
}

function palette(style: StyleSpecification, home: boolean) {
  style.light = { color: '#ffffff', intensity: 0.34, position: [1.5, 220, 32] }
  if (!home) style.layers = style.layers.filter((layer) => layer.id !== 'building-3d')
  for (const layer of style.layers) {
    if (layer.type === 'background') layer.paint = { 'background-color': '#e9eff5' }
    if (layer.type === 'fill' && fillColors[layer.id]) {
      layer.paint = { 'fill-color': fillColors[layer.id] }
    }
    if (layer.id === 'building' && !home) delete layer.maxzoom
    if (layer.id === 'building-3d' && layer.type === 'fill-extrusion') {
      layer.paint = {
        ...layer.paint,
        'fill-extrusion-color': '#dce6f0',
        'fill-extrusion-opacity': 0.88,
        'fill-extrusion-height': ['*', 0.65, ['get', 'render_height']],
        'fill-extrusion-base': ['*', 0.65, ['get', 'render_min_height']],
      }
    }
    if (layer.type === 'line') {
      let color: string | undefined
      if (layer.id.startsWith('waterway')) color = '#81d6f8'
      if (layer.id.includes('rail')) color = '#afbcd1'
      if (layer.id === 'park_outline') color = '#8cdbac'
      if (layer['source-layer'] === 'transportation' && !layer.id.includes('rail')) {
        if (layer.id.includes('path_pedestrian')) color = '#ccd8e2'
        else if (layer.id.endsWith('casing')) color = '#c1ccdb'
        else if (layer.id.includes('motorway')) color = '#ffcd76'
        else if (layer.id.includes('trunk_primary')) color = '#fff0bf'
      }
      if (color) layer.paint = { ...layer.paint, 'line-color': color }
    }
    if (
      layer.type === 'symbol' &&
      layer.id.includes('shield') &&
      Array.isArray(layer.filter) &&
      layer.filter[0] === 'all'
    ) {
      layer.filter.splice(1, 0, ['has', 'ref_length'])
    }
    if (layer.type === 'symbol' && layer.layout?.['text-field'] && layer.id.startsWith('highway-name')) {
      layer.paint = {
        ...layer.paint,
        'text-color': '#455977',
        'text-halo-color': '#fff',
        'text-halo-width': 1.4,
      }
    }
  }
}

function nightPalette(style: StyleSpecification) {
  const fills: Record<string, string> = {
    water: '#03416a',
    landuse_residential: '#1c2840',
    landcover_wood: '#133f39',
    landuse_park: '#17483f',
    building: '#243550',
  }
  for (const layer of style.layers) {
    if (layer.type === 'background') layer.paint = { 'background-color': '#18253b' }
    if (layer.type === 'fill' && fills[layer.id]) layer.paint = { 'fill-color': fills[layer.id] }
    if (layer.type === 'symbol' && layer.layout?.['text-field']) {
      layer.paint = {
        ...layer.paint,
        'text-color': '#d0dcef',
        'text-halo-color': '#152236',
        'text-halo-width': 1.6,
      }
    }
    if (layer.type === 'line') {
      let color: string | undefined
      if (layer.id === 'waterway') color = '#155689'
      else if (layer.id.endsWith('casing')) color = '#102036'
      else if (layer.id.startsWith('highway_motorway')) color = '#94724d'
      else if (layer.id.startsWith('highway_major')) color = '#556e90'
      else if (layer.id === 'highway_minor') color = '#354e70'
      else if (layer.id.startsWith('railway')) color = '#4f5277'
      if (color) layer.paint = { ...layer.paint, 'line-color': color }
    }
  }
}

export function baseMap(night: boolean, local: boolean, home = false) {
  if (local) return { style: localStyle(night) }
  return {
    style: night ? nightStyleURL : styleURL,
    transformStyle: (_: StyleSpecification | undefined, style: StyleSpecification) => {
      if (import.meta.env.VITE_MAP_STYLE) return style
      if (night) nightPalette(style)
      else palette(style, home)
      if (home) style.layers = style.layers.filter((layer) => !layer.id.startsWith('poi_'))
      return style
    },
  }
}
