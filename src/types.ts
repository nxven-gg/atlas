export type Point = { lat: number; lon: number }
export type Place = Point & {
  name: string
  detail?: string
  building?: boolean
  hours?: string
  googlePlaceId?: string
  device?: boolean
  source?: 'Overture' | 'Pin' | 'Google' | 'OSM'
}
export type VoiceEvent =
  | 'left'
  | 'right'
  | 'keep-left'
  | 'keep-right'
  | 'straight'
  | 'uturn'
  | 'enter-highway'
  | 'exit-highway'
  | 'change-lane'
  | 'junction'
  | 'recalculating'
  | 'approaching'
  | 'arrived'
export type Theme = 'realistic' | 'voxel' | 'cyberpunk' | 'cinematic' | 'low-poly'
export type Camera = { pitch: number; distance: number; rotation: number; overhead: boolean }
export type Vehicle = { color: string; model: 'sport' | 'sedan' | 'suv' | 'supercar' }
export type Lane = { directions: string[]; valid: boolean; recommended: boolean }
export type Maneuver = {
  at: number
  instruction: string
  road?: string
  roundaboutExit?: number
  roundabout?: 'enter' | 'exit'
  event: VoiceEvent
  lanes?: Lane[]
  laneStart?: number
  lanePreviewStart?: number
  exit?: string
  fork?: boolean
  side?: 'left' | 'right'
  toll?: boolean
}
export type Road = {
  points: Point[]
  lanes?: number
  width?: number
  bridge?: boolean
  tunnel?: boolean
  layer?: number
}
export type RoadSegment = {
  start: number
  end: number
  name?: string
  speedLimit?: number
  lanes?: number
  width?: number
  bridge?: boolean
  tunnel?: boolean
  toll?: boolean
  layer?: number
}
export type RouteToll = {
  hasToll: boolean
  estimatedRM: number
  exact: boolean
  plazas: string[]
  highways: string[]
}
export type Route = {
  following?: Route[]
  points: Point[]
  distances: number[]
  times?: number[]
  meters: number
  seconds: number
  maneuvers: Maneuver[]
  origin: Place
  countries?: string[]
  crossesBorder?: boolean
  startRoad?: string
  destination: Place
  roads?: Road[]
  /** Other roads at route nodes, with outbound geometry headings in degrees. */
  junctions?: { at: number; headings: number[] }[]
  segments?: RoadSegment[]
  /** Mapped traffic signals in metres along the route, without phase information. */
  signals?: number[]
  hasToll?: boolean
  toll?: RouteToll
  label?: string
  via?: string
}
export type RoutePreferences = { avoidTolls: boolean; avoidHighways: boolean }
