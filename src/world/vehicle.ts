import * as T from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import type { Vehicle } from '../types'
import type { Look } from './themes'
import { canvasMap } from './geometry'

type Slice = [number, number, number, number]

export type VehicleRig = T.Group & {
  userData: {
    wheels?: T.Object3D[]
    wheelRadius?: number
    chassis?: T.Group
    brakeMat?: T.MeshBasicMaterial
  }
}

function shell(slices: Slice[], block: boolean) {
  const positions: number[] = []
  const faces: number[] = []
  const profile = block
    ? [
        [-1, 0],
        [-1, 1],
        [1, 1],
        [1, 0],
      ]
    : [
        [-0.86, 0],
        [-0.98, 0.18],
        [-1.02, 0.45],
        [-1.0, 0.72],
        [-0.94, 0.89],
        [-0.8, 0.985],
        [-0.48, 1.005],
        [0, 1.015],
        [0.48, 1.005],
        [0.8, 0.985],
        [0.94, 0.89],
        [1.0, 0.72],
        [1.02, 0.45],
        [0.98, 0.18],
        [0.86, 0],
      ]
  const n = profile.length
  for (const [index, [z, w, bottom, top]] of slices.entries()) {
    for (const [x, y] of profile) positions.push(x * w, bottom + (top - bottom) * y, z)
    if (!index) continue
    for (let i = 0; i < n; i++) {
      const here = index * n + i,
        next = index * n + ((i + 1) % n)
      faces.push(here - n, here, next, next, next - n, here - n)
    }
  }
  const end = (slices.length - 1) * n
  for (let i = 1; i < n - 1; i++) faces.push(0, i, i + 1, end, end + i + 1, end + i)
  const geo = new T.BufferGeometry()
  geo.setAttribute('position', new T.Float32BufferAttribute(positions, 3))
  geo.setIndex(faces)
  geo.computeVertexNormals()
  return geo
}

function autoFinish(color: string, glass = false, daylight = false) {
  const material = new T.MeshPhongMaterial({
    color,
    shininess: glass ? 120 : 88,
    specular: glass ? '#dcecff' : daylight ? '#7a8aa8' : '#d6e6ff',
  })
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <opaque_fragment>',
      `
      vec3 viewDir = normalize(vViewPosition);
      vec3 r = reflect(-viewDir, normal);
      vec3 skyCoat = mix(vec3(.01,.02,.04), vec3(.14,.26,.46), smoothstep(.02,.88,r.y));
      float streak = 1. - smoothstep(0., .022, abs(r.y - .22 + .03 * r.x));
      float fresnel = pow(1. - clamp(dot(viewDir, normal), 0., 1.), 2.4);
      outgoingLight = mix(outgoingLight, skyCoat, ${glass ? '.68' : '.14'} + fresnel * ${glass ? '.28' : '.32'})
        + streak * vec3(.28, .42, .62) + smoothstep(.78, .98, abs(r.x)) * .11;
      #include <opaque_fragment>
    `,
    )
  }
  material.customProgramCacheKey = () => (glass ? 'atlas-glass-v2' : 'atlas-paint-v2')
  return material
}

function createWheel(
  radius: number,
  width: number,
  side: number,
  block: boolean,
  rubber: T.Material,
  rim: T.Material,
  dark: T.Material,
  caliper: T.Material,
) {
  const wheel = new T.Group()
  if (block) {
    const tire = new T.Mesh(new T.BoxGeometry(width, radius * 2, radius * 2), rubber)
    const hub = new T.Mesh(new T.BoxGeometry(0.02, radius * 1.15, radius * 1.15), rim)
    hub.position.x = (width * 0.5 + 0.008) * side
    wheel.add(tire, hub)
    return wheel
  }
  const tire = new T.Mesh(new T.CylinderGeometry(radius, radius, width, 24).rotateZ(Math.PI / 2), rubber)
  const outerRim = new T.Mesh(
    new T.CylinderGeometry(radius * 0.72, radius * 0.72, width + 0.014, 20).rotateZ(Math.PI / 2),
    rim,
  )
  const innerBarrel = new T.Mesh(
    new T.CylinderGeometry(radius * 0.61, radius * 0.61, width + 0.02, 18).rotateZ(Math.PI / 2),
    dark,
  )
  const centerCap = new T.Mesh(
    new T.CylinderGeometry(radius * 0.16, radius * 0.16, width + 0.032, 12).rotateZ(Math.PI / 2),
    rim,
  )
  wheel.add(tire, outerRim, innerBarrel, centerCap)

  // Split 5-spoke performance alloy design
  const spokeGeos: T.BufferGeometry[] = []
  for (let i = 0; i < 5; i++) {
    const baseAngle = (i * Math.PI * 2) / 5
    for (const spread of [-0.14, 0.14]) {
      const spoke = new T.BoxGeometry(0.022, radius * 0.66, 0.032)
      spoke.translate(0, radius * 0.31, 0)
      spoke.rotateX(baseAngle + spread)
      spoke.translate((width * 0.5 + 0.006) * side, 0, 0)
      spokeGeos.push(spoke)
    }
  }
  const spokesMesh = new T.Mesh(mergeGeometries(spokeGeos), rim)
  spokeGeos.forEach((g) => g.dispose())
  wheel.add(spokesMesh)

  // Colored performance brake caliper visible inside rim
  const pad = new T.Mesh(new T.BoxGeometry(0.03, radius * 0.42, radius * 0.24), caliper)
  pad.position.set((width * 0.45) * side, radius * 0.04, -radius * 0.28)
  wheel.add(pad)

  return wheel
}

export function makeVehicle(vehicle: Vehicle, look: Look): VehicleRig {
  const group = new T.Group() as VehicleRig
  const chassis = new T.Group()
  group.add(chassis)

  const block = look.voxel
  const model = vehicle.model || 'sport'
  const isSuv = model === 'suv'
  const isSedan = model === 'sedan'
  const isSuper = model === 'supercar'

  const raised = isSuv ? 0.21 : isSuper ? -0.05 : isSedan ? 0.03 : 0
  const deck = 0.89 + raised
  const roof = isSuv ? 1.72 : isSuper ? 1.18 : isSedan ? 1.42 : 1.32
  const wheelRadius = isSuv ? 0.4 : isSuper ? 0.345 : 0.345
  const wheelWidth = isSuper ? 0.29 : isSuv ? 0.27 : 0.25

  const dark = new T.MeshPhongMaterial({ color: '#111722', shininess: 78 })
  const carbon = new T.MeshPhongMaterial({ color: '#1b2230', shininess: 92, specular: '#6b7d99' })
  const paint =
    look.detailed || look.neon
      ? autoFinish(vehicle.color, false, look.daylight)
      : new T.MeshPhongMaterial({ color: vehicle.color, shininess: 75, flatShading: look.low })
  const rim = new T.MeshPhongMaterial({ color: '#c4d0e0', shininess: 110, specular: '#ffffff' })
  const caliper = new T.MeshBasicMaterial({ color: '#ff2b44' })
  const rubber = new T.MeshBasicMaterial({ color: '#11131a' })
  const window = autoFinish(look.neon ? '#0e0c30' : '#0c1522', true, look.daylight)
  const brakeMat = new T.MeshBasicMaterial({ color: '#e6183a' })
  const led = new T.MeshBasicMaterial({ color: '#ffd0c4' })
  const head = new T.MeshBasicMaterial({ color: '#e8fdff' })
  const chrome = new T.MeshPhongMaterial({ color: '#d8e3f2', shininess: 120 })

  const parts = new Map<T.Material, T.BufferGeometry[]>()
  function add(mat: T.Material, geo: T.BufferGeometry) {
    if (!parts.has(mat)) parts.set(mat, [])
    geo.deleteAttribute('uv')
    parts.get(mat)!.push(geo.index ? geo.toNonIndexed() : geo)
  }
  function box(
    mat: T.Material,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    rotZ = 0,
    rotX = 0,
  ) {
    const shape = new T.BoxGeometry(w, h, d)
    if (rotX) shape.rotateX(rotX)
    if (rotZ) shape.rotateZ(rotZ)
    shape.translate(x, y, z)
    add(mat, shape)
  }

  if (block) {
    box(paint, 0, 0.56 + raised / 2, 0, 1.98, 0.72 + raised, 4.46)
    box(window, 0, (deck + roof) / 2, 0.14, 1.72, roof - deck, 2.38)
    box(paint, 0, roof, 0.14, 1.76, 0.12, 2.44)
    for (const x of [-0.83, 0.83]) box(paint, x, (deck + roof) / 2, 0.2, 0.09, roof - deck, 0.14)
  } else {
    // Sculpted lower body shell tailored per model
    const bodySlices: Slice[] = isSuper
      ? [
          [-2.42, 0.78, 0.18, 0.45],
          [-2.08, 1.0, 0.15, 0.63],
          [-1.5, 1.06, 0.14, deck - 0.05],
          [-0.65, 1.0, 0.15, deck - 0.02],
          [0.35, 1.03, 0.15, deck + 0.03],
          [1.38, 1.12, 0.16, deck + 0.08],
          [1.92, 1.08, 0.19, deck + 0.06],
          [2.24, 0.98, 0.22, deck],
          [2.34, 0.88, 0.26, deck - 0.06],
        ]
      : isSuv
        ? [
            [-2.32, 0.84, 0.34, 0.78],
            [-2.05, 1.01, 0.28, 0.96],
            [-1.55, 1.06, 0.26, deck - 0.02],
            [-0.7, 1.02, 0.26, deck + 0.02],
            [0.35, 1.02, 0.26, deck + 0.03],
            [1.42, 1.06, 0.26, deck + 0.05],
            [1.92, 1.04, 0.28, deck + 0.04],
            [2.18, 0.97, 0.32, deck - 0.01],
            [2.28, 0.88, 0.38, deck - 0.07],
          ]
        : isSedan
          ? [
              [-2.36, 0.78, 0.24, 0.62],
              [-2.06, 0.96, 0.18, 0.78],
              [-1.55, 1.01, 0.17, deck - 0.03],
              [-0.68, 0.96, 0.17, deck + 0.01],
              [0.4, 0.96, 0.17, deck + 0.02],
              [1.44, 1.02, 0.18, deck + 0.05],
              [1.94, 0.99, 0.2, deck + 0.05],
              [2.22, 0.93, 0.23, deck],
              [2.32, 0.84, 0.28, deck - 0.06],
            ]
          : [
              // Sport Coupe: wide rear haunches & aggressive taper
              [-2.34, 0.78, 0.22, 0.58],
              [-2.04, 0.97, 0.17, 0.74],
              [-1.54, 1.03, 0.16, deck - 0.04],
              [-0.68, 0.95, 0.17, deck],
              [0.32, 0.96, 0.17, deck + 0.02],
              [1.42, 1.08, 0.17, deck + 0.07],
              [1.88, 1.05, 0.2, deck + 0.07],
              [2.14, 0.98, 0.22, deck + 0.01],
              [2.26, 0.86, 0.28, deck - 0.05],
            ]
    add(paint, shell(bodySlices, false))

    // Sculpted greenhouse / glass cabin
    const windStart = isSuper ? -1.42 : isSedan ? -1.16 : -1.24
    const roofStart = isSuper ? -0.45 : isSedan ? -0.34 : -0.38
    const roofEnd = isSuv ? 1.48 : isSedan ? 0.78 : isSuper ? 0.28 : 0.42
    const back = isSuv ? 2.02 : isSedan ? 1.56 : isSuper ? 1.72 : 1.66

    add(
      window,
      shell(
        [
          [windStart, 0.83, deck - 0.12, deck + 0.02],
          [roofStart, 0.74, deck - 0.04, roof - 0.05],
          [roofStart + 0.2, 0.71, deck - 0.04, roof - 0.005],
          [roofEnd, isSuv ? 0.75 : 0.71, deck - 0.04, roof - 0.01],
          [(back + roofEnd) * 0.5, 0.78, deck - 0.03, (roof + deck) * 0.52 + 0.06],
          [back, 0.81, deck - 0.03, deck + 0.05],
        ],
        false,
      ),
    )

    // Sleek roof panel (dark panoramic glass center + body-colored side rails)
    add(
      paint,
      shell(
        [
          [roofStart + 0.02, 0.68, roof - 0.055, roof - 0.015],
          [roofStart + 0.22, 0.7, roof - 0.04, roof + 0.01],
          [roofEnd - 0.06, isSuv ? 0.74 : 0.71, roof - 0.04, roof + 0.015],
          [roofEnd + 0.04, isSuv ? 0.7 : 0.64, roof - 0.035, roof + 0.005],
        ],
        false,
      ),
    )
    // Panoramic sunroof glass inset
    box(window, 0, roof + 0.012, (roofStart + roofEnd) * 0.5 + 0.08, 0.96, 0.025, Math.max(0.4, roofEnd - roofStart - 0.26))

    // Pillars, aerodynamic side mirrors, side skirts & character creases
    for (const side of [-1, 1]) {
      const length = back - roofEnd,
        height = roof - deck - 0.02
      const cPillar = new T.BoxGeometry(0.1, 0.08, Math.hypot(height, length))
      cPillar.rotateX(Math.atan2(height, length)).rotateY(0.08 * side)
      add(paint, cPillar.translate(0.73 * side, (roof + deck) / 2 + 0.03, (back + roofEnd) / 2))

      const aLen = roofStart - windStart
      const aPillar = new T.BoxGeometry(0.082, 0.058, Math.hypot(height, aLen))
      aPillar.rotateX(-Math.atan2(height, aLen))
      add(paint, aPillar.translate(0.74 * side, (roof + deck) / 2 - 0.015, (windStart + roofStart) / 2))

      // B-pillar blackout
      box(dark, 0.79 * side, (roof + deck) / 2, isSedan ? 0.14 : 0.08, 0.06, height, 0.09, 0.14 * side)

      // Sleek sculpted wing mirrors
      box(dark, 0.96 * side, deck + 0.01, -0.74, 0.34, 0.052, 0.14)
      add(
        paint,
        new T.SphereGeometry(0.115, 12, 8).scale(1.18, 0.52, 0.92).translate(1.1 * side, deck + 0.055, -0.74),
      )

      // Carbon aerodynamic side skirts
      box(carbon, 1.0 * side, isSuv ? 0.28 : 0.19, 0, 0.085, 0.09, 2.55)

      // SUV roof rails
      if (isSuv) {
        box(chrome, 0.65 * side, roof + 0.048, 0.55, 0.05, 0.045, 1.85)
      }
    }

    // Rear spoilers & aero details per model
    if (isSuper) {
      // Mid-engine rear louvered glass deck
      for (let i = 0; i < 4; i++) {
        box(dark, 0, deck + 0.085 - i * 0.015, 0.78 + i * 0.24, 1.15 - i * 0.06, 0.025, 0.14, 0, 0.18)
      }
      // Dramatic carbon GT wing on twin swan-neck pylons
      box(carbon, 0, deck + 0.31, 2.08, 1.96, 0.045, 0.32, 0, 0.09)
      for (const side of [-1, 1]) {
        box(carbon, 0.52 * side, deck + 0.17, 2.05, 0.05, 0.28, 0.18)
        box(carbon, 0.98 * side, deck + 0.31, 2.08, 0.04, 0.18, 0.36)
      }
    } else if (isSuv) {
      // Roofline rear hatch spoiler
      box(paint, 0, roof - 0.02, 1.62, 1.48, 0.07, 0.32, 0, 0.14)
    } else if (isSedan) {
      // Subtle carbon M-style trunk lip spoiler
      box(carbon, 0, deck + 0.055, 2.15, 1.56, 0.04, 0.13, 0, 0.15)
    } else {
      // Sport coupe sculpted ducktail spoiler
      box(carbon, 0, deck + 0.075, 2.08, 1.78, 0.048, 0.16, 0, 0.18)
    }

    // Front splitter & aggressive dark lower air intake
    box(carbon, 0, isSuv ? 0.34 : 0.19, isSuper ? -2.38 : -2.3, 1.72, 0.065, 0.24)
    box(dark, 0, isSuv ? 0.52 : 0.36, isSuper ? -2.36 : -2.28, 1.48, 0.22, 0.08)
  }

  // Front & rear signature LED lighting, diffuser, quad exhausts
  const backZ = isSuper ? 2.34 : isSedan ? 2.31 : isSuv ? 2.27 : 2.25
  const frontZ = isSuper ? -2.41 : -2.32
  for (const side of [-1, 1]) {
    // Sharp LED headlights + DRL strips
    box(head, 0.6 * side, isSuv ? 0.72 : 0.54, frontZ, 0.42, 0.062, 0.04, 0.09 * side)
    box(led, 0.62 * side, isSuv ? 0.66 : 0.49, frontZ - 0.01, 0.34, 0.022, 0.025, 0.09 * side)

    // Sculpted rear tail lamp housing + crisp LED light signature
    box(dark, 0.62 * side, deck - 0.18, backZ - 0.04, 0.64, 0.16, 0.09, 0.08 * side)
    box(brakeMat, 0.62 * side, deck - 0.165, backZ + 0.015, 0.6, 0.078, 0.03, 0.08 * side)
    box(led, 0.62 * side, deck - 0.155, backZ + 0.032, 0.54, 0.026, 0.016, 0.08 * side)

    // Rear bumper vents
    box(dark, 0.78 * side, 0.38 + raised * 0.4, backZ - 0.05, 0.22, 0.14, 0.08, 0.08 * side)

    // Twin / quad metallic exhaust tips
    const exhaustY = isSuv ? 0.36 : 0.25
    if (isSuper) {
      box(chrome, 0.2 * side, exhaustY + 0.04, backZ - 0.02, 0.15, 0.1, 0.14)
      box(rubber, 0.2 * side, exhaustY + 0.04, backZ + 0.055, 0.11, 0.068, 0.03)
    } else {
      for (const offsetX of [0.58, 0.74]) {
        box(chrome, offsetX * side, exhaustY, backZ - 0.03, 0.125, 0.095, 0.14)
        box(rubber, offsetX * side, exhaustY, backZ + 0.042, 0.09, 0.062, 0.03)
      }
    }
  }

  // Full-width modern signature LED rear lightbar
  box(dark, 0, deck - 0.175, backZ - 0.02, 1.06, 0.11, 0.03)
  box(brakeMat, 0, deck - 0.165, backZ + 0.008, 1.02, 0.034, 0.025)
  box(led, 0, deck - 0.164, backZ + 0.022, 0.96, 0.014, 0.012)

  // Sculpted carbon rear diffuser with vertical fins
  box(carbon, 0, isSuv ? 0.34 : 0.26, backZ - 0.08, 1.84, 0.2, 0.22)
  for (let i = -3; i <= 3; i++) {
    box(dark, i * 0.15, isSuv ? 0.28 : 0.21, backZ - 0.02, 0.036, 0.13, 0.22)
  }

  // Crisp ATLAS license plate
  const plate = canvasMap(256, 70, (ctx) => {
    ctx.fillStyle = '#0d131d'
    ctx.fillRect(0, 0, 256, 70)
    ctx.strokeStyle = '#3d516e'
    ctx.lineWidth = 4
    ctx.strokeRect(3, 3, 250, 64)
    ctx.fillStyle = '#f5f9ff'
    ctx.textAlign = 'center'
    ctx.font = 'bold 46px sans-serif'
    ctx.fillText('A T L A S', 128, 51)
  })
  const panel = new T.Mesh(new T.PlaneGeometry(0.54, 0.15), new T.MeshBasicMaterial({ map: plate }))
  panel.position.set(0, deck - 0.39, backZ + 0.012)
  chassis.add(panel)

  for (const [material, geos] of parts) {
    const mesh = new T.Mesh(mergeGeometries(geos), material)
    chassis.add(mesh)
    geos.forEach((g) => g.dispose())
  }

  // Independently spinning 4 wheels with multi-spoke rims & calipers
  const wheels: T.Object3D[] = []
  const trackX = isSuper ? 1.0 : isSuv ? 0.96 : 0.94
  const axleZ = isSuper ? [-1.52, 1.48] : [-1.48, 1.46]
  for (const side of [-1, 1]) {
    for (const z of axleZ) {
      const w = createWheel(wheelRadius, wheelWidth, side, block, rubber, rim, dark, caliper)
      w.position.set(trackX * side, wheelRadius, z)
      group.add(w)
      wheels.push(w)
    }
  }

  // Soft realistic contact ambient shadow underneath vehicle
  const shadowTexture = canvasMap(128, 128, (ctx) => {
    const gradient = ctx.createRadialGradient(64, 64, 12, 64, 64, 63)
    gradient.addColorStop(0, '#ffffff')
    gradient.addColorStop(0.58, '#ffffffd8')
    gradient.addColorStop(1, '#ffffff00')
    ctx.fillStyle = gradient
    ctx.fillRect(0, 0, 128, 128)
  })
  const shadow = new T.Mesh(
    new T.PlaneGeometry(isSuper ? 4.0 : 3.7, 6.7),
    new T.MeshBasicMaterial({
      transparent: true,
      opacity: 0.86,
      color: '#050812',
      map: shadowTexture,
      depthWrite: false,
    }),
  )
  shadow.rotation.x = -Math.PI / 2
  shadow.position.set(0.08, 0.04, 0.08)
  shadow.renderOrder = 2
  group.add(shadow)

  // Night lighting: crimson taillight glow + forward road headlight projection beams!
  if (look.night) {
    const tailGlow = new T.SpriteMaterial({
      map: shadowTexture,
      color: '#ff1838',
      blending: T.AdditiveBlending,
      transparent: true,
      opacity: 0.65,
      depthWrite: false,
    })
    for (const x of [-0.62, 0, 0.62]) {
      const halo = new T.Sprite(tailGlow)
      halo.scale.set(x === 0 ? 1.6 : 1.35, 0.52, 1)
      halo.position.set(x, deck - 0.17, backZ + 0.08)
      chassis.add(halo)
    }

    const beamTex = canvasMap(128, 256, (ctx) => {
      const grad = ctx.createLinearGradient(0, 256, 0, 0)
      grad.addColorStop(0, look.neon ? '#80f8ff88' : '#e8f6ff70')
      grad.addColorStop(0.45, look.neon ? '#40d8ff36' : '#cfeaff2c')
      grad.addColorStop(1, '#ffffff00')
      ctx.fillStyle = grad
      ctx.beginPath()
      ctx.moveTo(42, 256)
      ctx.lineTo(86, 256)
      ctx.lineTo(126, 0)
      ctx.lineTo(2, 0)
      ctx.closePath()
      ctx.fill()
    })
    const beamMat = new T.MeshBasicMaterial({
      map: beamTex,
      transparent: true,
      blending: T.AdditiveBlending,
      depthWrite: false,
      opacity: 0.68,
    })
    for (const x of [-0.62, 0.62]) {
      const beam = new T.Mesh(new T.PlaneGeometry(3.2, 14), beamMat)
      beam.rotation.x = -Math.PI / 2
      beam.position.set(x, 0.06, frontZ - 7.1)
      beam.renderOrder = 3
      chassis.add(beam)
    }
  }

  if (!isSuv && !block) group.scale.set(isSuper ? 1.09 : 1.05, 1, 1)
  group.userData = { wheels, wheelRadius, chassis, brakeMat }
  return group
}
