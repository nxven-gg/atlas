import type { Lane, Maneuver, Point, Road, Route } from '../types'
import { cumulativeDistances } from './geo'

type Offset = [number, number]
const center = { lat: 3.141, lon: 101.702 }
const northScale = 111195
const eastScale = northScale * Math.cos((center.lat * Math.PI) / 180)

function point([east, north]: Offset): Point {
  return { lat: center.lat + north / northScale, lon: center.lon + east / eastScale }
}

function samplePath(anchors: Offset[]) {
  const points: Point[] = []
  const indices: number[] = []
  for (let i = 0; i < anchors.length - 1; i++) {
    const p0 = anchors[Math.max(0, i - 1)]
    const p1 = anchors[i]
    const p2 = anchors[i + 1]
    const p3 = anchors[Math.min(anchors.length - 1, i + 2)]
    const samples = Math.ceil(Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) / 6)
    indices.push(points.length)
    for (let j = 0; j < samples; j++) {
      const t = j / samples
      const axis = (k: 0 | 1) =>
        p1[k] +
        0.5 *
          t *
          (p2[k] -
            p0[k] +
            t * (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k] + t * (3 * (p1[k] - p2[k]) + p3[k] - p0[k])))
      points.push(point([axis(0), axis(1)]))
    }
  }
  indices.push(points.length)
  points.push(point(anchors[anchors.length - 1]))
  return { points, indices }
}

const { points, indices } = samplePath([
  [0, 0],
  [2, 36],
  [15, 100],
  [35, 173],
  [66, 243],
  [92, 315],
  [105, 400],
  [100, 500],
  [95, 580],
  [90, 625],
  [72, 658],
  [32, 676],
  [-90, 696],
  [-262, 728],
  [-380, 794],
  [-434, 906],
  [-448, 1040],
  [-430, 1170],
  [-362, 1270],
  [-232, 1300],
  [-60, 1286],
  [100, 1255],
  [260, 1250],
  [375, 1295],
  [470, 1420],
  [532, 1540],
  [562, 1645],
  [566, 1710],
])
const distances = cumulativeDistances(points)
const at = (index: number) => Math.round(distances[indices[index]])
const meters = distances[distances.length - 1]

function lanes(recommended: number, ...arrows: string[]): Lane[] {
  return arrows.map((arrow, index) => ({
    directions: [arrow],
    valid: arrow === arrows[recommended],
    recommended: index === recommended,
  }))
}

const maneuvers: Maneuver[] = [
  {
    at: at(3),
    event: 'keep-right',
    side: 'right',
    road: 'Jalan Tun Razak',
    instruction: 'Keep right onto Jalan Tun Razak',
    lanes: lanes(2, 'slight-left', 'straight', 'straight'),
  },
  {
    at: at(9),
    event: 'exit-highway',
    exit: '12',
    side: 'left',
    road: 'Jalan Ampang',
    instruction: 'Take exit 12 on the left toward Jalan Ampang',
    lanes: lanes(0, 'slight-left', 'straight', 'straight'),
  },
  {
    at: at(13),
    event: 'keep-right',
    side: 'right',
    road: 'City Centre Tunnel',
    instruction: 'Keep right toward City Centre Tunnel',
    lanes: lanes(1, 'slight-left', 'slight-right'),
  },
  {
    at: at(17),
    event: 'right',
    side: 'right',
    road: 'Jalan P. Ramlee',
    instruction: 'Turn right onto Jalan P. Ramlee',
    lanes: lanes(1, 'straight', 'right'),
  },
  {
    at: at(22),
    event: 'keep-left',
    side: 'left',
    road: 'KLCC Park',
    instruction: 'Keep left toward KLCC Park',
    lanes: lanes(0, 'slight-left', 'straight'),
  },
  { at: meters, event: 'arrived', road: 'KLCC Park', instruction: 'You have arrived at KLCC Park' },
]
function road(anchors: Offset[], count: number, options: Partial<Road> = {}): Road {
  return { points: samplePath(anchors).points, lanes: count, ...options }
}

export const demoRoute: Route = {
  origin: { ...points[0], name: 'Bukit Bintang', detail: 'Kuala Lumpur · Sample drive' },
  destination: { ...points[points.length - 1], name: 'KLCC Park', detail: 'Kuala Lumpur · Sample drive' },
  points,
  distances,
  meters,
  seconds: Math.round(meters / 15),
  maneuvers,
  demo: true,
  segments: [
    { start: 0, end: 205, lanes: 3 },
    { start: 205, end: 515, lanes: 3, bridge: true, layer: 1 },
    { start: 515, end: at(9), lanes: 3 },
    { start: at(9), end: at(14), lanes: 2 },
    { start: at(14), end: at(16), lanes: 2, tunnel: true, layer: -1 },
    { start: at(16), end: meters, lanes: 2 },
  ],
  roads: [
    road(
      [
        [35, 173],
        [37, 195],
        [29, 230],
        [-10, 276],
        [-110, 330],
        [-245, 360],
      ],
      1,
    ),
    road(
      [
        [-248, 340],
        [-58, 364],
        [122, 374],
        [310, 371],
      ],
      2,
    ),
    road(
      [
        [90, 625],
        [87, 733],
        [88, 843],
        [92, 991],
      ],
      2,
    ),
    road(
      [
        [-262, 728],
        [-358, 744],
        [-476, 713],
        [-590, 642],
      ],
      1,
    ),
    road(
      [
        [-668, 940],
        [-415, 951],
        [-230, 945],
      ],
      2,
    ),
    road(
      [
        [-430, 1170],
        [-404, 1334],
        [-418, 1553],
      ],
      2,
    ),
    road(
      [
        [260, 1250],
        [391, 1249],
        [469, 1245],
        [600, 1230],
      ],
      2,
    ),
    road(
      [
        [334, 1720],
        [459, 1718],
        [566, 1710],
        [699, 1691],
      ],
      2,
    ),
  ],
}
