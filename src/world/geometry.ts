import * as T from 'three'

export type Point = [number, number, number]

export function random(seed: number) {
  let n = seed >>> 0
  return () => {
    n = (Math.imul(n, 1664525) + 1013904223) >>> 0
    return n / 4294967296
  }
}

export function canvasMap(width: number, height: number, paint: (ctx: CanvasRenderingContext2D) => void) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  paint(canvas.getContext('2d')!)
  const map = new T.CanvasTexture(canvas)
  map.wrapS = map.wrapT = T.RepeatWrapping
  map.colorSpace = T.SRGBColorSpace
  map.anisotropy = 4
  return map
}

export function disposeTree(tree: T.Object3D) {
  const materials = new Set<T.Material>()
  const geometries = new Set<T.BufferGeometry>()
  const maps = new Set<T.Texture>()
  tree.traverse((object) => {
    if (object instanceof T.Mesh || object instanceof T.Sprite) {
      if (object instanceof T.Mesh) geometries.add(object.geometry)
      for (const material of [object.material].flat()) materials.add(material)
      if (object instanceof T.InstancedMesh) object.dispose()
    }
  })
  for (const mat of materials) {
    for (const key of Object.values(mat)) if (key instanceof T.Texture) maps.add(key)
    mat.dispose()
  }
  for (const geo of geometries) geo.dispose()
  for (const map of maps) map.dispose()
  tree.clear()
}

export class Surface {
  private positions: number[] = []
  private colors: number[] = []
  private uv: number[] = []
  private indices: number[] = []
  private color = new T.Color()

  quad(a: Point, b: Point, c: Point, d: Point, tint: T.ColorRepresentation, u = 1, v = 1, offset = 0) {
    const n = this.positions.length / 3
    this.color.set(tint)
    this.positions.push(...a, ...b, ...c, ...d)
    for (let i = 0; i < 4; i++) this.colors.push(this.color.r, this.color.g, this.color.b)
    this.indices.push(n, n + 1, n + 2, n, n + 2, n + 3)
    this.uv.push(0, offset, u, offset, u, offset + v, 0, offset + v)
  }

  addTo(group: T.Object3D, material: T.MeshBasicMaterialParameters = {}) {
    if (!this.indices.length) return
    const geo = new T.BufferGeometry()
    geo.setAttribute('position', new T.Float32BufferAttribute(this.positions, 3))
    geo.setAttribute('color', new T.Float32BufferAttribute(this.colors, 3))
    geo.setAttribute('uv', new T.Float32BufferAttribute(this.uv, 2))
    geo.setIndex(this.indices)
    const mesh = new T.Mesh(
      geo,
      new T.MeshBasicMaterial({
        vertexColors: true,
        side: T.DoubleSide,
        ...material,
      }),
    )
    group.add(mesh)
    return mesh
  }
}

// Repeat simple roadside objects with one draw call per mesh type.
export class Instances {
  private transforms: T.Matrix4[] = []
  private tints: T.Color[] = []
  private dummy = new T.Object3D()

  add(
    tint: T.ColorRepresentation,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    yaw = 0,
    pitch = 0,
    roll = 0,
  ) {
    this.dummy.position.set(x, y, z)
    this.dummy.rotation.set(pitch, yaw, roll, 'YXZ')
    this.dummy.scale.set(w, h, d)
    this.dummy.updateMatrix()
    this.transforms.push(this.dummy.matrix.clone())
    this.tints.push(new T.Color(tint))
  }

  addTo(group: T.Object3D, geometry: T.BufferGeometry, lit = true) {
    if (!this.transforms.length) {
      geometry.dispose()
      return
    }
    const material = lit ? new T.MeshLambertMaterial() : new T.MeshBasicMaterial()
    const mesh = new T.InstancedMesh(geometry, material, this.transforms.length)
    for (let i = 0; i < this.transforms.length; i++) {
      mesh.setMatrixAt(i, this.transforms[i])
      mesh.setColorAt(i, this.tints[i])
    }
    mesh.computeBoundingSphere()
    group.add(mesh)
  }
}
