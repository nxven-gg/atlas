import { useEffect, useRef } from 'react'
import * as T from 'three'
import type { Route, Camera, Theme, Vehicle, VoiceEvent } from '../types'
import { disposeTree } from './geometry'
import { RoadPath, offset } from './path'
import { makeRoads } from './roads'
import { makeVehicle, type VehicleRig } from './vehicle'
import { makeScenery } from './scenery'
import { createSky, ThemeManager } from './themes'

export { ThemeManager } from './themes'

type Props = {
  route: Route
  progress: number
  speed?: number | null
  fixTimestamp?: number | null
  nextManeuverAt?: number
  nextEvent?: VoiceEvent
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
  const camera = new T.PerspectiveCamera(46, 1, 0.23, 950)
  const scene = new T.Scene()
  const road = new T.Group()
  let props = initial,
    look = ThemeManager.resolve(props.theme, props.night)
  let sky = createSky(scene, look),
    car: VehicleRig = makeVehicle(props.vehicle, look)
  let path!: RoadPath, anchor: number, enclosure: T.Group
  let progress = props.progress,
    yaw = 0,
    wheelAngle = 0,
    chassisRoll = 0
  let measuredAt = performance.now()
  let measuredProgress = props.progress
  let measuredSpeed = Math.max(0, props.speed ?? 0)
  let previousSpeed = measuredSpeed
  let pitch = angle(props.camera.pitch),
    distance = props.camera.distance,
    rotation = angle(props.camera.rotation)
  let width = 1,
    height = 1,
    request = 0,
    last = performance.now(),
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
    const dt = Math.min(0.1, Math.max(0.001, (time - last) / 1000))
    last = time
    const blend = 1 - Math.exp(-dt * 14)

    // Predictive dead-reckoning between 1 Hz GPS fixes eliminates visible car lag.
    const prevProgress = progress
    let targetProgress = props.progress
    const moving = Boolean(props.live && measuredSpeed > 0.8)
    if (moving) {
      const elapsed = Math.min(1.4, Math.max(0, (time - measuredAt) / 1000))
      const effective = elapsed <= 0.85 ? elapsed : 0.85 + (elapsed - 0.85) * 0.35
      targetProgress = Math.min(props.route.meters, measuredProgress + measuredSpeed * effective)
      // Avoid tiny backward snap from sub-4m GPS jitter while actively driving forward.
      if (targetProgress < progress && progress - targetProgress < 4) {
        targetProgress = progress
      }
    }
    const posBlend = 1 - Math.exp(-dt * 18)
    progress = T.MathUtils.lerp(progress, targetProgress, posBlend)
    if (Math.abs(targetProgress - progress) < 0.01) progress = targetProgress
    if (Math.abs(progress - anchor) > 115) remake()

    const p = path.at(progress)
    car.position.set(...offset(p, p.shift, 0.031))
    car.rotation.set(Math.atan(p.slope), -p.angle, 0, 'YXZ')

    // Animate wheels, subtle sporty lean, and brake glow
    const moved = Math.max(0, progress - prevProgress)
    if (car.userData.wheels?.length) {
      wheelAngle -= moved / (car.userData.wheelRadius || 0.35)
      for (const wheel of car.userData.wheels) wheel.rotation.x = wheelAngle
    }

    const overhead = props.camera.overhead
    const lookDistance = Math.min(48, Math.max(20, 20 + measuredSpeed * 1.45))
    const nearAhead = path.at(progress + 18)
    const farAhead = path.at(progress + lookDistance)
    const nearTurn = Math.atan2(Math.sin(nearAhead.angle - p.angle), Math.cos(nearAhead.angle - p.angle))
    const farTurn = Math.atan2(Math.sin(farAhead.angle - p.angle), Math.cos(farAhead.angle - p.angle))
    const turn = Math.abs(farTurn) > Math.abs(nearTurn) ? farTurn : nearTurn

    const distToManeuver = (props.nextManeuverAt ?? Infinity) - progress
    const isRealTurn =
      props.nextEvent &&
      props.nextEvent !== 'straight' &&
      props.nextEvent !== 'arrived' &&
      props.nextEvent !== 'change-lane'
    const maneuverApproach =
      !overhead && isRealTurn && distToManeuver > 0 && distToManeuver < 145
        ? 1 - T.MathUtils.clamp((distToManeuver - 16) / 129, 0, 1)
        : 0

    if (car.userData.chassis) {
      const targetRoll = T.MathUtils.clamp(-nearTurn * Math.min(1, measuredSpeed / 16) * 0.14, -0.07, 0.07)
      chassisRoll = T.MathUtils.lerp(chassisRoll, targetRoll, blend)
      car.userData.chassis.rotation.z = chassisRoll
    }
    if (car.userData.brakeMat) {
      const braking =
        (props.live && previousSpeed - measuredSpeed > 1.2) || (maneuverApproach > 0.55 && measuredSpeed > 6)
      car.userData.brakeMat.color.set(braking ? '#ff2a4b' : '#d91636')
    }

    const freeCam = !overhead && Math.abs(props.camera.rotation) < 1
    const focus = freeCam ? Math.max(Math.min(1, Math.abs(turn) * 0.85), maneuverApproach * 0.9) : 0
    const targetPitch = angle(overhead ? 88 : Math.min(64, props.camera.pitch + 15 * focus))
    const targetDist =
      (overhead ? 3.25 : 1) * props.camera.distance + (freeCam ? maneuverApproach * 5.2 : 0)
    pitch = T.MathUtils.lerp(pitch, targetPitch, blend)
    distance = T.MathUtils.lerp(distance, targetDist, blend)
    rotation = blendAngle(rotation, angle(props.camera.rotation), blend)
    yaw = blendAngle(yaw, p.angle + turn * 0.36 * focus, blend)

    const behind = path.at(progress - distance * 0.65)
    const tunnel = p.tunnel || behind.tunnel
    const cutaway = overhead || Math.abs(rotation) > 0.31 || distance > 17 || pitch > angle(24)
    enclosure.visible = !cutaway
    const bearing = blendAngle(yaw, behind.angle, 0.14) + rotation
    const horizontal = Math.cos(pitch) * distance
    camera.position.copy(car.position)
    camera.position.x -= Math.sin(bearing) * horizontal
    camera.position.z += Math.cos(bearing) * horizontal
    camera.position.y += Math.sin(pitch) * distance + 0.62
    if (tunnel && !cutaway) camera.position.y = Math.min(camera.position.y, behind.y + 6.5)
    const fraction = overhead ? 0.55 : width < height ? 0.63 : 0.665
    const lift = Math.atan((fraction - 0.5) * 2 * Math.tan(angle(camera.fov) / 2))
    const viewPitch = Math.atan2(camera.position.y - car.position.y - 0.65, horizontal) - lift
    camera.rotation.set(-viewPitch, -bearing, 0, 'YXZ')
    sky.position.copy(camera.position)
    renderer.render(scene, camera)

    const predicting = moving && time - measuredAt < 1500
    if (predicting || time < settle || Math.abs(progress - targetProgress) > 0.01) schedule()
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
      const movement = props.progress !== next.progress || props.fixTimestamp !== next.fixTimestamp
      const speedChanged = props.speed !== next.speed
      props = next
      if (!context && !rebuild && !paint && !zoom && !movement && !speedChanged) return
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
      const jump = reroute || Math.abs(progress - props.progress) > 75
      if (jump || movement || speedChanged) {
        const now = performance.now()
        previousSpeed = measuredSpeed
        const derivedSpeed =
          !jump && props.live && now - measuredAt > 150 && now - measuredAt < 4000
            ? Math.max(0, (props.progress - measuredProgress) / ((now - measuredAt) / 1000))
            : 0
        measuredSpeed = Math.min(48, Math.max(0, props.speed ?? derivedSpeed))
        measuredProgress = props.progress
        measuredAt = now
      }
      if (jump) progress = props.progress
      if (jump || rebuild || context) remake()
      if (jump) yaw = path.at(progress).angle
      if (zoom || movement || context || speedChanged) settle = performance.now() + 1200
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
