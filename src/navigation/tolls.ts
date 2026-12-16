import type { Point, Route, RouteToll } from '../types'
import { distance } from './geo'

type TollPlaza = {
  name: string
  highway: string
  lat: number
  lon: number
  rm: number
  radius?: number
}

// Class 1 passenger car rates (RM) for Malaysian open-system toll plazas and major bridges.
const OPEN_PLAZAS: TollPlaza[] = [
  // KESAS (E5)
  { name: 'Kemuning', highway: 'KESAS', lat: 3.0056, lon: 101.5313, rm: 2.0 },
  { name: 'Sunway', highway: 'KESAS', lat: 3.0637, lon: 101.6095, rm: 2.0 },
  { name: 'Awan Besar West', highway: 'KESAS', lat: 3.0632, lon: 101.6656, rm: 2.0 },
  { name: 'Awan Besar East', highway: 'KESAS', lat: 3.063, lon: 101.6712, rm: 2.0 },

  // LKSA (E13)
  { name: 'Seri Muda', highway: 'LKSA', lat: 3.0332, lon: 101.5356, rm: 1.56 },
  { name: 'Alam Impian', highway: 'LKSA', lat: 3.005, lon: 101.5142, rm: 0.83 },

  // LDP (E11)
  { name: 'Penchala', highway: 'LDP', lat: 3.1669, lon: 101.6164, rm: 2.1 },
  { name: 'Petaling Jaya', highway: 'LDP', lat: 3.0977, lon: 101.6177, rm: 2.1 },
  { name: 'Puchong Barat', highway: 'LDP', lat: 3.0029, lon: 101.6152, rm: 2.1 },
  { name: 'Puchong Selatan', highway: 'LDP', lat: 2.9718, lon: 101.6442, rm: 2.1 },

  // SPRINT (E23)
  { name: 'Damansara', highway: 'SPRINT', lat: 3.1338, lon: 101.6176, rm: 2.0 },
  { name: 'Pantai', highway: 'SPRINT', lat: 3.1243, lon: 101.6531, rm: 2.5 },
  { name: 'Bukit Kiara', highway: 'SPRINT', lat: 3.1536, lon: 101.6378, rm: 3.0 },

  // NPE (E10)
  { name: 'PJS 2', highway: 'NPE', lat: 3.0811, lon: 101.6442, rm: 1.0 },
  { name: 'Pantai Dalam', highway: 'NPE', lat: 3.0956, lon: 101.666, rm: 2.3 },

  // MEX (E20)
  { name: 'Salak Selatan', highway: 'MEX', lat: 3.0858, lon: 101.7003, rm: 2.0 },
  { name: 'Seri Kembangan', highway: 'MEX', lat: 3.0124, lon: 101.6939, rm: 2.2 },
  { name: 'Putrajaya', highway: 'MEX', lat: 2.9486, lon: 101.6815, rm: 3.5 },

  // AKLEH (E12)
  { name: 'Dato Keramat', highway: 'AKLEH', lat: 3.1626, lon: 101.7376, rm: 2.5 },

  // DUKE (E33)
  { name: 'Ayer Panas', highway: 'DUKE', lat: 3.192, lon: 101.7204, rm: 2.5 },
  { name: 'Sentul Pasar', highway: 'DUKE', lat: 3.1997, lon: 101.6933, rm: 2.5 },
  { name: 'Kampung Batu', highway: 'DUKE', lat: 3.2043, lon: 101.6754, rm: 2.5 },

  // DASH (E31)
  { name: 'Denai Alam', highway: 'DASH', lat: 3.1563, lon: 101.5162, rm: 2.3 },
  { name: 'RRIM', highway: 'DASH', lat: 3.1656, lon: 101.5646, rm: 2.3 },
  { name: 'Kota Damansara', highway: 'DASH', lat: 3.1657, lon: 101.5944, rm: 2.3 },

  // SUKE (E19)
  { name: 'Alam Damai', highway: 'SUKE', lat: 3.0638, lon: 101.7453, rm: 2.3 },
  { name: 'Bukit Teratai', highway: 'SUKE', lat: 3.1162, lon: 101.7667, rm: 2.3 },
  { name: 'Ampang SUKE', highway: 'SUKE', lat: 3.1565, lon: 101.7717, rm: 2.3 },

  // SPE (E39)
  { name: 'Chan Sow Lin', highway: 'SPE', lat: 3.1286, lon: 101.7208, rm: 2.3 },
  { name: 'Ampang SPE', highway: 'SPE', lat: 3.158, lon: 101.7485, rm: 2.3 },
  { name: 'Setiawangsa', highway: 'SPE', lat: 3.1846, lon: 101.7421, rm: 2.3 },

  // SILK (E18)
  { name: 'Sungai Balak', highway: 'SILK', lat: 3.0143, lon: 101.7669, rm: 1.8 },
  { name: 'Sungai Long', highway: 'SILK', lat: 3.047, lon: 101.7971, rm: 1.8 },
  { name: 'Sungai Ramal', highway: 'SILK', lat: 2.9896, lon: 101.746, rm: 1.8 },
  { name: 'Bukit Kajang', highway: 'SILK', lat: 2.9905, lon: 101.8005, rm: 1.8 },

  // Grand Saga / Cheras-Kajang (E7)
  { name: 'Batu 9', highway: 'Grand Saga', lat: 3.0628, lon: 101.7689, rm: 1.3 },
  { name: 'Batu 11', highway: 'Grand Saga', lat: 3.0352, lon: 101.7745, rm: 1.3 },

  // SMART Tunnel (E38)
  { name: 'SMART Tunnel', highway: 'SMART', lat: 3.1277, lon: 101.7176, rm: 3.0, radius: 180 },

  // BESRAYA (E9)
  { name: 'Mines Utara', highway: 'BESRAYA', lat: 3.0251, lon: 101.7183, rm: 1.85 },
  { name: 'Mines Selatan', highway: 'BESRAYA', lat: 3.0191, lon: 101.718, rm: 1.85 },
  { name: 'Loke Yew', highway: 'BESRAYA', lat: 3.1303, lon: 101.7136, rm: 1.85 },

  // GCE (E35)
  { name: 'Bukit Jelutong', highway: 'GCE', lat: 3.1055, lon: 101.5313, rm: 1.75 },
  { name: 'Elmina', highway: 'GCE', lat: 3.1753, lon: 101.5194, rm: 1.75 },
  { name: 'Lagong', highway: 'GCE', lat: 3.2498, lon: 101.5301, rm: 1.75 },

  // LATAR (E25)
  { name: 'Ijok', highway: 'LATAR', lat: 3.3144, lon: 101.4191, rm: 2.5 },
  { name: 'Kuang Barat', highway: 'LATAR', lat: 3.261, lon: 101.529, rm: 2.5 },
  { name: 'Kuang Timur', highway: 'LATAR', lat: 3.2579, lon: 101.5529, rm: 2.5 },
  { name: 'Templer', highway: 'LATAR', lat: 3.2747, lon: 101.6223, rm: 2.5 },

  // Karak Highway (E8)
  { name: 'Gombak', highway: 'Karak', lat: 3.2554, lon: 101.7279, rm: 6.0, radius: 180 },
  { name: 'Bentong', highway: 'Karak', lat: 3.4793, lon: 101.9337, rm: 3.5, radius: 180 },

  // Major Bridges
  { name: 'Penang Bridge', highway: 'Penang Bridge', lat: 5.3547, lon: 100.382, rm: 5.74, radius: 260 },
  { name: 'Second Penang Bridge', highway: 'JSAHMS', lat: 5.2525, lon: 100.415, rm: 5.74, radius: 260 },
  { name: 'Senai-Desaru Bridge', highway: 'SDE', lat: 1.5177, lon: 104.017, rm: 4.5, radius: 240 },
]

// Closed-system highways priced per km (Class 1 passenger cars)
const CLOSED_RATES: { pattern: RegExp; label: string; perKm: number; min: number }[] = [
  { pattern: /\b(plus|utara[\s-]selatan|north[\s-]south|nkve|e1|e2)\b/i, label: 'PLUS', perKm: 0.136, min: 1.15 },
  { pattern: /\b(elite|e6)\b/i, label: 'ELITE', perKm: 0.136, min: 1.4 },
  { pattern: /\b(skve|e26)\b/i, label: 'SKVE', perKm: 0.15, min: 1.6 },
  { pattern: /\b(lekas|kajang[\s-]seremban|e21)\b/i, label: 'LEKAS', perKm: 0.165, min: 1.9 },
  { pattern: /\b(lpt|pantai timur|east coast|e8)\b/i, label: 'LPT', perKm: 0.12, min: 1.5 },
  { pattern: /\b(wce|west coast|pantai barat|e32)\b/i, label: 'WCE', perKm: 0.14, min: 1.5 },
  { pattern: /\b(sde|senai[\s-]desaru|e22)\b/i, label: 'SDE', perKm: 0.14, min: 2.0 },
]

const OPEN_HIGHWAY_NAMES = new Set(OPEN_PLAZAS.map((p) => p.highway.toLowerCase()))

function pointNearSegment(p: Point, a: Point, b: Point, maxMeters: number) {
  const latDeg = maxMeters / 111000 + 0.001
  if (
    p.lat < Math.min(a.lat, b.lat) - latDeg ||
    p.lat > Math.max(a.lat, b.lat) + latDeg ||
    p.lon < Math.min(a.lon, b.lon) - latDeg ||
    p.lon > Math.max(a.lon, b.lon) + latDeg
  )
    return false
  const cos = Math.cos((p.lat * Math.PI) / 180)
  const ax = (a.lon - p.lon) * 111320 * cos
  const ay = (a.lat - p.lat) * 111195
  const bx = (b.lon - p.lon) * 111320 * cos
  const by = (b.lat - p.lat) * 111195
  const dx = bx - ax
  const dy = by - ay
  const lenSq = dx * dx + dy * dy
  const t = lenSq > 0 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / lenSq)) : 0
  return Math.hypot(ax + dx * t, ay + dy * t) <= maxMeters
}

function routeHitsPlaza(points: Point[], plaza: TollPlaza) {
  const radius = plaza.radius ?? 140
  for (let i = 1; i < points.length; i++) {
    if (pointNearSegment(plaza, points[i - 1], points[i], radius)) return true
  }
  return points.length === 1 && distance(points[0], plaza) <= radius
}

export function estimateTolls(route: Route): RouteToll {
  let minLat = 90,
    maxLat = -90,
    minLon = 180,
    maxLon = -180
  for (const p of route.points) {
    if (p.lat < minLat) minLat = p.lat
    if (p.lat > maxLat) maxLat = p.lat
    if (p.lon < minLon) minLon = p.lon
    if (p.lon > maxLon) maxLon = p.lon
  }

  const matchedPlazas: TollPlaza[] = []
  for (const plaza of OPEN_PLAZAS) {
    if (
      plaza.lat < minLat - 0.005 ||
      plaza.lat > maxLat + 0.005 ||
      plaza.lon < minLon - 0.005 ||
      plaza.lon > maxLon + 0.005
    )
      continue
    if (routeHitsPlaza(route.points, plaza)) matchedPlazas.push(plaza)
  }

  // Deduplicate twin opposite-direction plazas on the same highway within 800 m (e.g., Awan Besar East/West, Mines Utara/Selatan)
  const uniquePlazas: TollPlaza[] = []
  for (const plaza of matchedPlazas) {
    if (uniquePlazas.some((p) => p.highway === plaza.highway && distance(p, plaza) < 900)) continue
    uniquePlazas.push(plaza)
  }

  let totalRM = uniquePlazas.reduce((sum, p) => sum + p.rm, 0)
  const highways = new Set(uniquePlazas.map((p) => p.highway))
  const plazas = uniquePlazas.map((p) => `${p.name} (${p.highway})`)

  // Measure closed-system toll road distance from Valhalla toll segments (excluding already-matched open highways)
  const tollSegments = (route.segments ?? []).filter((seg) => seg.toll)
  const hasValhallaToll = Boolean(
    route.hasToll || tollSegments.length > 0 || route.maneuvers.some((m) => m.toll),
  )

  let closedMeters = 0
  let closedRate = 0.136
  let closedMin = 1.4
  let exact = uniquePlazas.length > 0

  if (tollSegments.length > 0) {
    for (const seg of tollSegments) {
      const segName = seg.name ?? ''
      // Skip toll segments belonging to an open-system highway whose plaza was already matched
      const coveredByOpen = uniquePlazas.some(
        (p) => segName.toLowerCase().includes(p.highway.toLowerCase()),
      )
      if (coveredByOpen) continue
      const len = Math.max(0, seg.end - seg.start)
      closedMeters += len
      for (const spec of CLOSED_RATES) {
        if (spec.pattern.test(segName)) {
          highways.add(spec.label)
          closedRate = spec.perKm
          closedMin = spec.min
          break
        }
      }
    }
    // If open plazas matched on unnamed segments, avoid charging closed-system fee for tiny toll ramp stubs (< 2.5 km)
    if (closedMeters >= 2500 || (closedMeters >= 400 && uniquePlazas.length === 0)) {
      const closedFee = Math.max(closedMin, (closedMeters / 1000) * closedRate)
      totalRM += closedFee
      exact = false
    }
  } else if (hasValhallaToll && uniquePlazas.length === 0) {
    // Valhalla JSON indicated tolls without edge segments; estimate using route text + length
    const allNames = route.maneuvers.map((m) => m.road ?? m.instruction).join(' ')
    let matchedClosed = false
    for (const spec of CLOSED_RATES) {
      if (spec.pattern.test(allNames)) {
        highways.add(spec.label)
        closedRate = spec.perKm
        closedMin = spec.min
        matchedClosed = true
        break
      }
    }
    // Rough highway share for mixed trips when only route-level has_toll is known
    const highwayKm = Math.max(5, (route.meters / 1000) * (matchedClosed ? 0.72 : 0.55))
    totalRM += Math.max(closedMin, highwayKm * closedRate)
    exact = false
  }

  const hasToll = hasValhallaToll || uniquePlazas.length > 0
  // Guard against false-positive plaza hit on a free service road when Valhalla explicitly has edge data with zero tolls
  if (!hasValhallaToll && route.segments && route.segments.length > 3 && uniquePlazas.length > 0) {
    // Only keep plaza match if a road name matches the highway or route actually runs on a motorway/toll segment
    const roadNames = [
      route.startRoad ?? '',
      ...route.segments.map((s) => s.name ?? ''),
      ...route.maneuvers.map((m) => m.road ?? ''),
    ]
      .join(' ')
      .toLowerCase()
    const confirmed = uniquePlazas.filter(
      (p) =>
        roadNames.includes(p.highway.toLowerCase()) ||
        roadNames.includes(p.name.toLowerCase()) ||
        !OPEN_HIGHWAY_NAMES.has(p.highway.toLowerCase()),
    )
    if (confirmed.length === 0) {
      return { hasToll: false, estimatedRM: 0, exact: true, plazas: [], highways: [] }
    }
    const confirmedRM = confirmed.reduce((sum, p) => sum + p.rm, 0)
    return {
      hasToll: true,
      estimatedRM: Math.round(confirmedRM * 100) / 100,
      exact: true,
      plazas: confirmed.map((p) => `${p.name} (${p.highway})`),
      highways: [...new Set(confirmed.map((p) => p.highway))],
    }
  }

  return {
    hasToll,
    estimatedRM: hasToll ? Math.round(Math.max(0.8, totalRM) * 100) / 100 : 0,
    exact,
    plazas,
    highways: [...highways],
  }
}

export function routeVia(route: Route): string | undefined {
  const byRoad = new Map<string, number>()
  if (route.segments?.length) {
    for (const seg of route.segments) {
      const name = seg.name?.trim()
      if (!name) continue
      byRoad.set(name, (byRoad.get(name) ?? 0) + Math.max(0, seg.end - seg.start))
    }
  }
  if (!byRoad.size) {
    for (let i = 0; i < route.maneuvers.length; i++) {
      const step = route.maneuvers[i]
      const nextAt = route.maneuvers[i + 1]?.at ?? route.meters
      const name = step.road?.trim()
      if (!name || step.event === 'arrived') continue
      byRoad.set(name, (byRoad.get(name) ?? 0) + Math.max(0, nextAt - step.at))
    }
  }
  let best: string | undefined
  let longest = 0
  for (const [name, meters] of byRoad) {
    if (meters > longest) {
      longest = meters
      best = name
    }
  }
  return best
}

export function formatRM(amount: number) {
  return 'RM ' + amount.toFixed(2)
}
