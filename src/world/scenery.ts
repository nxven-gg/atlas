import * as T from 'three'
import type { Look } from './themes'
import type { RoadPath, CrossSection } from './path'
import { canvasMap, random } from './geometry'

// A seamless print below the road. Reuse it across road rebuilds and keep
// world-space UVs so the pattern remains still when the local origin moves.
export function makeGround(theme: Look) {
  const texture = canvasMap(1024, 1024, ctx => {
    const rng = random(732)
    ctx.fillStyle = theme.ground
    ctx.fillRect(0, 0, 1024, 1024)
    ctx.fillStyle = ctx.strokeStyle = theme.ink
    if (theme.voxel || theme.low) {
      const cell = theme.voxel ? 32 : 128
      for (let y = 0; y < 1024; y += cell) {
        for (let x = 0; x < 1024; x += cell) {
          ctx.globalAlpha = rng() * (theme.voxel ? 0.22 : 0.11)
          ctx.fillRect(x, y, cell, cell)
          if (theme.low) {
            ctx.beginPath()
            ctx.moveTo(x, y)
            ctx.lineTo(x + cell, y + cell)
            ctx.lineTo(x, y + cell)
            ctx.fill()
          } else if (rng() > 0.8) {
            ctx.fillRect(x + 6, y + 8, 12, 5)
            ctx.fillRect(x + 14, y + 16, 9, 5)
          }
        }
      }
    } else if (theme.neon) {
      for (let i = 0; i < 1024; i += 64) {
        ctx.globalAlpha = i % 256 ? 0.24 : 0.48
        ctx.fillRect(i, 0, 1.6, 1024)
        ctx.fillRect(0, i, 1024, 1.6)
        for (let j = 0; j < 1024; j += 64) {
          ctx.fillRect(i - 4, j, 10, 2)
          ctx.fillRect(i, j - 4, 2, 10)
        }
      }
    } else {
      for (let i = -10; i < 62; i++) {
        ctx.beginPath()
        for (let x = 0; x <= 1024; x += 4) {
          const u = x * Math.PI / 512, t = i * Math.PI / 25
          const y = i * 20.48 + 75 * Math.sin(u+t) + 48 * Math.cos(2*u-t) + 15 * Math.sin(4*u+t)
          ctx.lineTo(x, y)
        }
        ctx.globalAlpha = i % 5 ? 0.16 : 0.28
        ctx.lineWidth = i % 5 ? 1.3 : 2.3
        ctx.stroke()
      }
    }
  })
  texture.repeat.set(16, 16)
  if (theme.voxel) texture.magFilter = T.NearestFilter
  return new T.Mesh(new T.PlaneGeometry(1600, 1600), new T.MeshBasicMaterial({ map: texture }))
}

export function positionGround(
  ground: ReturnType<typeof makeGround>, path: RoadPath, sections: CrossSection[][],
) {
  ground.renderOrder = -3
  ground.rotation.x = -Math.PI / 2
  ground.position.y = sections.some(chain => chain.some(p => p.y < -1)) ? -30 : -0.5
  ground.material.map!.offset.set((path.origin.lon * 1110) % 1, (path.origin.lat * 1111.95) % 1)
}
