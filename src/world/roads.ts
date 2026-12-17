import * as T from 'three'
import type { Maneuver, Road, Route } from '../types'
import type { Point } from './geometry'
import type { Look } from './themes'
import type { CrossSection } from './path'
import { RoadPath, level, offset, roadSize, toLocal } from './path'
import { canvasMap, Instances, random, Surface } from './geometry'

function paving(theme: Look) {
  const size = theme.voxel ? 32 : 256
  const rng = random(120)
  const texture = canvasMap(size, size, (ctx) => {
    const image = ctx.createImageData(size, size)
    for (let y = 0; y < size; y++)
      for (let x = 0; x < size; x++) {
        const grain = (rng() - 0.45) * (theme.daylight ? 8 : theme.low ? 0 : theme.voxel ? 22 : 48)
        const u = x / size
        const tracks = theme.detailed && !theme.daylight ? 15 * Math.cos((u - 0.25) * 4 * Math.PI) : 0
        const value = 223 + grain + tracks
        const i = 4 * (y * size + x)
        image.data[i] = image.data[i + 1] = image.data[i + 2] = value
        image.data[i + 3] = 255
      }
    ctx.putImageData(image, 0, 0)
  })
  if (theme.voxel) texture.magFilter = T.NearestFilter
  return texture
}

function ribbonMap(theme: Look) {
  return canvasMap(128, 512, (ctx) => {
    const gradient = ctx.createLinearGradient(0, 0, 128, 0)
    const rim = theme.daylight ? '#0034ba' : '#0d46ca'
    gradient.addColorStop(0, rim)
    gradient.addColorStop(0.038, rim)
    gradient.addColorStop(0.043, theme.glow)
    gradient.addColorStop(0.065, theme.glow)
    gradient.addColorStop(0.073, theme.ribbon)
    gradient.addColorStop(0.5, theme.core)
    gradient.addColorStop(0.927, theme.ribbon)
    gradient.addColorStop(0.935, theme.glow)
    gradient.addColorStop(0.957, theme.glow)
    gradient.addColorStop(0.962, rim)
    gradient.addColorStop(1, rim)
    ctx.fillStyle = gradient
    ctx.fillRect(0, 0, 128, 512)
    ctx.beginPath()
    ctx.lineJoin = 'round'
    ctx.lineCap = 'round'
    ctx.lineWidth = 13
    ctx.strokeStyle = '#f5ffff'
    ctx.moveTo(30, 224)
    ctx.lineTo(64, 173)
    ctx.lineTo(98, 224)
    ctx.stroke()
  })
}

function paintLaneArrows(path: RoadPath, arrows: Surface, start: number, end: number) {
  const painted = new Set<number>()
  for (const step of path.approaches) {
    if (!step.lanes) continue
    const block = Math.floor((step.at - 21) / 11)
    for (const n of [block, block - 2]) {
      const at = n * 11 + 6.5
      if (at < Math.max(start, 3, step.laneStart ?? 0) || at >= end || painted.has(n)) continue
      const p = path.at(at)
      const width = p.width / p.lanes
      if (
        p.lanes !== step.lanes.length ||
        width < 2.9 ||
        Math.cos(path.at(at + 2).angle - path.at(at - 2).angle) < 0.98
      )
        continue
      painted.add(n)
      for (const [i, lane] of step.lanes.entries()) {
        const center = (i - (p.lanes - 1) / 2) * width
        const color = lane.recommended ? '#ffffff' : lane.valid ? '#b1f7ff' : '#d5e4f4'
        const singleTurn = lane.directions.length === 1 && lane.directions[0] !== 'uturn'
        const centerShift = singleTurn
          ? lane.directions[0].endsWith('left')
            ? 0.34
            : lane.directions[0].endsWith('right')
              ? -0.34
              : 0
          : 0
        const point = (x: number, z: number) => offset(p, center + centerShift + x, 0.074, z)
        const bar = (x: number, z: number, ex: number, ez: number, thickness: number) => {
          const length = Math.hypot(ex - x, ez - z)
          const dx = ((ez - z) * thickness) / length,
            dz = ((x - ex) * thickness) / length
          arrows.quad(
            point(x - dx, z - dz),
            point(x + dx, z + dz),
            point(ex + dx, ez + dz),
            point(ex - dx, ez - dz),
            color,
          )
        }
        const tip = (a: Point, b: Point, c: Point) => arrows.quad(a, b, c, c, color)
        if (!lane.directions.length) continue
        bar(0, -1.6, 0, 0.35, 0.16)
        for (const direction of lane.directions) {
          if (direction === 'straight') {
            bar(0, 0.3, 0, 0.98, 0.16)
            tip(point(-0.62, 0.94), point(0, 1.92), point(0.62, 0.94))
          } else if (direction === 'uturn') {
            const side = step.side === 'left' ? -1 : 1
            bar(0, 0, 0, 0.95, 0.16)
            bar(-side * 0.16, 0.95, side * 0.94, 0.95, 0.16)
            bar(side * 0.78, 0.95, side * 0.78, 0.22, 0.16)
            tip(point(side * 0.3, 0.23), point(side * 0.78, -0.61), point(side * 1.26, 0.23))
          } else if (direction.endsWith('left') || direction.endsWith('right')) {
            const side = direction.endsWith('left') ? -1 : 1
            if (direction.startsWith('slight') || direction.startsWith('merge')) {
              bar(0, 0.18, side * 0.69, 1.03, 0.16)
              tip(point(side * 0.18, 1.31), point(side * 1.08, 1.67), point(side * 1.04, 0.55))
            } else {
              bar(-side * 0.16, 0.35, side * 0.5, 0.35, 0.18)
              tip(point(side * 0.42, 1.1), point(side * 1.24, 0.35), point(side * 0.42, -0.4))
            }
          }
        }
      }
    }
  }
  return painted
}

function branchSections(path: RoadPath, road: Road) {
  const source = road.points.map((p) => toLocal(path.origin, p))
  const points = [source[0]]
  // Round corners within the adjacent spans. Keep junction endpoints fixed.
  for (let i = 1; i < source.length - 1; i++) {
    const a = source[i-1], b = source[i], c = source[i+1]
    const before = Math.hypot(a.x-b.x, a.z-b.z), after = Math.hypot(c.x-b.x, c.z-b.z)
    const trim = Math.min(9, before * 0.46, after * 0.46)
    if (trim < 0.1) continue
    const turn = Math.acos(T.MathUtils.clamp(
      ((b.x-a.x)*(c.x-b.x)+(b.z-a.z)*(c.z-b.z))/(before*after), -1, 1))
    const count = Math.ceil(turn * 7)
    if (count < 2) {
      points.push(b)
      continue
    }
    for (let j = 0; j <= count; j++) {
      const t = j/count
      const u = (1-t)**2*trim/before, v = t*t*trim/after
      points.push({ x: b.x+(a.x-b.x)*u+(c.x-b.x)*v, z: b.z+(a.z-b.z)*u+(c.z-b.z)*v })
    }
  }
  points.push(source.at(-1)!)
  const size = roadSize(road)
  let d = 0
  return points.map((point, i): CrossSection => {
    const before = points[Math.max(0, i - 1)],
      after = points[Math.min(i + 1, points.length - 1)]
    d += Math.hypot(point.x - before.x, point.z - before.z)
    return {
      ...point,
      ...size,
      y: level(road) - 0.035,
      at: d,
      angle: Math.atan2(after.x - before.x, before.z - after.z),
      bridge: !!road.bridge,
      tunnel: !!road.tunnel,
      slope: 0,
      shift: 0,
    }
  })
}

function turnBeacon(root: T.Group, path: RoadPath, step: Maneuver, theme: Look) {
  if (step.event === 'arrived' || step.event === 'straight' || step.event === 'change-lane') return
  const at = path.at(step.at)
  const accent = theme.neon ? '#00f9ff' : '#ffb400'
  const bg = theme.night ? '#0a1930e8' : '#083a96ee'
  const map = canvasMap(192, 192, (ctx) => {
    // Soft outer glow halo
    const glow = ctx.createRadialGradient(96, 96, 26, 96, 96, 94)
    glow.addColorStop(0, accent + '66')
    glow.addColorStop(0.65, accent + '20')
    glow.addColorStop(1, accent + '00')
    ctx.fillStyle = glow
    ctx.fillRect(0, 0, 192, 192)

    // Sleek rounded badge
    ctx.beginPath()
    ctx.roundRect(26, 26, 140, 140, 34)
    ctx.fillStyle = bg
    ctx.fill()
    ctx.lineWidth = 7
    ctx.strokeStyle = accent
    ctx.stroke()

    // Crisp directional arrow inside badge
    ctx.save()
    ctx.translate(96, 96)
    if (step.side === 'left') ctx.scale(-1, 1)
    ctx.strokeStyle = '#ffffff'
    ctx.fillStyle = '#ffffff'
    ctx.lineWidth = 14
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    if (step.roundabout) {
      ctx.beginPath()
      ctx.arc(0, 2, 28, Math.PI * 0.65, Math.PI * 2.25)
      ctx.stroke()
      ctx.beginPath()
      ctx.moveTo(22, -26)
      ctx.lineTo(42, -46)
      ctx.moveTo(22, -46)
      ctx.lineTo(42, -46)
      ctx.lineTo(42, -26)
      ctx.stroke()
    } else if (step.event === 'uturn') {
      ctx.beginPath()
      ctx.moveTo(-26, 38)
      ctx.lineTo(-26, -12)
      ctx.arc(2, -12, 28, Math.PI, 0, false)
      ctx.lineTo(30, 20)
      ctx.stroke()
      ctx.beginPath()
      ctx.moveTo(12, 6)
      ctx.lineTo(30, 26)
      ctx.lineTo(48, 6)
      ctx.stroke()
    } else if (step.event.startsWith('keep') || step.event.includes('highway')) {
      ctx.beginPath()
      ctx.moveTo(-20, 42)
      ctx.lineTo(-20, 4)
      ctx.quadraticCurveTo(-20, -14, -4, -26)
      ctx.lineTo(28, -42)
      ctx.stroke()
      ctx.beginPath()
      ctx.moveTo(2, -46)
      ctx.lineTo(32, -44)
      ctx.lineTo(24, -14)
      ctx.stroke()
    } else {
      // Standard left / right turn
      ctx.beginPath()
      ctx.moveTo(-28, 42)
      ctx.lineTo(-28, 4)
      ctx.quadraticCurveTo(-28, -22, -2, -22)
      ctx.lineTo(34, -22)
      ctx.stroke()
      ctx.beginPath()
      ctx.moveTo(14, -44)
      ctx.lineTo(38, -22)
      ctx.lineTo(14, 0)
      ctx.stroke()
    }
    ctx.restore()
  })
  const sign = new T.Sprite(new T.SpriteMaterial({ map, depthWrite: false, fog: false }))
  sign.center.set(0.5, 0.1)
  sign.scale.set(3.4, 3.4, 1)
  sign.position.set(...offset(at, at.shift, 1.65))
  sign.renderOrder = 6
  root.add(sign)
}

// A neutral three-lamp symbol marks a mapped signal. Never imply a live phase.
function trafficLights(root: T.Group, route: Route, path: RoadPath, start: number, end: number) {
  const nearby = route.signals?.filter(at => at >= start && at <= end)
  if (!nearby?.length) return
  const map = canvasMap(96, 192, ctx => {
    ctx.beginPath()
    ctx.roundRect(10, 6, 76, 180, 28)
    ctx.fillStyle = '#0b2039'
    ctx.fill()
    ctx.strokeStyle = '#fff'
    ctx.lineWidth = 5
    ctx.stroke()
    for (const y of [46, 96, 146]) {
      ctx.beginPath()
      ctx.arc(48, y, 16, 0, Math.PI*2)
      ctx.fillStyle = '#e4f5ff'
      ctx.fill()
    }
  })
  const material = new T.SpriteMaterial({ map, depthWrite: false })
  for (const at of nearby) {
    const p = path.at(at - 4)
    const signal = new T.Sprite(material)
    signal.scale.set(1.25, 2.5, 1)
    signal.position.set(...offset(p, -p.half + 0.45, 2.6))
    signal.renderOrder = 5
    root.add(signal)
  }
}

function destinationMarker(root: T.Group, path: RoadPath, distance: number) {
  const end = path.at(distance)
  const map = canvasMap(160, 200, (ctx) => {
    ctx.shadowColor = '#15264fb0'
    ctx.shadowBlur = 10
    ctx.shadowOffsetY = 3
    ctx.beginPath()
    ctx.arc(80, 75, 64, 0.21 * Math.PI, 0.79 * Math.PI, true)
    ctx.lineTo(80, 185)
    ctx.closePath()
    ctx.fillStyle = '#ff465e'
    ctx.fill()
    ctx.shadowColor = 'transparent'
    ctx.strokeStyle = '#ffffff'
    ctx.lineWidth = 7
    ctx.lineJoin = 'round'
    ctx.stroke()
    ctx.fillStyle = '#233550'
    ctx.fillRect(42, 42, 8, 73)
    for (let y = 0; y < 4; y++) {
      for (let x = 0; x < 5; x++) {
        ctx.fillStyle = (x + y) % 2 === 0 ? '#ffffff' : '#233550'
        ctx.fillRect(50 + x * 14, 42 + y * 13, 14, 13)
      }
    }
  })
  const pin = new T.Sprite(new T.SpriteMaterial({ map, depthWrite: false, fog: false }))
  pin.center.set(0.5, 0.06)
  pin.scale.set(4.8, 6, 1)
  pin.position.set(...offset(end, end.shift, 0.12))
  root.add(pin)
}

function lampPool() {
  return canvasMap(128, 128, (ctx) => {
    const light = ctx.createRadialGradient(64, 64, 3, 64, 64, 64)
    light.addColorStop(0, '#fffffff0')
    light.addColorStop(0.25, '#ffffff80')
    light.addColorStop(1, '#ffffff00')
    ctx.fillStyle = light
    ctx.fillRect(0, 0, 128, 128)
  })
}

function flareMap() {
  return canvasMap(128, 128, (ctx) => {
    const light = ctx.createRadialGradient(64, 64, 0.6, 64, 64, 64)
    light.addColorStop(0, '#ffffff')
    light.addColorStop(0.055, '#fffffff5')
    light.addColorStop(0.15, '#ffffff9a')
    light.addColorStop(0.39, '#ffffff26')
    light.addColorStop(1, '#ffffff00')
    ctx.fillStyle = light
    ctx.fillRect(0, 0, 128, 128)
    ctx.fillStyle = '#ffffff47'
    ctx.fillRect(12, 63, 104, 1.7)
  })
}

export function makeRoads(root: T.Group, route: Route, path: RoadPath, anchor: number, theme: Look) {
  const deck = new Surface(),
    lines = new Surface(),
    rails = new Surface(),
    ribbon = new Surface()
  const tunnel = new Surface(),
    retainingWalls = new Surface(),
    pools = new Surface(),
    lights = new Surface(),
    glow = new Surface(),
    flares = new Surface()
  const posts = new Instances(),
    lit = new Instances()
  const ceilingLights = new Instances(),
    enclosure = new T.Group()
  root.add(enclosure)
  const pad = theme.voxel ? 0.03 : 0
  const span = theme.daylight ? 440 : 555
  const start = Math.max(-14, anchor - Math.min(395, span))
  const end = Math.min(route.meters + 3, anchor + span)
  const turnZones = route.maneuvers.filter(
    (step) =>
      step.at >= start - 40 &&
      step.at <= end + 40 &&
      step.event !== 'arrived' &&
      step.event !== 'straight' &&
      step.event !== 'change-lane',
  )
  const roadTone = new T.Color(theme.asphalt).multiplyScalar(
    theme.night ? 0.89 : theme.daylight ? 1.18 : 1.57,
  )
  const branchTone = new T.Color(theme.ground).lerp(roadTone, theme.night || theme.neon ? 0.48 : 0.53)
  const arrowBlocks = paintLaneArrows(path, lines, start, end)
  const segments: CrossSection[] = []
  for (let d = start; d < end; d += 1) {
    const section = path.at(d)
    const previous = segments.at(-1)
    if (previous && previous.at === d - 1 && Math.cos(previous.angle - section.angle) < 0.999) {
      for (const delta of [0.75, 0.5, 0.25]) segments.push(path.at(d - delta))
    }
    segments.push(section)
    if (d < route.meters && d + 1 > route.meters) segments.push(path.at(route.meters))
  }
  segments.push(path.at(end))
  // The inside curb can reverse direction on a bend tighter than half
  // the road width. Ease it towards the local radius on either side.
  const curbs = segments.map((p, i) => {
    const a = segments[Math.max(0, i - 1)]
    const b = segments[Math.min(segments.length - 1, i + 1)]
    const bend = Math.sin(b.angle - a.angle)
    const limit = 0.68 * Math.hypot(b.x-a.x, b.z-a.z) / Math.max(0.001, Math.abs(bend))
    const inside = Math.max(2.25, Math.min(p.half, limit))
    return bend > 0 ? [p.half, inside] : [inside, p.half]
  })
  for (const direction of [1,-1]) {
    for (let i = direction > 0 ? 1 : segments.length-2; i >= 0 && i < segments.length; i += direction) {
      const j = i-direction
      const change = 0.32 * Math.abs(segments[i].at-segments[j].at)
      for (const side of [0,1]) curbs[i][side] = Math.min(curbs[i][side], curbs[j][side]+change)
    }
  }
  // Soften the width transition at the apex without widening the inside
  // past the turn radius. Straight roads retain their full width.
  const easedCurbs = curbs.map(([left,right], i) => {
    const section = segments[i]
    let low = left, high = right
    for (const direction of [1,-1]) {
      for (let j = i+direction; j >= 0 && j < curbs.length; j += direction) {
        const distance = Math.abs(segments[j].at-section.at)
        if (distance > 8) break
        const taper = 0.02 * distance * distance
        if (curbs[j][0] < segments[j].half) low = Math.min(low, curbs[j][0] + taper)
        if (curbs[j][1] < segments[j].half) high = Math.min(high, curbs[j][1] + taper)
      }
    }
    return [low, high]
  })
  const sections = [segments, ...(route.roads || []).map((road) => branchSections(path, road))]
  const branches = sections
    .slice(1)
    .flat()
    .filter((p) => Math.hypot(p.x, p.z) < 670)
  for (const [index, chain] of sections.entries()) {
    const main = index === 0
    // Semicircular caps remove square ends where side streets meet and at cul-de-sacs.
    if (!main) for (const [p, direction] of [[chain[0], -1], [chain.at(-1)!, 1]] as const) {
      const center = offset(p, 0, 0)
      const rim = (i: number) => offset(p, Math.cos(i*Math.PI/16)*p.half, 0,
        direction*Math.sin(i*Math.PI/16)*p.half)
      for (let j = 0; j < 16; j++) deck.quad(center, rim(j), rim(j+1), center, branchTone)
    }
    let previousPost = -Infinity
    for (let i = 1; i < chain.length; i++) {
      const a = chain[i - 1],
        b = chain[i]
      if (!main && Math.min(Math.hypot(a.x, a.z), Math.hypot(b.x, b.z)) > 680) continue
      const length = b.at - a.at
      if (length < 0.005) continue
      const [leftA, rightA] = main ? easedCurbs[i-1] : [a.half, a.half]
      const [leftB, rightB] = main ? easedCurbs[i] : [b.half, b.half]
      const strip = (
        target: Surface,
        left: number,
        right: number,
        y: number,
        color: T.ColorRepresentation,
        endLeft = left,
        endRight = right,
      ) => {
        target.quad(
          offset(a, left, y),
          offset(a, right, y),
          offset(b, endRight, y),
          offset(b, endLeft, y),
          color,
        )
      }
      deck.quad(
        offset(a, -leftA, 0),
        offset(a, rightA, 0),
        offset(b, rightB, 0),
        offset(b, -leftB, 0),
        a.tunnel ? '#333846' : main ? roadTone : branchTone,
        a.lanes,
        length / 5,
        a.at / 5,
      )
      const curvature = Math.abs(Math.sin(b.angle - a.angle)) / length
      const divider = main ? 0.102 : 0.07
      if (curvature * a.half < 0.95 && Math.floor(a.at / 3) % 2 === 0 && a.lanes === b.lanes && (main || length <= 6)) {
        for (let j = 1; j < a.lanes; j++) {
          const fraction = j / a.lanes - 0.5
          const x = fraction * a.width
          const endX = fraction * b.width
          if (x < -leftA+1 || x > rightA-1 || endX < -leftB+1 || endX > rightB-1) continue
          strip(lines, x - divider, x + divider, 0.014, theme.markings, endX - divider, endX + divider)
        }
      }
      const nextPost = b.at - previousPost >= (a.bridge ? 13 : 8)
      if (nextPost) previousPost = b.at
      for (const side of [-1, 1]) {
        const outer = side < 0 ? -leftA : rightA
        const endOuter = side < 0 ? -leftB : rightB
        const margin = (from: number, to: number, height: number, color: string) =>
          strip(
            lines,
            outer + side * from,
            outer + side * to,
            height,
            color,
            endOuter + side * from,
            endOuter + side * to,
          )
        if (main) {
          margin(-0.8, -0.63, 0.014, theme.markings)
          margin(-0.23, 0, 0.012, theme.edge)
          if (!a.tunnel && !a.bridge) {
            margin(0, 0.32, -0.06, theme.rail)
            margin(0.32, 0.5, -0.061, theme.ground)
            margin(0.5, 0.55, -0.061, theme.ink)
            if (Math.floor(a.at) % 9 === 0) margin(-0.47, -0.34, 0.018, theme.shoulder)
          }
        }
        if (a.tunnel) {
          const x = outer
          const wall = (surface: Surface, low: number, high: number, tint: string) => {
            const endX = endOuter
            surface.quad(
              offset(a, x, low),
              offset(b, endX, low),
              offset(b, endX, high),
              offset(a, x, high),
              tint,
            )
          }
          wall(tunnel, 1.7, 8.6, theme.neon ? '#352150' : '#303948')
          wall(retainingWalls, 0.65, 1.7, theme.daylight ? '#506580' : '#334260')
          wall(retainingWalls, -0.12, 0.65, '#17202e')
          for (let band = 1; band < 6; band++) {
            const h = band * 1.3
            const at = x - side * 0.035
            tunnel.quad(
              offset(a, at, h),
              offset(b, at, h),
              offset(b, at, h + 0.04),
              offset(a, at, h + 0.04),
              '#1f293a',
            )
          }
          lights.quad(
            offset(a, outer - side * 0.035, 1.25),
            offset(b, endOuter - side * 0.035, 1.25),
            offset(b, endOuter - side * 0.035, 1.41),
            offset(a, outer - side * 0.035, 1.41),
            theme.shoulder,
          )
          if (nextPost) {
            ceilingLights.add(theme.signal, ...offset(a, side * 3.2, 8.2), 0.4, 0.18, 3.6, -a.angle)
            const at = x - side * 0.06
            retainingWalls.quad(
              offset(a, at, 0.08),
              offset(a, at, 1.68),
              offset(a, at, 1.68, 0.28),
              offset(a, at, 0.08, 0.28),
              theme.edge,
            )
          }
          continue
        }
        if (a.bridge) {
          if (
            main &&
            branches.some(
              (p) => Math.abs(p.y - a.y) < 2 && Math.hypot(p.x - a.x, p.z - a.z) < a.half + p.half + 1,
            )
          )
            continue
          const h = theme.voxel ? 0.73 : 0.62
          const wall = (from: number, to: number, dx: number, color: string) => {
            rails.quad(
              offset(a, outer + dx, from),
              offset(b, endOuter + dx, from),
              offset(b, endOuter + dx, to),
              offset(a, outer + dx, to),
              color,
            )
          }
          wall(-0.68, 0.24, 0, theme.rail)
          wall(0.24, 0.27, 0, theme.edge)
          wall(h - 0.18, h, 0, theme.rail)
          wall(h, h + 0.042, 0, theme.edge)
          wall(0.095, 0.15, -side * 0.01, theme.neon ? theme.glow : '#4d5564')
          if (nextPost) {
            posts.add(theme.rail, ...offset(a, outer, 0.43), 0.18, 0.51, 0.17, -a.angle)
            lit.add(
              theme.shoulder,
              ...offset(a, outer - side * 0.095, h - 0.075),
              0.052,
              0.105,
              0.29,
              -a.angle,
            )
          }
        }
      }
      if (a.tunnel) {
        strip(tunnel, -a.half - 0.39, a.half + 0.39, 8.46, '#212430')
        strip(tunnel, -a.half - 1, a.half + 1, 8.63, '#41454e')
      }
      if (a.bridge && nextPost && a.y > 1)
        posts.add(theme.rail, ...offset(a, 0, -a.y / 2 - 0.55), a.half, 0.7 + a.y, 1.4, -a.angle)
      if (!main || b.at <= 0 || a.at >= route.meters) continue
      const nearTurn = turnZones.some((step) => a.at >= step.at - 38 && a.at <= step.at + 8)
      for (const [surface, w, t] of [
        [ribbon, 1.32, 0.034],
        [glow, nearTurn ? 2.15 : 1.72, 0.021],
      ] as const) {
        const arrow = arrowBlocks.has(Math.floor(a.at / 11))
        surface.quad(
          offset(a, a.shift - w, t),
          offset(a, a.shift + w, t),
          offset(b, b.shift + w, t),
          offset(b, b.shift - w, t),
          surface === ribbon ? '#ffffff' : nearTurn ? (theme.neon ? '#00f9ff' : '#ffae00') : theme.ribbon,
          1,
          arrow ? 0 : length / 11,
          arrow ? 0 : a.at / 11,
        )
      }
    }
  }
  function addLights() {
    for (let d = Math.ceil((start - 17) / 32) * 32 + 17; d <= end; d += 32) {
      const p = path.at(d)
      if (route.maneuvers.some((step) => Math.abs(d - step.at) < 14)) continue
      if (
        p.tunnel ||
        branches.some(
          (q) => Math.abs(q.y - p.y) < 2 && Math.hypot(q.x - p.x, q.z - p.z) < p.half + q.half + 1,
        )
      )
        continue
      for (const side of [-1, 1]) {
        const x = side * (p.half + 0.24)
        const pole = theme.neon ? '#42547b' : '#596679'
        posts.add(pole, ...offset(p, x, 4.72), 0.124 + pad, 9.58, 0.124 + pad, -p.angle)
        posts.add(pole, ...offset(p, x, 0.61), 0.28, 1.65, 0.28, -p.angle)
        posts.add(pole, ...offset(p, x - side * 0.86, 9.61), 1.86, 0.12, 0.14, -p.angle, 0, -side * 0.19)
        posts.add(pole, ...offset(p, x - side * 2.12, 9.77), 1.14, 0.125, 0.38, -p.angle)
        lit.add(theme.signal, ...offset(p, x - side * 2.12, 9.69), 1.13, 0.064, 0.37, -p.angle)
        if (theme.night) {
          const mid = x - side * 2.12
          lights.quad(
            offset(p, mid - 0.52, 9.59),
            offset(p, mid + 0.52, 9.59),
            offset(p, mid + 0.52, 9.74),
            offset(p, mid - 0.52, 9.74),
            theme.signal,
          )
          flares.quad(
            offset(p, mid - 3.4, 7.04, -0.28),
            offset(p, mid + 3.4, 7.04, -0.28),
            offset(p, mid + 3.4, 12.3, -0.28),
            offset(p, mid - 3.4, 12.3, -0.28),
            theme.signal,
          )
          pools.quad(
            offset(p, mid - 5, 0.017, -9),
            offset(p, mid + 5, 0.017, -9),
            offset(p, mid + 5, 0.017, 9),
            offset(p, mid - 5, 0.017, 9),
            theme.signal,
          )
        }
      }
    }
  }
  if (!theme.daylight) addLights()
  trafficLights(root, route, path, start, end)
  for (const step of turnZones) if (step.at >= start && step.at <= end) turnBeacon(root, path, step, theme)
  if (end >= route.meters) destinationMarker(root, path, route.meters)
  deck.addTo(root, { map: paving(theme) })
  lines.addTo(root)
  rails.addTo(root)
  tunnel.addTo(enclosure)
  retainingWalls.addTo(root)
  ceilingLights.addTo(enclosure, new T.BoxGeometry(), false)
  lights.addTo(root)
  ribbon.addTo(root, { map: ribbonMap(theme) })
  if (theme.night) {
    const poolMap = lampPool()
    const flare = flareMap()
    if (
      !pools.addTo(root, {
        map: poolMap,
        blending: T.AdditiveBlending,
        depthWrite: false,
        opacity: theme.neon ? 0.25 : 0.16,
        transparent: true,
      })
    )
      poolMap.dispose()
    if (
      !flares.addTo(root, {
        map: flare,
        fog: false,
        blending: T.AdditiveBlending,
        depthWrite: false,
        opacity: 0.61,
        transparent: true,
      })
    )
      flare.dispose()
  }
  glow.addTo(root, {
    transparent: true,
    opacity: theme.neon ? 0.38 : 0.15,
    blending: T.AdditiveBlending,
    depthWrite: false,
  })
  posts.addTo(root, new T.BoxGeometry())
  lit.addTo(root, new T.BoxGeometry(), false)
  return { sections, enclosure }
}
