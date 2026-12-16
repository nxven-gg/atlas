import * as T from 'three'
import type { Route } from '../types'
import type { Look } from './themes'
import type { CrossSection, RoadPath } from './path'
import { offset, toLocal } from './path'
import { canvasMap, random, Surface } from './geometry'

function facadeTexture(look: Look) {
  const rng = random(1977)
  const map = canvasMap(256, 512, (ctx) => {
    if (look.daylight) {
      ctx.fillStyle = '#f6f9fc'
      ctx.fillRect(0, 0, 256, 512)
      for (let row = 0; row < 14; row++) {
        const y = (row * 512) / 14
        const band = ctx.createLinearGradient(0, y, 0, y + 25)
        band.addColorStop(0, '#789cb8')
        band.addColorStop(1, '#aecae0')
        ctx.fillStyle = band
        for (let x = 10; x < 240; x += 62) ctx.fillRect(x, y + 6, 46, 20)
        ctx.fillStyle = '#dce6f0'
        ctx.fillRect(0, y + 31, 256, 2)
      }
      return
    }
    ctx.fillStyle = look.night ? '#192439' : '#c6d1dd'
    ctx.fillRect(0, 0, 256, 512)
    for (let row = 0; row < 24; row++) {
      const blinds = rng()
      for (let col = 0; col < 12; col++) {
        const lit = look.night && rng() < 0.14 + blinds * 0.28
        const off = look.night
          ? ['#1c2940', '#121b2c', '#2b3f5e', '#0f1728']
          : ['#64778c', '#50647c', '#6c8297', '#8498ae']
        ctx.fillStyle = lit
          ? rng() > 0.58
            ? look.window
            : look.neon
              ? look.glow
              : '#cfe9ff'
          : off[Math.floor(rng() * 4)]
        ctx.globalAlpha = 0.68 + rng() * 0.32
        ctx.fillRect(col * 21.33 + 2, row * 21.33 + 3.5, look.voxel ? 13 : 16.5, look.voxel ? 12 : 12.5)
        if (lit && !look.voxel) {
          ctx.fillStyle = '#0e172c'
          ctx.fillRect(col * 21.33 + 10, row * 21.33 + 2, 1.8, 16)
        }
      }
      ctx.globalAlpha = 1
      ctx.fillStyle = look.night ? '#7196c638' : '#e8f1ff45'
      ctx.fillRect(0, row * 21.33 + 1, 256, 1.6)
    }
  })
  if (look.voxel) map.magFilter = T.NearestFilter
  return map
}

// Clean, tree-free scenery: sleek terrain plane, road embankments, and crisp architectural buildings
// for unobstructed upcoming turn visibility and high mobile framerate.
export function makeScenery(
  group: T.Group,
  route: Route,
  path: RoadPath,
  theme: Look,
  sections: CrossSection[][],
) {
  const facades = new Surface(),
    shadows = new Surface(),
    roofs = new Surface(),
    banks = new Surface()
  const color = (t: string, factor: number) => new T.Color(t).multiplyScalar(factor)
  const [main] = sections
  const groundY = sections.some((chain) => chain.some((p) => p.y < -1)) ? -10.2 : -0.62
  const backdrop = new T.Mesh(
    new T.PlaneGeometry(1600, 1600),
    new T.MeshBasicMaterial({ color: color(theme.ground, theme.night ? 0.62 : 1) }),
  )
  backdrop.rotation.x = -Math.PI / 2
  backdrop.position.y = groundY
  group.add(backdrop)

  function tower(footprint: { x: number; z: number }[], height: number, tint: string) {
    if (footprint.length < 3) return
    const v = height - groundY
    for (let i = 0; i < footprint.length; i++) {
      const a = footprint[i],
        b = footprint[(i + 1) % footprint.length]
      const span = Math.hypot(b.x - a.x, b.z - a.z)
      if (span < 0.02) continue
      const shade = 0.72 + 0.28 * Math.abs((b.x - a.x) / span)
      const base =
        (theme.detailed && !theme.daylight) || theme.neon
          ? new T.Color(tint).lerp(new T.Color('#ffffff'), theme.night ? 0.78 : 0.42)
          : new T.Color(tint)
      facades.quad(
        [a.x, groundY, a.z],
        [b.x, groundY, b.z],
        [b.x, height, b.z],
        [a.x, height, a.z],
        base.multiplyScalar(shade),
        Math.max(0.5, Math.round(span / (theme.daylight ? 10 : 15))),
        v / (theme.daylight ? 42 : 36),
      )
      if (theme.daylight) {
        const extent = Math.min(6.5, height * 0.32)
        shadows.quad(
          [a.x, -0.26, a.z],
          [b.x, -0.26, b.z],
          [b.x + extent, -0.26, b.z + extent * 0.4],
          [a.x + extent, -0.26, a.z + extent * 0.4],
          '#b5c6d4',
        )
        roofs.quad(
          [a.x, height, a.z],
          [b.x, height, b.z],
          [b.x, height - 0.28, b.z],
          [a.x, height - 0.28, a.z],
          '#ffffff',
        )
      }
    }
    const triangles = T.ShapeUtils.triangulateShape(
      footprint.map((p) => new T.Vector2(p.x, p.z)),
      [],
    )
    for (const [a, b, c] of triangles) {
      const top = (i: number): [number, number, number] => [footprint[i].x, height, footprint[i].z]
      roofs.quad(top(a), top(b), top(c), top(c), theme.daylight ? '#f8fbff' : tint)
    }
  }

  function blocksRoute(points: { x: number; z: number }[]) {
    let left = Infinity,
      right = -Infinity,
      front = Infinity,
      back = -Infinity
    for (const { x, z } of points) {
      left = Math.min(x, left)
      right = Math.max(x, right)
      front = Math.min(z, front)
      back = Math.max(z, back)
    }
    return main.some(({ x, z, half }) => {
      const radius = half + 2.2
      if (x < left - radius || x > right + radius || z < front - radius || z > back + radius) return false
      let inside = false
      for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
        const a = points[i],
          b = points[j]
        const dx = b.x - a.x,
          dz = b.z - a.z
        const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz || 1)))
        if ((x - a.x - dx * t) ** 2 + (z - a.z - dz * t) ** 2 < radius * radius) return true
        if (a.z > z !== b.z > z && x < a.x + ((z - a.z) * dx) / dz) inside = !inside
      }
      return inside
    })
  }

  for (const building of route.buildings || []) {
    const points = building.points.map((p) => toLocal(path.origin, p))
    if (!points.some((p) => Math.hypot(p.x, p.z) < 460) || blocksRoute(points)) continue
    const key = Math.abs(Math.round(building.points[0].lon * 1e5))
    const height = building.height || 8
    const scale = theme.daylight && height > 18 ? 18 + 3 * Math.sqrt(height - 18) : height
    tower(points, scale, theme.towers[key % theme.towers.length])
  }

  // Smooth ground embankment along non-elevated road stretches when underground tunnels lower groundY
  for (let i = 1; i < main.length; i++) {
    const a = main[i - 1],
      b = main[i]
    if (a.tunnel || b.tunnel || a.bridge || b.bridge || groundY > -1) continue
    for (const sign of [-1, 1]) {
      banks.quad(
        offset(a, sign * a.half, -a.y - 0.32),
        offset(b, sign * b.half, -b.y - 0.32),
        offset(b, sign * (b.half + 24), -b.y - 0.61),
        offset(a, sign * (a.half + 24), -a.y - 0.61),
        color(theme.ground, theme.night ? 0.76 : 1),
      )
    }
  }

  const texture = theme.low ? null : facadeTexture(theme)
  if (!facades.addTo(group, { map: texture })) texture?.dispose()
  roofs.addTo(group)
  banks.addTo(group)
  if (theme.daylight) shadows.addTo(group)
}
