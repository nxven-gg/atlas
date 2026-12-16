import {
  LngLat,
  type JumpToOptions,
  type Map as MapLibre,
  type TransformConstrainFunction,
} from 'maplibre-gl'
import { malaysiaBounds, malaysiaGeoJSON } from '../navigation/malaysia'

// Constrain the camera centre, not the entire viewport. A strict maxBounds can
// push an endpoint behind the trip sheet when a long route ends near the border.
export function malaysiaCamera(fit?: JumpToOptions): TransformConstrainFunction {
  const [west, south, east, north] = malaysiaBounds
  const routeCenter = fit?.center && LngLat.convert(fit.center)
  return (point, zoom) => {
    const minimumZoom = Math.max(4.6, Math.log2((innerWidth * 360) / (512 * (east - west))))
    const allowFit = routeCenter && fit?.zoom != null && zoom <= fit.zoom + 0.01
    return {
      center: new LngLat(
        Math.max(west, Math.min(east, point.lng)),
        Math.max(
          allowFit ? Math.min(south, routeCenter.lat) : south,
          Math.min(allowFit ? Math.max(north, routeCenter.lat) : north, point.lat),
        ),
      ),
      zoom: Math.max(Math.min(minimumZoom, fit?.zoom ?? minimumZoom), Math.min(20, zoom)),
    }
  }
}

// The source covers the world. Mask it once per tile, instead of doing a full
// country polygon test for every label in a dense city. Draw trip lines above it.
export function showCoverage(map: MapLibre, night: boolean) {
  map.addSource('atlas-coverage', {
    type: 'geojson',
    data: {
      type: 'Polygon',
      coordinates: [
        [
          [-180, -85],
          [180, -85],
          [180, 85],
          [-180, 85],
          [-180, -85],
        ],
        ...malaysiaGeoJSON.coordinates.map(([ring]) => [...ring].reverse()),
      ],
    },
  })
  map.addLayer({
    id: 'atlas-outside',
    type: 'fill',
    source: 'atlas-coverage',
    paint: {
      'fill-color': night ? '#18253b' : '#dbe7f3',
      'fill-opacity': 0.98,
    },
  })
}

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
  { kind: 'grocery', color: '#15976d', path: 'M2 4H5L8 15H18L21 7H6M9 19H9.1M17 19H17.1' },
  { kind: 'bank', color: '#2584b8', path: 'M2 9L12 3L22 9H2M6 12V17M12 12V17M18 12V17M3 20H21' },
  { kind: 'office', color: '#597794', path: 'M3 7H21V20H3ZM8 7V4H16V7M3 12H21M12 12V14' },
  {
    kind: 'car',
    color: '#4378c5',
    path: 'M3 12L6 5H18L21 12V18H3ZM3 12H21M7 15H7.1M17 15H17.1M5 18V20M19 18V20',
  },
  {
    kind: 'bakery',
    color: '#b9742e',
    path: 'M5 20V13C-1 10 4 3 9 5Q12 2 15 5C20 3 25 10 19 13V20ZM10 9L12 12M14 8L16 11',
  },
  { kind: 'pharmacy', color: '#088c85', path: 'M9 3H15V9H21V15H15V21H9V15H3V9H9Z' },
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

// OpenMapTiles groups some businesses separately from shop and restaurant.
const aliases: Record<string, string> = {
  clothing_store: 'shop',
  hairdresser: 'shop',
  laundry: 'shop',
  music: 'shop',
  bicycle: 'shop',
  butcher: 'grocery',
  alcohol_shop: 'grocery',
  greengrocer: 'grocery',
  supermarket: 'grocery',
  fast_food: 'restaurant',
  food_court: 'restaurant',
  bar: 'restaurant',
  beer: 'restaurant',
  ice_cream: 'cafe',
  atm: 'bank',
  dentist: 'hospital',
  doctors: 'hospital',
  veterinary: 'hospital',
  cinema: 'attraction',
  theatre: 'attraction',
  art_gallery: 'museum',
  library: 'museum',
  zoo: 'attraction',
  theme_park: 'attraction',
  sports_centre: 'attraction',
  college: 'office',
  school: 'office',
  post: 'office',
  car_rental: 'car',
}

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
  const classes = [...categories.map((item) => item.kind), ...Object.keys(aliases)]
  map.addLayer({
    id: 'atlas-places',
    type: 'symbol',
    source: 'openmaptiles',
    'source-layer': 'poi',
    minzoom: 12,
    filter: [
      'all',
      ['any', ['has', 'name'], ['has', 'name_en'], ['has', 'name:ms']],
      ['in', ['get', 'class'], ['literal', classes]],
      [
        'any',
        ['in', ['get', 'class'], ['literal', important]],
        ['>=', ['zoom'], 16],
        ['<=', ['coalesce', ['get', 'rank'], 50], ['step', ['zoom'], 0, 14, 8, 15, 140]],
      ],
    ],
    layout: {
      'icon-image': [
        'concat',
        'atlas-',
        ['coalesce', ['get', ['get', 'class'], ['literal', aliases]], ['get', 'class']],
      ],
      'icon-size': ['interpolate', ['linear'], ['zoom'], 12, 0.67, 15, 0.8, 18, 0.95],
      'icon-padding': ['interpolate', ['linear'], ['zoom'], 13, 18, 15, 10, 17, 5, 19, 3],
      'symbol-sort-key': [
        '+',
        ['case', ['in', ['get', 'class'], ['literal', important]], 0, 20],
        ['coalesce', ['get', 'rank'], 50],
      ],
      'text-field': ['coalesce', ['get', 'name_en'], ['get', 'name'], ['get', 'name:ms']],
      'text-font': ['Noto Sans Regular'],
      'text-size': ['interpolate', ['linear'], ['zoom'], 14, 12, 18, 13.5],
      'text-radial-offset': 1.12,
      'text-variable-anchor': ['top', 'bottom', 'left', 'right'],
      'text-max-width': 10,
      'text-optional': true,
      'text-padding': 3,
    },
    paint: {
      'text-color': night ? '#eef5ff' : '#263e5c',
      'text-halo-color': night ? '#142132' : '#ffffff',
      'text-halo-width': 1.8,
    },
  })
}
