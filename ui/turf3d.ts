import * as THREE from 'three'
import type { PitchFrame } from '@/lib/pitch-motion'

const length = 105
const width = 68
const border = 5
const post = 3.66
const bar = 2.44
const pi = Math.PI

/** Bake the grass and the paint together so the lines cannot flicker at a low angle. */
function grassMap(day: boolean, compact: boolean) {
  const image = document.createElement('canvas')
  image.width = compact ? 1536 : 2048
  image.height = Math.round((image.width * (width + 2 * border)) / (length + 2 * border))
  const g = image.getContext('2d', { alpha: false })!
  const ppm = image.width / (length + 2 * border)
  g.scale(ppm, image.height / (width + 2 * border))
  g.translate(border, border)

  // Use a fixed seed. Every camera and every visit to the replay sees the same turf.
  let seed = 90364
  const rand = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 4294967296
  }
  function wash(x: number, z: number, a: number, b: number, tint: string) {
    g.save()
    g.translate(x, z)
    g.scale(a, b)
    const fade = g.createRadialGradient(0, 0, 0, 0, 0, 1)
    fade.addColorStop(0, tint)
    fade.addColorStop(1, tint.slice(0, 7) + '00')
    g.fillStyle = fade
    g.fillRect(-1, -1, 2, 2)
    g.restore()
  }

  g.fillStyle = '#183d36'
  g.fillRect(-5, -5, 115, 78)
  g.fillStyle = '#275337'
  g.fillRect(-2.8, -2.35, 110.6, 72.7)
  g.fillStyle = '#376637'
  g.fillRect(-0.55, -0.55, 106.1, 69.1)
  // The width of the first three mower runs matches the boxes and penalty spot.
  const edges = [0, 5.5, 11, 16.5, 22, 28.1, 34.2, 40.3, 46.4, 52.5]
  edges.push(
    ...edges
      .slice(0, -1)
      .reverse()
      .map((x) => length - x),
  )
  for (let i = 0; i < edges.length - 1; i++) {
    g.fillStyle = day ? (i % 2 ? '#398948' : '#2d7842') : i % 2 ? '#478041' : '#386f39'
    g.fillRect(edges[i], 0, edges[i + 1] - edges[i], width)
  }
  for (let z = 0; z < width; z += 8.5) {
    g.fillStyle = '#192f4407'
    g.fillRect(0, z, length, 4.25)
  }
  for (let i = 0; i < 600; i++) {
    const x = rand() * 115 - 5
    const z = rand() * 78 - 5
    wash(x, z, rand() * 6 + 0.6, rand() * 3 + 0.35, i % 2 ? '#a7c84e0e' : '#0c473c15')
  }
  for (const x of [16, 89]) {
    for (const z of [16, 52]) wash(x, z, 38, 30, '#adf99520')
  }
  wash(52.5, 34, 18, 17, '#c4e97118')
  for (const x of [0, length]) {
    const sign = x ? -1 : 1
    wash(x + sign * 1.2, 34, 4.6, 5.9, '#b69b5175')
    wash(x + sign * 11, 34, 1.1, 1.3, '#c1a9607c')
    wash(x - sign * 1.1, 34, 1.95, 5.2, '#09223c67')
    for (let n = 0; n < 220; n++) {
      const px = x + sign * rand() ** 2 * 4
      const pz = 34 + (rand() - 0.5) * 7
      wash(px, pz, rand() * 0.34, 0.17, '#ddbc792e')
    }
  }

  // Cooler at the edge of the floodlights. A second wash near the posts
  // catches the bounce from the advertising boards and the frame's shadow.
  for (const z of [0, width]) {
    wash(52.5, z, 113, 13, '#0a273241')
    for (const x of [21, 81]) wash(x, z === 0 ? 9 : 59, 31, 23, '#bdd9fb17')
  }
  wash(54, 34, 56, 36, '#b5da7224')
  for (const x of [0, length]) {
    for (const z of [34 - post, 34 + post]) {
      wash(x, z, 0.47, 0.52, '#05211cc9')
      wash(x, z, 1.47, 1.37, '#0b231c3e')
      g.save()
      g.translate(x, z)
      g.rotate(-0.49)
      wash(-1.05, 0, 1.4, 0.15, '#081e234f')
      g.restore()
    }
    wash(x + (x ? 1 : -1), 34, 1.5, 5.6, '#06201d73')
  }
  for (let n = 0; n < 430; n++) {
    const x = rand() * length,
      z = rand() * width
    wash(x, z, 0.36 * rand() + 0.17, 0.18, '#36752921')
    if (n % 5 === 0) wash(x + 0.17, z, 0.19, 0.1, '#caac7524')
  }

  // Layer fine grain over much coarser low-frequency colour variation.
  const tile = document.createElement('canvas')
  tile.width = tile.height = compact ? 256 : 384
  const brush = tile.getContext('2d')!
  const grain = brush.createImageData(tile.width, tile.height)
  for (let i = 0; i < grain.data.length; i += 4) {
    const bright = rand() > 0.53
    grain.data[i] = bright ? 229 : 9
    grain.data[i + 1] = bright ? 255 : 31
    grain.data[i + 2] = bright ? 146 : 26
    grain.data[i + 3] = Math.floor(rand() * 30)
  }
  brush.putImageData(grain, 0, 0)
  g.save()
  g.resetTransform()
  const pattern = g.createPattern(tile, 'repeat')
  if (pattern) {
    g.fillStyle = pattern
    g.fillRect(0, 0, image.width, image.height)
    g.scale(2.5, 3.2)
    g.globalAlpha = 0.21
    g.fillRect(0, 0, image.width / 2.5, image.height / 3.2)
  }
  g.restore()

  g.lineWidth = 0.14
  g.lineJoin = 'round'
  g.strokeStyle = '#f2ffefee'
  g.fillStyle = '#f6fff3'
  const arc = (x: number, y: number, r: number, a = 0, b = 2 * pi) => {
    g.beginPath()
    g.arc(x, y, r, a, b)
    if (r < 0.5) g.fill()
    else g.stroke()
  }
  g.strokeRect(0, 0, length, width)
  g.fillRect(52.43, 0, 0.14, width)
  arc(52.5, 34, 0.19)
  arc(52.5, 34, 9.15)
  const angle = Math.acos(5.5 / 9.15)
  for (const x of [0, length]) {
    g.save()
    g.translate(x, 0)
    g.scale(x ? -1 : 1, 1)
    g.strokeRect(0, 34 - 20.16, 16.5, 40.32)
    g.strokeRect(0, 34 - 9.16, 5.5, 18.32)
    arc(11, 34, 0.19)
    arc(11, 34, 9.15, -angle, angle)
    arc(0, 0, 1, 0, pi / 2)
    arc(0, width, 1, -pi / 2, 0)
    for (const z of [10.15, width - 10.15]) g.fillRect(-0.51, z, 0.32, 0.11)
    for (const z of [-0.52, width + 0.2]) g.fillRect(10.15, z, 0.11, 0.32)
    g.restore()
  }
  if (day) {
    // Diagonal shadows from the canopy. Baked once with the chalk and the grass.
    g.save()
    const light = g.createLinearGradient(0, 0, 0, 68)
    light.addColorStop(0, '#00144050')
    light.addColorStop(0.29, '#00144008')
    light.addColorStop(0.63, '#ffee7209')
    light.addColorStop(1, '#05213431')
    g.fillStyle = light
    g.fillRect(-5, -5, 115, 78)
    g.transform(1, 0.082, -0.42, 1, 0, -2)
    g.fillStyle = '#061d3b3b'
    g.fillRect(-8, -20, 155, 24)
    g.fillRect(-8, 4.3, 155, 0.16)
    g.fillRect(-8, 4.86, 155, 0.23)
    for (let x = -5; x < 145; x += 7.5) {
      g.fillRect(x, 3.9, 0.24, 1.4)
      g.fillRect(x + 0.28, 4.82, 1.38, 0.34)
    }
    g.restore()
  }
  const map = new THREE.CanvasTexture(image)
  map.colorSpace = THREE.SRGBColorSpace
  map.anisotropy = 8
  return map
}

// Centimetre-scale texture for close shots. AO uses a second UV range so
// the detail fades through mipmaps instead of sparkling on the far side.
function bladeMap(compact: boolean) {
  const size = compact ? 256 : 512
  const tile = document.createElement('canvas')
  tile.width = tile.height = size
  const brush = tile.getContext('2d', { alpha: false })!
  const image = brush.createImageData(size, size)
  let seed = 41931
  const rand = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 4294967296
  }
  const noise = new Uint8Array(size * size)
  const mask = noise.length - 1
  for (let j = 0; j < noise.length; j++) noise[j] = rand() * 256
  for (let j = 0; j < noise.length; j++) {
    const lean = noise[j >> 3] > 128 ? 1 : -1
    const value =
      108 +
      0.42 * noise[j] +
      0.36 * noise[(j + size + lean) & mask] +
      0.2 * noise[(j + size * 2 + lean) & mask]
    image.data[j * 4] = image.data[j * 4 + 1] = image.data[j * 4 + 2] = value
    image.data[j * 4 + 3] = 255
  }
  brush.putImageData(image, 0, 0)
  const map = new THREE.CanvasTexture(tile)
  map.wrapS = map.wrapT = THREE.RepeatWrapping
  map.repeat.set(26, 18)
  map.anisotropy = 4
  return map
}

// One connected three-dimensional line grid for the rear, roof and side panels.
function makeNet(side: number) {
  const x = side < 0 ? 0 : length
  const positions: number[] = []
  const pairs: number[] = []
  const loose: number[] = []
  function panel(cols: number, rows: number, point: (u: number, v: number) => number[]) {
    for (let row = 0; row <= rows; row++) {
      for (let col = 0; col <= cols; col++) {
        const [depth, height, lateral] = point(col / cols, row / rows)
        const idx = positions.length / 3
        positions.push(x + side * depth, height, 34 + lateral)
        loose.push(
          Math.sin(Math.min(1, height / bar) * pi) *
            Math.sqrt(Math.max(0, Math.cos(((lateral / post) * pi) / 2))) *
            Math.min(1, depth / 1.4),
        )
        if (col) pairs.push(idx - 1, idx)
        if (row) pairs.push(idx - 1 - cols, idx)
      }
    }
  }
  const rear = (v: number) => 2.2 - 0.62 * v - 0.46 * Math.sin(v * pi)
  panel(52, 18, (u, v) => [rear(v), v * bar, post * (u * 2 - 1)])
  panel(52, 11, (u, v) => [rear(1) * v, bar - 0.05 * Math.sin(v * pi), post * (u * 2 - 1)])
  for (const z of [-post, post]) panel(14, 18, (u, v) => [u * rear(v), v * bar, z])
  const geo = new THREE.BufferGeometry()
  const coords = new THREE.Float32BufferAttribute(positions, 3).setUsage(THREE.DynamicDrawUsage)
  geo.setAttribute('position', coords)
  geo.setIndex(pairs)
  const mat = new THREE.LineBasicMaterial({ color: 0xf2f7ff, transparent: true, depthWrite: false })
  const grid = new THREE.LineSegments(geo, mat)
  grid.onBeforeRender = (_renderer, _scene, camera) => {
    const behind = THREE.MathUtils.smoothstep((camera.position.x - x) * side, -1, 2)
    mat.opacity = 0.37 - 0.27 * behind
  }
  let displaced = false
  function update(f: PitchFrame, minute: number) {
    const t = minute - f.event.minute - f.impact
    const duration = 1 - f.impact
    const hit = f.event.type === 'goal' && Math.abs(f.ball.x - x) < 3 && t >= 0 && t < duration
    if (!hit && !displaced) return
    const offset = f.ball.y < 34 ? -2.75 : 2.75
    const elapsed = t / duration
    for (let i = 0; i < loose.length; i++) {
      if (loose[i] < 0.00001) continue
      let delta = 0
      if (hit) {
        const d = Math.hypot(positions[i * 3 + 2] - 34 - offset, positions[i * 3 + 1] - 1.13)
        const wave = Math.max(0, elapsed - 0.16 - d * 0.072)
        delta =
          side * loose[i] * 2.41 * Math.exp(-wave * 5.8 - d * 0.93) * Math.sin(wave * 25) * (1 - elapsed)
      }
      coords.setX(i, positions[i * 3] + delta)
    }
    coords.needsUpdate = true
    displaced = hit
  }
  return { grid, update }
}

export function buildTurf(scene: THREE.Scene, day = false, compact = false) {
  const group = new THREE.Group()
  group.name = 'Arena • Campo'
  const map = grassMap(day, compact)
  const detail = bladeMap(compact)
  // The playable camera never goes down to pitch level. Reserve the high
  // anisotropy samples for orbiting close-ups in the broadcast renderer.
  if (day || compact) {
    map.anisotropy = 4
    detail.anisotropy = 2
  }
  const grass = new THREE.Mesh(
    new THREE.PlaneGeometry(length + 2 * border, width + 2 * border),
    new THREE.MeshBasicMaterial({ map, aoMap: detail, aoMapIntensity: 0.72 }),
  )
  grass.position.set(length / 2, 0, width / 2)
  grass.rotation.x = -pi / 2
  group.add(grass)

  const nets = [-1, 1].map(makeNet)
  for (const net of nets) group.add(net.grid)
  const posts = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(1, 1, 1, 12),
    new THREE.MeshPhongMaterial({ color: 0xf3f6ff, emissive: 0x555862, shininess: 22 }),
    32,
  )
  const up = new THREE.Vector3(0, 1, 0)
  const rod = new THREE.Object3D()
  let count = 0
  function tube(a: number[], b: number[], radius: number) {
    const from = new THREE.Vector3().fromArray(a)
    const to = new THREE.Vector3().fromArray(b)
    rod.position.lerpVectors(from, to, 0.5)
    rod.scale.set(radius, from.distanceTo(to), radius)
    rod.quaternion.setFromUnitVectors(up, to.sub(from).normalize())
    rod.updateMatrix()
    posts.setMatrixAt(count++, rod.matrix)
  }
  const flagShape = new THREE.PlaneGeometry(0.65, 0.42, 6, 1)
  const flags = new THREE.InstancedMesh(
    flagShape,
    new THREE.MeshBasicMaterial({ color: 0xffcc2e, side: THREE.DoubleSide }),
    4,
  )
  const transform = new THREE.Matrix4()
  let n = 0
  for (const x of [0, length]) {
    const d = x ? 1 : -1
    for (const s of [-1, 1]) {
      const z = 34 + s * post
      tube([x, 0, z], [x, bar, z], 0.067)
      tube([x, 0.035, z], [x + d * 2.2, 0.035, z], 0.034)
      tube([x, bar, z], [x + d * 1.58, bar, z], 0.015)
      tube([x + d * 1.58, bar, z], [x + d * 2.2, 0.035, z], 0.012)
      tube([x + d * 3.25, 0.01, z + s * 0.82], [x + d * 3.25, 3.02, z + s * 0.82], 0.028)
      tube([x + d * 3.25, 2.95, z + s * 0.82], [x + d * 1.58, bar, z], 0.009)
      const corner = s < 0 ? 0 : width
      tube([x, 0, corner], [x, 1.8, corner], 0.039)
      transform.makeTranslation(x + 0.325, 1.56, corner)
      flags.setMatrixAt(n++, transform)
    }
    tube([x, bar, 34 - post - 0.08], [x, bar, 34 + post + 0.08], 0.067)
    tube([x + d * 2.2, 0.035, 34 - post], [x + d * 2.2, 0.035, 34 + post], 0.034)
    tube([x + d * 1.58, bar, 34 - post], [x + d * 1.58, bar, 34 + post], 0.017)
  }
  posts.count = count
  group.add(posts, flags)
  scene.add(group)

  function update(frame: PitchFrame, minute: number) {
    for (const net of nets) net.update(frame, minute)
    const attr = flagShape.getAttribute('position')
    for (let i = 0; i < attr.count; i++) {
      const t = (i % 7) / 6
      attr.setZ(i, 0.12 * t * Math.sin(t * 5 + minute * 14))
    }
    attr.needsUpdate = true
  }
  function dispose() {
    scene.remove(group)
    map.dispose()
    detail.dispose()
    for (const obj of [grass, posts, flags, ...nets.map((n) => n.grid)]) {
      obj.geometry.dispose()
      obj.material.dispose()
    }
    posts.dispose()
    flags.dispose()
  }
  return { update, dispose }
}
