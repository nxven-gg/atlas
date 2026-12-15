import { useEffect, useRef } from 'react'
import * as T from 'three'
import type { Route, Camera, Theme, Vehicle } from '../types'
import { disposeTree } from './geometry'
import { RoadPath, offset } from './path'
import { makeRoads } from './roads'
import { makeVehicle } from './vehicle'
import { makeScenery } from './scenery'
import { createSky, ThemeManager } from './themes'

export { ThemeManager } from './themes'

type Props = {
  route: Route
  progress: number
  live?: boolean
  camera: Camera
  vehicle: Vehicle
  theme: Theme
  night: boolean
  onError: () => void
}

const angle = T.MathUtils.degToRad
const blendAngle = (a: number, b: number, t: number) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * t

function setup(canvas: HTMLCanvasElement, initial: Props) {
  const renderer = new T.WebGLRenderer({
    canvas,
    antialias: true,
    powerPreference: 'high-performance',
    alpha: false,
  })
  const camera = new T.PerspectiveCamera(46, 1, 0.23, 850)
  const scene = new T.Scene()
  const road = new T.Group()
  let props = initial,
    look = ThemeManager.resolve(props.theme, props.night)
  let sky = createSky(scene, look),
    car = makeVehicle(props.vehicle, look)
  let path!: RoadPath, anchor: number, enclosure: T.Group
  let progress = props.progress,
    yaw = 0
  let lastMove = 0
  let glideStart = progress
  let glideDuration = 0
  let pitch = angle(props.camera.pitch),
    distance = props.camera.distance,
    rotation = angle(props.camera.rotation)
  let width = 1,
    height = 1,
    request = 0,
    last = 0,
    settle = 0,
    disposed = false
  scene.add(road, car)

  function remake() {
    disposeTree(road)
    anchor = Math.round(progress / 140) * 140
    path = new RoadPath(props.route, anchor)
    const result = makeRoads(road, props.route, path, anchor, look)
    enclosure = result.enclosure
    makeScenery(road, props.route, path, look, result.sections)
  }

  function draw(time: number) {
    request = 0
    if (disposed || document.hidden || !width || !height) return
    const dt = Math.min(0.18, (time - last) / 1000)
    last = time
    const blend = 1 - Math.exp(-dt * 12)
    if (glideDuration > 0) {
      // Distribute intermittent GPS updates across frames, stopping at the measured point.
      const fraction = T.MathUtils.clamp((time - lastMove) / glideDuration, 0, 1)
      progress = T.MathUtils.lerp(glideStart, props.progress, fraction)
      if (fraction >= 1) glideDuration = 0
    } else {
      progress = T.MathUtils.lerp(progress, props.progress, blend)
    }
    if (Math.abs(props.progress - progress) < 0.01) progress = props.progress
    if (Math.abs(progress - anchor) > 95) remake()
    const p = path.at(progress)
    car.position.set(...offset(p, p.shift, 0.031))
    car.rotation.set(Math.atan(p.slope), -p.angle, 0, 'YXZ')
    const overhead = props.camera.overhead
    const ahead = path.at(progress + 14)
    const turn = Math.atan2(Math.sin(ahead.angle - p.angle), Math.cos(ahead.angle - p.angle))
    const focus = !overhead && Math.abs(props.camera.rotation) < 1 ? Math.min(1, Math.abs(turn) * 0.78) : 0
    const targetPitch = angle(overhead ? 88 : Math.min(65, props.camera.pitch + 16 * focus))
    pitch = T.MathUtils.lerp(pitch, targetPitch, blend)
    distance = T.MathUtils.lerp(distance, (overhead ? 3.25 : 1) * props.camera.distance, blend)
    rotation = blendAngle(rotation, angle(props.camera.rotation), blend)
    yaw = blendAngle(yaw, p.angle + turn * 0.32 * focus, blend)
    const behind = path.at(progress - distance * 0.65)
    const tunnel = p.tunnel || behind.tunnel
    const cutaway = overhead || Math.abs(rotation) > 0.31 || distance > 17 || pitch > angle(24)
    enclosure.visible = !cutaway
    const bearing = blendAngle(yaw, behind.angle, 0.16) + rotation
    const horizontal = Math.cos(pitch) * distance
    camera.position.copy(car.position)
    camera.position.x -= Math.sin(bearing) * horizontal
    camera.position.z += Math.cos(bearing) * horizontal
    camera.position.y += Math.sin(pitch) * distance + 0.62
    if (tunnel && !cutaway) camera.position.y = Math.min(camera.position.y, behind.y + 6.5)
    const fraction = overhead ? 0.55 : width < height ? 0.625 : 0.665
    const lift = Math.atan((fraction - 0.5) * 2 * Math.tan(angle(camera.fov) / 2))
    const viewPitch = Math.atan2(camera.position.y - car.position.y - 0.65, horizontal) - lift
    camera.rotation.set(-viewPitch, -bearing, 0, 'YXZ')
    sky.position.copy(camera.position)
    renderer.render(scene, camera)
    if (time < settle || Math.abs(progress - props.progress) > 0.01) schedule()
  }
  function schedule() {
    if (!request && !disposed) request = requestAnimationFrame(draw)
  }
  function resize() {
    const box = canvas.getBoundingClientRect()
    width = Math.round(box.width)
    height = Math.round(box.height)
    if (!width || !height) return
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2, Math.sqrt(2400000 / (width * height))))
    renderer.setSize(width, height, false)
    camera.aspect = width / height
    camera.fov = width < height ? 67 : 52
    camera.updateProjectionMatrix()
    schedule()
  }
  const lost = (event: Event) => {
    event.preventDefault()
    props.onError()
  }
  canvas.addEventListener('webglcontextlost', lost)
  const observer = new ResizeObserver(resize)
  observer.observe(canvas)
  document.addEventListener('visibilitychange', schedule)
  remake()
  yaw = path.at(progress).angle
  settle = performance.now() + 650
  resize()

  return {
    update(next: Props) {
      const reroute = props.route.points !== next.route.points
      const context = props.route !== next.route
      const rebuild = props.theme !== next.theme || props.night !== next.night
      const paint = props.vehicle.color !== next.vehicle.color || props.vehicle.model !== next.vehicle.model
      const zoom = props.camera !== next.camera
      const movement = props.progress !== next.progress
      props = next
      if (!context && !rebuild && !paint && !zoom && !movement) return
      if (rebuild) {
        scene.remove(road, car)
        disposeTree(scene)
        look = ThemeManager.resolve(props.theme, props.night)
        sky = createSky(scene, look)
        scene.add(road, car)
      }
      if (rebuild || paint) {
        scene.remove(car)
        disposeTree(car)
        car = makeVehicle(props.vehicle, look)
        scene.add(car)
      }
      const jump = reroute || Math.abs(progress - props.progress) > 80
      if (jump || movement) {
        const now = performance.now()
        glideStart = progress
        glideDuration = props.live && !jump && props.progress > progress ? Math.min(now - lastMove, 850) : 0
        lastMove = now
      }
      if (jump) progress = props.progress
      if (jump || rebuild || context) remake()
      if (jump) yaw = path.at(progress).angle
      if (zoom || movement || context) settle = performance.now() + Math.max(650, glideDuration + 300)
      schedule()
    },
    dispose() {
      disposed = true
      if (request) cancelAnimationFrame(request)
      observer.disconnect()
      document.removeEventListener('visibilitychange', schedule)
      canvas.removeEventListener('webglcontextlost', lost)
      disposeTree(scene)
      renderer.dispose()
    },
  }
}

export function DrivingScene(props: Props) {
  const canvas = useRef<HTMLCanvasElement | null>(null)
  const world = useRef<ReturnType<typeof setup> | null>(null)
  useEffect(() => {
    try {
      world.current = setup(canvas.current!, props)
    } catch (error) {
      console.error('Could not initialize the 3D renderer', error)
      props.onError()
    }
    return () => {
      world.current?.dispose()
      world.current = null
    }
  }, [])
  useEffect(() => {
    world.current?.update(props)
  }, [props])
  return (
    <canvas
      ref={canvas}
      className="driving-scene"
      aria-label="3D driving view"
      style={{ width: '100%', height: '100%', display: 'block' }}
    />
  )
}
