import * as T from 'three'
import type { Road, Route } from '../types'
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
        const grain = (rng() - 0.45) * (theme.low ? 0 : theme.voxel ? 22 : 48)
        const u = x / size
        const tracks = theme.detailed ? 15 * Math.cos((u - 0.25) * 4 * Math.PI) : 0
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
    gradient.addColorStop(0, '#0d46ca')
    gradient.addColorStop(0.035, theme.glow)
    gradient.addColorStop(0.055, theme.ribbon)
    gradient.addColorStop(0.5, theme.neon ? '#0042db' : '#155bed')
    gradient.addColorStop(0.945, theme.ribbon)
    gradient.addColorStop(0.965, theme.glow)
    gradient.addColorStop(1, '#0d46ca')
    ctx.fillStyle = gradient
    ctx.fillRect(0, 0, 128, 512)
    ctx.fillStyle = '#eafaff'
    ctx.beginPath()
    ctx.moveTo(64, 159)
    ctx.lineTo(107, 207)
    ctx.lineTo(107, 232)
    ctx.lineTo(64, 190)
    ctx.lineTo(21, 232)
    ctx.lineTo(21, 207)
    ctx.closePath()
    ctx.fill()
  })
}

function branchSections(path: RoadPath, road: Road) {
  const points = road.points.map((p) => toLocal(path.origin, p))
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
  const start = Math.max(route.demo ? -140 : -4, Math.floor((anchor - 395) / 2) * 2)
  const end = Math.min(route.meters + (route.demo ? 110 : 3), anchor + 555)
  const roadTone = new T.Color(theme.asphalt).multiplyScalar(theme.night ? 0.89 : 1.57)
  const segments: CrossSection[] = []
  for (let d = start; d < end; d += 2) segments.push(path.at(d))
  segments.push(path.at(end))
  const sections = [segments, ...(route.roads || []).map((road) => branchSections(path, road))]
  const branches = sections
    .slice(1)
    .flat()
    .filter((p) => Math.hypot(p.x, p.z) < 670)
  for (const [index, chain] of sections.entries()) {
    const main = index === 0
    let previousPost = -Infinity
    for (let i = 1; i < chain.length; i++) {
      const a = chain[i - 1],
        b = chain[i]
      if (!main && Math.min(Math.hypot(a.x, a.z), Math.hypot(b.x, b.z)) > 680) continue
      const length = b.at - a.at
      if (length < 0.005) continue
      const strip = (
        target: Surface,
        left: number,
        right: number,
        y: number,
        color: T.ColorRepresentation,
        repeat = 0,
        shift = 0,
      ) => {
        target.quad(
          offset(a, left + shift, y),
          offset(a, right + shift, y),
          offset(b, right + shift, y),
          offset(b, left + shift, y),
          color,
          1,
          length * repeat,
          a.at * repeat,
        )
      }
      deck.quad(
        offset(a, -a.half, 0),
        offset(a, a.half, 0),
        offset(b, b.half, 0),
        offset(b, -b.half, 0),
        a.tunnel ? '#333846' : roadTone,
        a.lanes,
        length / 5,
        a.at / 5,
      )
      for (let j = 1; j < a.lanes; j++) {
        if (Math.floor(a.at / 4) % 2 === 0) {
          const x = (j / a.lanes - 0.5) * a.width
          strip(lines, x - 0.083, x + 0.083, 0.014, theme.markings)
        }
      }
      const nextPost = b.at - previousPost >= (a.bridge ? 13 : 8)
      if (nextPost) previousPost = b.at
      for (const side of [-1, 1]) {
        const outer = side * a.half,
          edge = outer - side * 0.73
        strip(lines, edge - 0.082, edge + 0.082, 0.014, theme.markings)
        strip(lines, outer - side * 0.35, outer, 0.012, theme.neon ? theme.edge : '#323a49')
        if (a.tunnel) {
          const x = outer + side * 0.32
          const wall = (low: number, high: number, tint: string) => {
            tunnel.quad(offset(a, x, low), offset(b, x, low), offset(b, x, high), offset(a, x, high), tint)
          }
          wall(0.1, 8.6, theme.neon ? '#352150' : '#303948')
          wall(-0.12, 0.65, '#17202e')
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
            offset(a, outer, 1.25),
            offset(b, outer, 1.25),
            offset(b, outer, 1.41),
            offset(a, outer, 1.41),
            theme.shoulder,
          )
          if (nextPost) {
            ceilingLights.add(theme.signal, ...offset(a, side * 3.2, 8.2), 0.4, 0.18, 3.6, -a.angle)
            const at = x - side * 0.06
            flares.quad(
              offset(a, at, 1, -4),
              offset(a, at, 1, 4),
              offset(a, at, 11, 4),
              offset(a, at, 11, -4),
              '#8297b6',
            )
            pools.quad(
              offset(a, -a.half, 0.024, -5),
              offset(a, a.half, 0.024, -5),
              offset(a, a.half, 0.024, 5),
              offset(a, -a.half, 0.024, 5),
              theme.signal,
            )
          }
          continue
        }
        if (a.bridge || (main && route.demo)) {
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
              offset(b, side * b.half + dx, from),
              offset(b, side * b.half + dx, to),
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
      for (const [surface, w, t] of [
        [ribbon, 1.23, 0.027],
        [glow, 1.8, 0.021],
      ] as const) {
        surface.quad(
          offset(a, a.shift - w, t),
          offset(a, a.shift + w, t),
          offset(b, b.shift + w, t),
          offset(b, b.shift - w, t),
          surface === ribbon ? '#ffffff' : theme.ribbon,
          1,
          length / 11,
          a.at / 11,
        )
      }
    }
  }
  function addLights() {
    for (let d = Math.ceil((start - 17) / 32) * 32 + 17; d <= end; d += 32) {
      const p = path.at(d)
      if (!route.demo && route.maneuvers.some((step) => Math.abs(d - step.at) < 14)) continue
      if (
        p.tunnel ||
        branches.some(
          (q) => Math.abs(q.y - p.y) < 2 && Math.hypot(q.x - p.x, q.z - p.z) < p.half + q.half + 1,
        )
      )
        continue
      for (const side of [-1, 1]) {
        const x = side * (p.half + 0.24)
        if (route.demo && d === 49 && side === -1) continue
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
  addLights()
  deck.addTo(root, { map: paving(theme) })
  lines.addTo(root)
  rails.addTo(root)
  tunnel.addTo(enclosure)
  ceilingLights.addTo(enclosure, new T.BoxGeometry(), false)
  lights.addTo(root)
  ribbon.addTo(root, { map: ribbonMap(theme) })
  if (theme.night || sections.some((chain) => chain.some((p) => p.tunnel))) {
    pools.addTo(root, {
      map: lampPool(),
      blending: T.AdditiveBlending,
      depthWrite: false,
      opacity: theme.neon ? 0.25 : 0.16,
      transparent: true,
    })
    flares.addTo(root, {
      map: flareMap(),
      fog: false,
      blending: T.AdditiveBlending,
      depthWrite: false,
      opacity: 0.61,
      transparent: true,
    })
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
