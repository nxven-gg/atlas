import { useEffect, useRef } from 'react'
import * as T from 'three'
import type { Route, Camera, Theme, Vehicle, VoiceEvent } from '../types'
import type { Driver } from '../share/relative'
import { disposeTree } from './geometry'
import { RoadPath, offset } from './path'
import { followFraming } from './framing'
import { makeRoads } from './roads'
import { makeVehicle, type VehicleRig } from './vehicle'
import { makeGround, positionGround } from './scenery'
import { displayProgress } from '../navigation/motion'
import { createSky, ThemeManager } from './themes'

export { ThemeManager } from './themes'

type Props = {
  drivers: Driver[]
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
  renderer.localClippingEnabled = true
  const camera = new T.PerspectiveCamera(46, 1, 0.23, 950)
  const scene = new T.Scene()
  const road = new T.Group()
  let props = initial,
    look = ThemeManager.resolve(props.theme, props.night)
  let sky = createSky(scene, look),
    car: VehicleRig = makeVehicle(props.vehicle, look)
  let path!: RoadPath, anchor: number, enclosure: T.Group
  let cutAway: ReturnType<typeof makeRoads>['cutAway']
  let beacons: ReturnType<typeof makeRoads>['beacons']
  let progress = props.progress,
    yaw = 0,
    wheelAngle = 0,
    chassisRoll = 0
  let ground = makeGround(look)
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
  scene.add(road, car, ground)

  const drivers = new Map<string, { model: VehicleRig; at: number }>()
  function updateDrivers(dt: number) {
    const visible = new Set<string>()
    for (const driver of props.drivers) {
      const at = driver.at
      if (at == null || Math.abs(at-progress) < 5 || at-progress > 390 || progress-at > 85) continue
      visible.add(driver.id)
      let peer = drivers.get(driver.id)
      if (!peer) {
        const model = makeVehicle({ model: 'suv', color: '#00d3b4' }, look)
        const pointer = new T.Mesh(new T.ConeGeometry(0.45, 0.7, 4), new T.MeshBasicMaterial({ color: '#00ffdc' }))
        pointer.position.y = 2.8
        pointer.rotation.z = Math.PI
        model.add(pointer)
        scene.add(model)
        drivers.set(driver.id, peer = { model, at })
      }
      // Ease between reported fixes. Never extrapolate through a junction.
      peer.at = Math.abs(peer.at-at) > 65 ? at : T.MathUtils.lerp(peer.at, at, 1-Math.exp(-dt*6))
      const spot = path.at(peer.at)
      peer.model.visible = Math.abs(peer.at-progress) >= 5
      peer.model.position.set(...offset(spot, 0, 0.035))
      peer.model.rotation.set(Math.atan(spot.slope), -spot.angle, 0, 'YXZ')
    }
    for (const [id, peer] of drivers) if (!visible.has(id)) {
      scene.remove(peer.model)
      disposeTree(peer.model)
      drivers.delete(id)
    }
  }

  function remake() {
    disposeTree(road)
    anchor = Math.round(progress / 140) * 140
    path = new RoadPath(props.route, anchor)
    const result = makeRoads(road, props.route, path, anchor, look)
    enclosure = result.enclosure
    beacons = result.beacons
    cutAway = result.cutAway
    positionGround(ground, path, result.sections)
  }

  function draw(time: number) {
    request = 0
    if (disposed || document.hidden || !width || !height) return
    const dt = Math.min(0.1, Math.max(0.001, (time - last) / 1000))
    last = time
    const blend = 1 - Math.exp(-dt * 14)

    const prevProgress = progress
    const moving = Boolean(props.live && props.fixTimestamp && measuredSpeed > 0.8)
    let targetProgress = moving ? displayProgress(props) : props.progress
    if (moving && progress > targetProgress && progress - targetProgress < 3)
      targetProgress = progress
    const error = targetProgress - progress
    // Catch up immediately on delayed fixes, easing only small GPS corrections.
    progress = Math.abs(error) > 9 ? targetProgress : progress + error * (1 - Math.exp(-dt * 28))
    if (Math.abs(progress - targetProgress) < 0.01) progress = targetProgress
    if (Math.abs(progress - anchor) > 115) remake()

    const p = path.at(progress)
    car.position.set(...offset(p, 0, 0.031))
    car.rotation.set(Math.atan(p.slope), -p.angle, 0, 'YXZ')

    updateDrivers(dt)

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
    const portrait = width < height
    const framing = followFraming(props.camera, portrait, measuredSpeed, isRealTurn ? distToManeuver : Infinity)
    const maneuverApproach = framing.approach

    if (car.userData.chassis) {
      const targetRoll = T.MathUtils.clamp(-nearTurn * Math.min(1, measuredSpeed / 16) * 0.14, -0.07, 0.07)
      chassisRoll = T.MathUtils.lerp(chassisRoll, targetRoll, blend)
      car.userData.chassis.rotation.z = chassisRoll
    }
    if (car.userData.brakeMat) {
      const braking =
        (props.live && previousSpeed - measuredSpeed > 1.2) || (distToManeuver < 80 && maneuverApproach > 0.55 && measuredSpeed > 6)
      car.userData.brakeMat.color.set(braking ? '#ff2a4b' : '#d91636')
    }

    const freeCam = !overhead && Math.abs(props.camera.rotation) < 1
    const focus = freeCam ? Math.max(Math.min(1, Math.abs(turn) * 0.85), maneuverApproach * 0.9) : 0
    pitch = T.MathUtils.lerp(pitch, angle(framing.pitch), blend)
    distance = T.MathUtils.lerp(distance, framing.distance, blend)
    rotation = blendAngle(rotation, angle(props.camera.rotation), blend)
    yaw = blendAngle(yaw, p.angle + T.MathUtils.clamp(turn * 0.24 * focus, -0.42, 0.42), blend)

    const behind = path.at(progress - distance * 0.65)
    const tunnel = p.tunnel || behind.tunnel
    const cutaway = overhead || Math.abs(rotation) > 0.31 || distance > 17 || pitch > angle(24)
    enclosure.visible = !cutaway
    const bearing = yaw + rotation
    cutAway(car.position, bearing)
    const horizontal = Math.cos(pitch) * distance
    camera.position.copy(car.position)
    camera.position.x -= Math.sin(bearing) * horizontal
    camera.position.z += Math.cos(bearing) * horizontal
    camera.position.y += Math.sin(pitch) * distance + 0.62
    if (tunnel && !cutaway) camera.position.y = Math.min(camera.position.y, behind.y + 6.5)
    const fraction = overhead ? 0.5 : portrait ? 0.57 : height < 621 ? 0.56 : 0.54
    const lift = Math.atan((fraction - 0.5) * 2 * Math.tan(angle(camera.fov) / 2))
    const viewPitch = Math.atan2(camera.position.y - car.position.y - 0.65, horizontal) - lift
    camera.rotation.set(-viewPitch, -bearing, 0, 'YXZ')
    // Keep the next sign legible at distance without enlarging later turns
    // or showing an arrow at a junction already passed.
    for (const { at, sign } of beacons) {
      const ahead = at - progress
      const next = at === props.nextManeuverAt
      sign.visible = ahead >= 0 && (next || ahead < 100)
      if (!sign.visible) continue
      const highlight = next && freeCam
      const size = highlight ? Math.max(3.4, camera.position.distanceTo(sign.position) * 0.065) : 3.4
      sign.scale.set(size, size, 1)
      // Float the distant guidance icon above the streetlights, then
      // settle it back onto the junction during the approach.
      sign.center.y = highlight ? 0.1 - 0.54 * T.MathUtils.smoothstep(ahead, 80, 210) : 0.1
      sign.material.depthTest = !highlight
      sign.material.opacity = 1 - T.MathUtils.smoothstep(ahead, next ? 430 : 65, next ? 540 : 100)
    }
    sky.position.copy(camera.position)
    renderer.render(scene, camera)

    const predicting = moving && Date.now() - props.fixTimestamp! < 1300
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
      const sharedCars = props.drivers !== next.drivers
      const zoom = props.camera !== next.camera
      const movement = props.progress !== next.progress || props.fixTimestamp !== next.fixTimestamp
      const speedChanged = props.speed !== next.speed
      const maneuverChanged = props.nextManeuverAt !== next.nextManeuverAt || props.nextEvent !== next.nextEvent
      props = next
      if (!sharedCars && !context && !rebuild && !paint && !zoom && !movement && !speedChanged && !maneuverChanged) return
      if (rebuild) {
        scene.remove(road, car)
        disposeTree(scene)
        drivers.clear()
        look = ThemeManager.resolve(props.theme, props.night)
        sky = createSky(scene, look)
        ground = makeGround(look)
        scene.add(road, car, ground)
      }
      if (rebuild || paint) {
        scene.remove(car)
        disposeTree(car)
        car = makeVehicle(props.vehicle, look)
        scene.add(car)
      }
      const jump = reroute || Math.abs(progress - props.progress) > 75
      if (jump || movement || speedChanged) {
        previousSpeed = measuredSpeed
        measuredSpeed = Math.min(55, Math.max(0, props.speed ?? 0))
      }
      if (jump) progress = props.progress
      if (jump || rebuild || context) remake()
      if (jump) yaw = path.at(progress).angle
      if (sharedCars || zoom || movement || context || speedChanged || maneuverChanged) settle = performance.now() + 1200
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
