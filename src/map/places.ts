import type { Map as MapLibre } from 'maplibre-gl'

const categories = [
  {
    kind: 'railway',
    color: '#7252db',
    path: 'M6 17 Q4 17 4 14V6Q4 3 8 3H16Q20 3 20 6V14Q20 17 18 17Z M5 11H19M9 14H9.1M15 14H15.1M9 17L6 21M15 17L18 21',
  },
  {
    kind: 'bus',
    color: '#376cd7',
    path: 'M6 18 Q4 18 4 15V6Q4 3 8 3H16Q20 3 20 6V15Q20 18 18 18Z M5 11H19M8 14H8.1M16 14H16.1M7 18V21M17 18V21',
  },
  {
    kind: 'park',
    color: '#11976a',
    path: 'M12 21V15M12 3Q17 3 17 8C22 10 20 17 15 17H9C4 17 2 10 7 8Q7 3 12 3Z',
  },
  { kind: 'attraction', color: '#a642c2', path: 'M12 2L15 9L22 9L17 14L18 21L12 17L6 21L7 14L2 9L9 9Z' },
  { kind: 'museum', color: '#a642c2', path: 'M2 8L12 2L22 8ZM6 11V17M12 11V17M18 11V17M3 21H21' },
  { kind: 'shop', color: '#d04b9a', path: 'M5 8H19L20 20H4ZM9 10V6A3 3 0 0 1 15 6V10' },
  {
    kind: 'lodging',
    color: '#804dd4',
    path: 'M3 5V20M21 20V13Q21 10 18 10H13V16M3 16H21M10 11A2 2 0 1 1 6 11A2 2 0 1 1 10 11',
  },
  { kind: 'hospital', color: '#dd4266', path: 'M9 3H15V9H21V15H15V21H9V15H3V9H9Z' },
  {
    kind: 'restaurant',
    color: '#e77822',
    path: 'M4 3V9Q4 12 7 12Q10 12 10 9V3M7 3V21M19 3Q14 5 14 14H19M19 3V21',
  },
  {
    kind: 'cafe',
    color: '#ae6034',
    path: 'M3 6H16V13Q16 18 11 18H8Q3 18 3 13ZM16 8H18A3 3 0 1 1 18 14H16M4 21H15',
  },
  { kind: 'fuel', color: '#038b9f', path: 'M4 21V4H14V21M3 21H15M4 11H14M14 13H17V17Q20 20 20 16V8L17 5' },
  { kind: 'parking', color: '#2769c4', path: 'M8 21V4H13A5 5 0 1 1 13 14H8' },
]

function badge(color: string, path: string) {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 56
  const ctx = canvas.getContext('2d')!
  ctx.scale(2, 2)
  ctx.fillStyle = color
  ctx.strokeStyle = '#fff'
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.arc(14, 14, 12.5, 0, Math.PI * 2)
  ctx.fill()
  ctx.stroke()
  ctx.translate(5.6, 5.6)
  ctx.scale(0.7, 0.7)
  ctx.lineWidth = 2.5
  ctx.lineJoin = 'round'
  ctx.lineCap = 'round'
  ctx.stroke(new Path2D(path))
  return ctx.getImageData(0, 0, 56, 56)
}

export function addPlaces(map: MapLibre, night: boolean) {
  if (import.meta.env.VITE_MAP_STYLE || !map.getSource('openmaptiles')) return
  for (const { kind, color, path } of categories) {
    map.addImage('atlas-' + kind, badge(color, path), { pixelRatio: 2 })
  }
  const important = ['railway', 'park', 'attraction', 'museum', 'fuel']
  map.addLayer({
    id: 'atlas-places',
    type: 'symbol',
    source: 'openmaptiles',
    'source-layer': 'poi',
    minzoom: 12,
    filter: [
      'all',
      ['has', 'name'],
      ['in', ['get', 'class'], ['literal', categories.map((item) => item.kind)]],
      [
        'any',
        ['in', ['get', 'class'], ['literal', important]],
        ['<=', ['get', 'rank'], ['step', ['zoom'], 0, 14, 1, 15, 12, 16, 34, 17, 1000]],
      ],
    ],
    layout: {
      'icon-image': ['concat', 'atlas-', ['get', 'class']],
      'icon-size': ['interpolate', ['linear'], ['zoom'], 12, 0.68, 15, 1],
      'icon-padding': 21,
      'symbol-sort-key': [
        '+',
        ['case', ['in', ['get', 'class'], ['literal', important]], 0, 20],
        ['get', 'rank'],
      ],
      'text-field': ['coalesce', ['get', 'name_en'], ['get', 'name']],
      'text-font': ['Noto Sans Regular'],
      'text-size': 12.5,
      'text-offset': [0, 1.15],
      'text-anchor': 'top',
      'text-max-width': 10,
      'text-optional': true,
      'text-padding': 6,
    },
    paint: {
      'text-color': night ? '#eef5ff' : '#263e5c',
      'text-halo-color': night ? '#142132' : '#ffffff',
      'text-halo-width': 1.8,
    },
  })
}
