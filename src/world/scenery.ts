import * as T from 'three'
import type { Route } from '../types'
import type { Look } from './themes'
import type { CrossSection, RoadPath } from './path'
import { offset, toLocal } from './path'
import { canvasMap, Instances, random, Surface } from './geometry'

function facadeTexture(look: Look) {
  const rng = random(1977)
  const map = canvasMap(256, 512, (ctx) => {
    ctx.fillStyle = look.night ? '#243450' : '#c5d0d9'
    ctx.fillRect(0, 0, 256, 512)
    for (let row = 0; row < 24; row++) {
      const blinds = rng()
      for (let col = 0; col < 12; col++) {
        const lit = look.night && rng() < 0.12 + blinds * 0.29
        const off = look.night
          ? ['#24324a', '#172136', '#3e5879', '#131d30']
          : ['#5e6e81', '#4c5f76', '#607788', '#7f91a8']
        ctx.fillStyle = lit
          ? rng() > 0.6
            ? look.window
            : look.neon
              ? look.glow
              : '#d1eaff'
          : off[Math.floor(rng() * 4)]
        ctx.globalAlpha = 0.64 + rng() * 0.36
        ctx.fillRect(col * 21.33 + 2, row * 21.33 + 3.5, look.voxel ? 13 : 16.5, look.voxel ? 12 : 12.5)
        if (lit && !look.voxel) {
          ctx.fillStyle = '#131d3d'
          ctx.fillRect(col * 21.33 + 10, row * 21.33 + 2, 1.8, 16)
        }
      }
      ctx.globalAlpha = 1
      ctx.fillStyle = look.night ? '#7196c642' : '#e3eeff40'
      ctx.fillRect(0, row * 21.33 + 1, 256, 1.6)
    }
  })
  if (look.voxel) map.magFilter = T.NearestFilter
  return map
}

function foliageTexture() {
  const rng = random(715)
  return canvasMap(128, 128, (ctx) => {
    for (let cluster = 0; cluster < 74; cluster++) {
      const angle = rng() * Math.PI * 2,
        r = 47 * Math.sqrt(rng())
      const x = 64 + Math.sin(angle) * r,
        y = 64 + Math.cos(angle) * r
      for (let i = 0; i < 34; i++) {
        const lum = 36 + Math.round(45 * (1 - y / 128) + rng() * 19)
        ctx.fillStyle =
          'rgb(' + Math.round(lum * 1.44) + ',' + Math.round(lum * 2.05) + ',' + Math.round(lum * 1.89) + ')'
        ctx.beginPath()
        ctx.ellipse(x + rng() * 23 - 11, y + rng() * 18 - 9, 2.8, 1.36, rng() * Math.PI, 0, Math.PI * 2)
        ctx.fill()
      }
    }
  })
}

export function makeScenery(
  group: T.Group,
  route: Route,
  path: RoadPath,
  theme: Look,
  sections: CrossSection[][],
) {
  const signs = new Instances(),
    boxes = new Instances(),
    tops = new Instances(),
    shrubs = new Instances(),
    spires = new Instances()
  const facades = new Surface(),
    roofs = new Surface(),
    plants = new Surface(),
    banks = new Surface()
  const color = (t: string, factor: number) => new T.Color(t).multiplyScalar(factor)
  const [main] = sections
  const anchor = toLocal(path.origin, route.points[0])
  const groundY = sections.some((chain) => chain.some((p) => p.y < -1)) ? -10.2 : -0.62
  const backdrop = new T.Mesh(
    new T.PlaneGeometry(1430, 1430),
    new T.MeshBasicMaterial({ color: color(theme.ground, theme.night ? 0.55 : 1) }),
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
      const shade = 0.66 + 0.35 * Math.abs((b.x - a.x) / span)
      const base =
        theme.detailed || theme.neon
          ? new T.Color(tint).lerp(new T.Color('#ffffff'), theme.night ? 0.84 : 0.45)
          : new T.Color(tint)
      facades.quad(
        [a.x, groundY, a.z],
        [b.x, groundY, b.z],
        [b.x, height, b.z],
        [a.x, height, a.z],
        base.multiplyScalar(shade),
        Math.max(0.5, Math.round(span / 15)),
        v / 36,
      )
    }
    const triangles = T.ShapeUtils.triangulateShape(
      footprint.map((p) => new T.Vector2(p.x, p.z)),
      [],
    )
    for (const [a, b, c] of triangles) {
      const top = (i: number): [number, number, number] => [footprint[i].x, height, footprint[i].z]
      roofs.quad(top(a), top(b), top(c), top(c), tint)
    }
  }
  function building(x: number, z: number, w: number, h: number, d: number, tone: string, rng: () => number) {
    const left = x - w * 0.5,
      right = x + w * 0.5,
      front = z + d * 0.5,
      back = z - d * 0.5
    tower(
      [
        { x: left, z: front },
        { x: right, z: front },
        { x: right, z: back },
        { x: left, z: back },
      ],
      h,
      tone,
    )
    boxes.add(tone, x, h + 0.25, z, w + 0.28, 0.55, d + 0.28)
    if (h > 20) {
      boxes.add(tone, x, h + 1.7, z, w * 0.64, 2.9, d * 0.56)
      if (rng() > 0.65) {
        boxes.add(tone, x, h + 5, z, 0.35, 5.8, 0.35)
        signs.add('#ff496a', x, h + 8, z, 0.47, 0.45, 0.47)
      }
      if (rng() > 0.55 || theme.neon) {
        signs.add(theme.neon ? theme.edge : theme.signal, x, h - 0.5, z, w + 0.33, 0.19, d + 0.33)
        if (theme.neon || rng() > 0.6)
          signs.add(theme.neon ? theme.glow : '#a4d7ff', left + 0.4, h * 0.5, front, 0.31, h, 0.32)
      }
    }
  }
  for (const [i, building] of (route.buildings || []).entries()) {
    const points = building.points.map((p) => toLocal(path.origin, p))
    if (!points.some((p) => Math.hypot(p.x, p.z) < 460)) continue
    tower(points, building.height || 8, theme.towers[i % theme.towers.length])
  }
  const nearRoad = (x: number, z: number, radius: number) =>
    sections.some((chain) =>
      chain.some(
        (p) =>
          Math.abs(p.x - x) < p.half + radius &&
          Math.abs(p.z - z) < p.half + radius &&
          Math.hypot(p.x - x, p.z - z) < p.half + radius,
      ),
    )
  if (route.demo) {
    for (let row = -18; row < 78; row++)
      for (let col = -33; col <= 35; col++) {
        const rng = random(231 + (row + 18) * 29091 + (col + 33) * 74891)
        const x = anchor.x + col * 27 + (rng() - 0.5) * 10
        const z = anchor.z - row * 28 + (rng() - 0.5) * 12
        const w = 10 + rng() * 11,
          d = 10 + rng() * 11,
          h = 7 + Math.pow(rng(), 1.7) * 55
        const tone = theme.towers[Math.floor(rng() * theme.towers.length)]
        if (Math.hypot(x, z) > 410 || Math.hypot(x - anchor.x + 7, z - anchor.z + 270) < 32) continue
        if (nearRoad(x, z, 0.72 * Math.max(w, d) + 9)) continue
        const inView = Math.abs(x - anchor.x) < 45 && Math.abs(z - anchor.z + 135) < 115
        const nextToTower = Math.abs(z - anchor.z + 210) < 135 && Math.abs(x - anchor.x) < 105
        const elevation = inView ? Math.min(10, h) : nextToTower ? Math.min(42, h) : h
        building(x, z, w, elevation, d, tone, rng)
      }
    const cx = anchor.x - 9,
      cz = anchor.z - 270
    if (Math.hypot(cx, cz) < 425) {
      for (const x of [cx - 10, cx + 10]) {
        for (let tier = 0; tier < 6; tier++) {
          const height = tier === 0 ? 33 : 4.4,
            base = tier === 0 ? -2 : 31 + (tier - 1) * 4.4
          const radius = 6.9 - 0.81 * tier
          if (theme.voxel) boxes.add('#a5b8d1', x, base + height / 2, cz, radius * 2, height, radius * 2)
          else spires.add('#517599', x, base + height / 2, cz, radius, height, radius)
          for (let y = base + 0.5; y < base + height; y += 1.3) {
            const material = y + 1.3 >= base + height ? '#ffffff' : '#c2ddf9'
            if (theme.voxel) signs.add(material, x, y, cz, radius * 2 + 0.14, 0.19, radius * 2 + 0.14)
            else tops.add(material, x, y, cz, radius + 0.12, 0.25, radius + 0.12)
          }
          if (!theme.voxel)
            for (let k = 0; k < 12; k++) {
              const a = (k * Math.PI) / 6
              signs.add(
                '#d4f1ff',
                x + Math.sin(a) * radius,
                base + height / 2,
                cz + Math.cos(a) * radius,
                0.24,
                height,
                0.24,
              )
            }
        }
        spires.add('#dce7ef', x, 55.2, cz, 1.15, 5.5, 1.15)
        tops.add('#e8faff', x, 60.3, cz, 0.25, 9, 0.25)
        signs.add('#ff4674', x, 65, cz, 0.53, 0.64, 0.53)
      }
      boxes.add('#97a9bf', cx, 24, cz, 20, 2.1, 3)
      signs.add('#f4f6ff', cx, 24.7, cz + 1.51, 16, 0.33, 0.15)
    }
  }
  if (!route.demo) {
    const trees = random(422)
    for (let i = 0; i < 340; i++) {
      const x = trees() * 380 - 190,
        z = trees() * 380 - 190
      if (nearRoad(x, z, 9)) continue
      const size = trees() * 5 + 2
      const foliage = theme.voxel ? boxes : shrubs
      foliage.add(theme.leaves[i % 3], x, groundY + size * 0.45, z, size, size * 0.8, size)
    }
  }
  function verge() {
    for (let i = 1; i < main.length; i++) {
      const a = main[i - 1],
        b = main[i]
      if (a.tunnel || b.tunnel || a.bridge || b.bridge) continue
      for (const sign of [-1, 1]) {
        banks.quad(
          offset(a, sign * a.half, -a.y - 0.32),
          offset(b, sign * b.half, -b.y - 0.32),
          offset(b, sign * (b.half + 24), -b.y - 0.61),
          offset(a, sign * (a.half + 24), -a.y - 0.61),
          color(theme.ground, theme.night ? 0.73 : 1),
        )
      }
    }
    for (const p of main) {
      if (p.at % 4 !== 0 || p.tunnel || p.bridge || Math.abs(p.at) > route.meters + 45) continue
      for (const side of [-1, 1]) {
        const rand = random(Math.floor((p.at + 500) * 17 + side))
        const [x, , z] = offset(p, side * (p.half + 6 + rand() * 7), 0)
        if (nearRoad(x, z, 4)) continue
        if (
          !route.demo &&
          main.some((q) => Math.abs(p.at - q.at) > 17 && Math.hypot(q.x - p.x, q.z - p.z) < q.half + 6)
        )
          continue
        const h = 1.8 + rand() * 2.25
        const type = Math.floor(rand() * theme.leaves.length)
        const bark = theme.neon ? '#543653' : '#5b4945'
        const crown = theme.leaves[type]
        boxes.add(bark, x, (h + groundY) / 2, z, 0.24, h - groundY, 0.24)
        const size = 1 + rand() * 1.5
        for (let i = 0; i < (theme.detailed ? 2 : 1); i++) {
          const geometry = theme.voxel ? boxes : shrubs
          const radius = theme.detailed ? size * 0.56 : size
          geometry.add(
            i % 2 === 0 ? crown : theme.leaves[(type + 1) % 3],
            x + rand() * 2 - 1,
            h - i * 0.43,
            z + rand() * 2 - 1,
            radius,
            radius * 0.9,
            radius,
          )
        }
        if (theme.detailed && rand() > 0.84) {
          boxes.add('#735c4b', x + 1, h / 2 + 1, z + 1, 0.23, h + 5, 0.23)
          for (let i = 0; i < 8; i++) {
            const a = (i * Math.PI) / 4
            shrubs.add(
              crown,
              x + 1 + Math.sin(a) * 1.27,
              h + 3.38,
              z + 1 + Math.cos(a) * 1.27,
              0.43,
              0.24,
              1.93,
              a,
              0.2,
            )
          }
        }
        const [hedgeX, , hedgeZ] = offset(p, side * (p.half + 2.8), 0)
        const hedge = theme.voxel ? boxes : shrubs
        hedge.add(
          crown,
          hedgeX,
          -0.35,
          hedgeZ,
          1.67,
          (0.85 + rand() * 0.61) * (theme.detailed ? 0.56 : 1),
          3.08,
          -p.angle,
        )
        if (theme.detailed) {
          const cluster = (px: number, py: number, pz: number, radius: number) => {
            for (let i = 0; i < 2; i++) {
              const angle = p.angle + (i * Math.PI) / 2 + rand() * 0.7
              const dx = Math.cos(angle) * radius,
                dz = Math.sin(angle) * radius
              const shade = color(crown, theme.night ? 1.5 : 2.6)
              plants.quad(
                [px - dx, py - radius, pz - dz],
                [px + dx, py - radius, pz + dz],
                [px + dx, py + radius, pz + dz],
                [px - dx, py + radius, pz - dz],
                shade,
              )
            }
          }
          cluster(x, h, z, size * 1.76)
          cluster(hedgeX, 0.01, hedgeZ, 1.9 + rand())
        }
      }
    }
  }
  verge()
  const texture = theme.low ? null : facadeTexture(theme)
  if (!facades.addTo(group, { map: texture })) texture?.dispose()
  roofs.addTo(group)
  banks.addTo(group)
  if (theme.detailed) plants.addTo(group, { map: foliageTexture(), alphaTest: 0.36 })
  boxes.addTo(group, new T.BoxGeometry())
  shrubs.addTo(group, new T.IcosahedronGeometry(1, theme.low ? 0 : 1))
  spires.addTo(group, new T.CylinderGeometry(1, 1, 1, 12))
  tops.addTo(group, new T.CylinderGeometry(1, 1, 1, 12), false)
  signs.addTo(group, new T.BoxGeometry(), false)
}
