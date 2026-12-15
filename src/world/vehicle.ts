import * as T from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import type { Vehicle } from '../types'
import type { Look } from './themes'
import { canvasMap } from './geometry'

type Slice = [number, number, number, number]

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
        [-0.89, 0],
        [-1, 0.24],
        [-1, 0.65],
        [-0.96, 0.86],
        [-0.85, 0.98],
        [-0.52, 1],
        [0, 1.01],
        [0.52, 1],
        [0.85, 0.98],
        [0.96, 0.86],
        [1, 0.65],
        [1, 0.24],
        [0.89, 0],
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
    shininess: 48,
    specular: daylight ? '#5b6582' : '#c4d4f7',
  })
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <opaque_fragment>',
      `
      vec3 r=reflect(-normalize(vViewPosition),normal);
      vec3 coat=mix(vec3(.002,.007,.019),vec3(.045,.093,.19),smoothstep(.04,.92,r.y));
      float streak=1.-smoothstep(0.,.018,abs(r.y-.18+.025*r.x));
      float reflection=pow(1.-clamp(dot(normalize(vViewPosition),normal),0.,1.),2.);
      outgoingLight=mix(outgoingLight,coat,${glass ? '.74' : '.08'}+reflection*.21)
        +streak*vec3(.22,.35,.55)+smoothstep(.8,.98,abs(r.x))*.09;
      #include <opaque_fragment>
    `,
    )
  }
  material.customProgramCacheKey = () => (glass ? 'glass' : 'paint')
  return material
}

export function makeVehicle(vehicle: Vehicle, look: Look) {
  const group = new T.Group()
  const block = look.voxel,
    suv = vehicle.model === 'suv',
    raised = suv ? 0.18 : 0
  const dark = new T.MeshPhongMaterial({ color: '#121923', shininess: 68 })
  const paint =
    look.detailed || look.neon
      ? autoFinish(vehicle.color, false, look.daylight)
      : new T.MeshPhongMaterial({ color: vehicle.color, flatShading: look.low })
  const rim = new T.MeshPhongMaterial({ color: '#78859a', shininess: 72 })
  const rubber = new T.MeshBasicMaterial({ color: '#101117' })
  const window = autoFinish(look.neon ? '#111035' : '#101923', true, look.daylight)
  const brake = new T.MeshBasicMaterial({ color: '#ff183c' })
  const led = new T.MeshBasicMaterial({ color: '#ffb5a4' })
  const head = new T.MeshBasicMaterial({ color: '#e4fbff' })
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
    rotation = 0,
  ) {
    const shape = new T.BoxGeometry(w, h, d)
    shape.rotateZ(rotation).translate(x, y, z)
    add(mat, shape)
  }
  const deck = 0.92 + raised,
    roof = suv ? 1.71 : 1.34
  if (block) {
    box(paint, 0, 0.56 + raised / 2, 0, 1.95, 0.72 + raised, 4.4)
    box(window, 0, (deck + roof) / 2, 0.16, 1.7, roof - deck, 2.35)
    box(paint, 0, roof, 0.15, 1.74, 0.12, 2.42)
    for (const x of [-0.82, 0.82]) box(paint, x, (deck + roof) / 2, 0.2, 0.09, roof - deck, 0.13)
  } else {
    add(
      paint,
      shell(
        [
          [-2.3, 0.76, 0.27, 0.62],
          [-2.03, 0.95, 0.19, 0.77],
          [-1.57, 1.01, 0.17, deck - 0.06],
          [-0.7, 0.92, 0.18, deck],
          [0.32, 0.91, 0.18, deck + 0.01],
          [1.41, 1.04, 0.18, deck + 0.055],
          [1.84, 1.018, 0.21, deck + 0.07],
          [2.08, 0.965, 0.21, deck + 0.01],
          [2.22, 0.845, 0.31, deck - 0.05],
        ],
        false,
      ),
    )
    const roofEnd = suv ? 1.4 : 0.39,
      back = suv ? 1.95 : 1.59
    add(
      window,
      shell(
        [
          [-1.22, 0.82, 0.76, deck + 0.015],
          [-0.38, 0.72, deck - 0.05, roof - 0.066],
          [-0.18, 0.69, deck - 0.06, roof - 0.006],
          [roofEnd, 0.704, deck - 0.05, roof - 0.016],
          [(back + roofEnd) * 0.5, 0.767, deck - 0.035, (roof + deck) / 2 + 0.076],
          [back, 0.79, deck - 0.035, deck + 0.06],
        ],
        false,
      ),
    )
    add(
      paint,
      shell(
        [
          [-0.36, 0.66, roof - 0.074, roof - 0.026],
          [-0.17, 0.683, roof - 0.053, roof + 0.006],
          [roofEnd - 0.06, 0.71, roof - 0.045, roof + 0.016],
          [roofEnd + 0.02, 0.64, roof - 0.04, roof + 0.008],
        ],
        false,
      ),
    )
    for (const side of [-1, 1]) {
      const length = back - roofEnd,
        height = roof - deck - 0.03
      const pillar = new T.BoxGeometry(0.099, 0.083, Math.hypot(height, length))
      pillar.rotateX(Math.atan2(height, length)).rotateY(0.085 * side)
      add(paint, pillar.translate(0.72 * side, (roof + deck) / 2 + 0.036, (back + roofEnd) / 2))
      const front = new T.BoxGeometry(0.084, 0.06, Math.hypot(height, 0.86))
      front.rotateX(-Math.atan2(height, 0.86))
      add(paint, front.translate(0.74 * side, (roof + deck) / 2 - 0.016, -0.8))
      box(dark, 0.79 * side, (roof + deck) / 2, 0.08, 0.066, height, 0.075, 0.14 * side)
      box(dark, 0.97 * side, deck + 0.012, -0.72, 0.39, 0.066, 0.18)
      add(
        paint,
        new T.SphereGeometry(0.12, 10, 6).scale(1.1, 0.55, 1).translate(1.09 * side, deck + 0.056, -0.72),
      )
      box(dark, 0.97 * side, 0.215, 0, 0.069, 0.092, 2.5)
    }
  }
  const wheelRadius = suv ? 0.385 : 0.338
  for (const side of [-1, 1]) {
    for (const z of [-1.46, 1.44]) {
      if (block) {
        box(rubber, 0.91 * side, 0.35, z, 0.26, 0.7, 0.7)
        box(rim, 1.044 * side, 0.35, z, 0.016, 0.41, 0.41)
        continue
      }
      add(
        rubber,
        new T.CylinderGeometry(wheelRadius, wheelRadius, 0.227, 20)
          .rotateZ(Math.PI / 2)
          .translate(0.914 * side, wheelRadius, z),
      )
      add(
        rim,
        new T.CylinderGeometry(wheelRadius * 0.73, wheelRadius * 0.73, 0.015, 16)
          .rotateZ(Math.PI / 2)
          .translate(1.03 * side, wheelRadius, z),
      )
      add(
        dark,
        new T.CylinderGeometry(wheelRadius * 0.6, wheelRadius * 0.6, 0.02, 16)
          .rotateZ(Math.PI / 2)
          .translate(1.032 * side, wheelRadius, z),
      )
      for (let i = 0; i < 5; i++) {
        const spoke = new T.BoxGeometry(0.02, 0.42, 0.034).rotateX((i * Math.PI) / 5)
        add(rim, spoke.translate(1.049 * side, wheelRadius, z))
      }
    }
    box(head, 0.577 * side, 0.56, -2.303, 0.36, 0.068, 0.026, 0.072 * side)
    box(dark, 0.57 * side, deck - 0.196, 2.207, 0.577, 0.171, 0.097, 0.126 * side)
    box(brake, 0.579 * side, deck - 0.174, 2.262, 0.546, 0.083, 0.028, 0.126 * side)
    box(led, 0.58 * side, deck - 0.159, 2.282, 0.5, 0.024, 0.012, 0.126 * side)
    for (let i = 0; i < 3; i++)
      box(brake, (0.787 - i * 0.067) * side, deck - 0.219, 2.271, 0.037, 0.094, 0.022, 0.23 * side)
    box(dark, 0.75 * side, 0.36, 2.184, 0.234, 0.098, 0.094, 0.083 * side)
    box(rim, 0.657 * side, 0.273, 2.177, 0.258, 0.103, 0.125)
    box(rubber, 0.657 * side, 0.273, 2.25, 0.195, 0.063, 0.024)
  }
  box(dark, 0, deck - 0.19, 2.225, 0.82, 0.119, 0.02)
  box(brake, 0, deck - 0.166, 2.24, 0.72, 0.029, 0.02)
  box(dark, 0, deck + 0.02, 2.045, 1.746, 0.033, 0.085)
  box(dark, 0, 0.289, 2.126, 1.775, 0.176, 0.186)
  for (let i = -2; i <= 2; i++) box(rubber, i * 0.16, 0.222, 2.167, 0.041, 0.112, 0.2)
  const plate = canvasMap(256, 70, (ctx) => {
    ctx.fillStyle = '#111823'
    ctx.fillRect(0, 0, 256, 70)
    ctx.fillStyle = '#f3f6ff'
    ctx.textAlign = 'center'
    ctx.font = 'bold 50px sans-serif'
    ctx.fillText('A T L A S', 128, 53)
  })
  const panel = new T.Mesh(new T.PlaneGeometry(0.54, 0.15), new T.MeshBasicMaterial({ map: plate }))
  panel.position.set(0, deck - 0.408, 2.235)
  group.add(panel)
  for (const [material, geos] of parts) {
    const mesh = new T.Mesh(mergeGeometries(geos), material)
    group.add(mesh)
    geos.forEach((g) => g.dispose())
  }

  const shadowTexture = canvasMap(128, 128, (ctx) => {
    const gradient = ctx.createRadialGradient(64, 64, 11, 64, 64, 63)
    gradient.addColorStop(0, '#fff')
    gradient.addColorStop(0.55, '#ffffffdb')
    gradient.addColorStop(1, '#ffffff00')
    ctx.fillStyle = gradient
    ctx.fillRect(0, 0, 128, 128)
  })
  const shadow = new T.Mesh(
    new T.PlaneGeometry(3.7, 6.6),
    new T.MeshBasicMaterial({
      transparent: true,
      opacity: 0.84,
      color: '#070a14',
      map: shadowTexture,
      depthWrite: false,
    }),
  )
  shadow.rotation.x = -Math.PI / 2
  shadow.position.set(0.11, 0.05, 0.12)
  shadow.renderOrder = 2
  group.add(shadow)
  if (look.night) {
    const glow = new T.SpriteMaterial({
      map: shadowTexture,
      color: '#ff1433',
      blending: T.AdditiveBlending,
      transparent: true,
      opacity: 0.62,
      depthWrite: false,
    })
    for (const x of [-0.65, 0.65]) {
      const halo = new T.Sprite(glow)
      halo.scale.set(1.36, 0.58, 1)
      halo.position.set(x, deck - 0.18, 2.32)
      group.add(halo)
    }
  }
  if (!suv && !block) group.scale.set(1.065, 1, 1)
  return group
}
