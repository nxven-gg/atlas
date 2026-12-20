import type { Camera } from '../types'

const unit = (x: number) => Math.max(0, Math.min(1, x))
function smooth(x: number) {
  const t = unit(x)
  return t * t * (3 - 2 * t)
}

// Change perspective only. Keep the car, stop signals, junctions and
// distance readout on the same route coordinates.
export function followFraming(camera: Camera, portrait: boolean, speed: number, remaining: number) {
  const follow = !camera.overhead && Math.abs(camera.rotation) < 1
  const fast = follow ? smooth((speed - 8) / 21) : 0
  const reach = 150 + 400 * fast
  const approach = follow ? smooth((reach - remaining) / (reach - 18)) : 0
  const close = follow ? smooth((95 - remaining) / 75) : 0
  // Lower the viewing angle near the stop line so the last few metres
  // occupy less screen space. Pull back earlier at motorway speeds.
  const zoom = follow ? smooth((300 - remaining) / 200) : 0
  const tilt = follow ? (portrait ? 7 : 5) + 3 * fast + 6 * close : 0
  return {
    pitch: camera.overhead ? 88 : Math.max(12, Math.min(64, camera.pitch - tilt)),
    distance: camera.overhead ? camera.distance * 3.25 : camera.distance + 8 * fast + 5 * approach - 6 * fast * zoom,
    approach,
  }
}
