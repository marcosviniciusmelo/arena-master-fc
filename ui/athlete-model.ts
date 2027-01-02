import * as T from 'three'
import type { Kit } from './footballer'
import type { AthletePose } from './athlete-pose'

import { haircuts, type Cut, type PlayerLook } from '@/lib/player-look'

const boots = ['#ff5d19', '#131920', '#fff8d7', '#d8ff28', '#e03151', '#eff6ff', '#23222a']
const TAU = Math.PI * 2

// Cross sections are measured in metres. Front is +Z. A separate centre
// and depth for each section let the back of the calf, chest, heel and
// jaw follow different contours from the front.
type Ring = [y: number, rx: number, rz: number, centreZ?: number, light?: number]
type Shape = (vertex: T.Vector3, angle: number, row: number) => number

function sculpt(rows: Ring[], sides = 12, shape?: Shape, denseFront = false) {
  const pos: number[] = [],
    color: number[] = [],
    uv: number[] = [],
    idx: number[] = []
  const vertex = new T.Vector3()
  const stride = sides + 1,
    low = rows[0][0],
    high = rows[rows.length - 1][0]
  rows.forEach(([y, rx, rz, cz = 0, ao = 1], row) => {
    for (let j = 0; j <= sides; j++) {
      const t = j / sides,
        u = denseFront && t < 0.5 ? t + 0.04 * Math.sin(t * TAU * 2) : t,
        angle = (u - 0.25) * TAU
      vertex.set(Math.sin(angle) * rx, y, cz + Math.cos(angle) * rz)
      const shade = ao * (shape?.(vertex, angle, row) ?? 1)
      color.push(shade, shade, shade)
      pos.push(vertex.x, vertex.y, vertex.z)
      uv.push(u, (y - low) / (high - low))
      const i = row * stride + j
      if (row && j) idx.push(i - stride - 1, i - stride, i, i - stride - 1, i, i - 1)
    }
  })
  const geo = new T.BufferGeometry()
  geo.setIndex(idx)
  geo.setAttribute('position', new T.Float32BufferAttribute(pos, 3))
  geo.setAttribute('color', new T.Float32BufferAttribute(color, 3))
  geo.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
  geo.computeVertexNormals()
  // Join the normals at the side seam without joining texture coordinates.
  const n = geo.getAttribute('normal')
  for (let i = 0; i < n.count; i += stride) {
    const j = i + sides
    vertex.set(n.getX(i) + n.getX(j), n.getY(i) + n.getY(j), n.getZ(i) + n.getZ(j)).normalize()
    n.setXYZ(i, vertex.x, vertex.y, vertex.z)
    n.setXYZ(j, vertex.x, vertex.y, vertex.z)
  }
  return geo
}

type Ink = CanvasRenderingContext2D

// Head and shirt batches always follow lineup order. Each instance addresses
// one tile, so different faces, colours and numbers cost no extra draws.
function atlas(size: number, individual = false, fixedSlots = false) {
  const c = document.createElement('canvas')
  c.width = size * 4
  c.height = size * 3
  const g = c.getContext('2d')!
  const map = new T.CanvasTexture(c)
  map.colorSpace = T.SRGBColorSpace
  map.anisotropy = fixedSlots ? 1 : 4
  const material = new T.MeshLambertMaterial({ vertexColors: true, map })
  const slot = fixedSlots ? 'int(arenaSlot)' : 'gl_InstanceID'
  if (fixedSlots) material.customProgramCacheKey = () => 'arena-shirt-slot'
  material.onBeforeCompile = (shader) => {
    if (fixedSlots) shader.vertexShader = 'attribute float arenaSlot;\n' + shader.vertexShader
    shader.vertexShader = shader.vertexShader.replace(
      '#include <uv_vertex>',
      `
      #include <uv_vertex>
      vec2 tile = vec2(float(${slot} % 4), 5. - float(${slot} / 4));
      vMapUv = (tile + vec2(.008, .016) + vMapUv * vec2(.984, .968)) / vec2(4., 6.);
    `,
    )
  }
  if (individual) {
    const shade = material.onBeforeCompile
    material.customProgramCacheKey = () => 'arena-head-1'
    material.onBeforeCompile = (shader, renderer) => {
      shade.call(material, shader, renderer)
      shader.vertexShader =
        'attribute vec3 traits;\n' +
        shader.vertexShader.replace(
          '#include <begin_vertex>',
          `
       #include <begin_vertex>
       // Variations are local to the lower face so every head still fits
       // the same hair meshes and upper neck joint.
       float jaw = 1. - smoothstep(-.105,-.02,position.y);
       float nose = 1. - smoothstep(.0,.025,abs(position.x));
       nose *= 1. - smoothstep(.012,.038,abs(position.y+.022));
       transformed.x *= 1. + traits.x * jaw;
       transformed.y += traits.y * jaw;
       transformed.z += traits.z * nose * step(.075,position.z);
      `,
        )
    }
  }
  function paint(index: number, draw: (g: Ink) => void) {
    g.save()
    g.translate((index % 4) * size, (Math.floor(index / 4) * size) / 2)
    g.scale(size / 512, size / 512)
    g.beginPath()
    g.rect(0, 0, 512, 256)
    g.clip()
    draw(g)
    g.restore()
    map.needsUpdate = true
  }
  return {
    material,
    paint,
    dispose() {
      map.dispose()
      material.dispose()
    },
  }
}

function jersey(g: Ink, kit: Kit, no: number, compact = false) {
  g.fillStyle = kit.shirt
  g.fillRect(0, 0, 512, 256)
  if (kit.stripe) {
    g.fillStyle = kit.stripe
    if (kit.pattern === 'hoops') {
      for (let y = 24; y < 256; y += 64) g.fillRect(0, y, 512, 28)
    } else if (kit.pattern === 'band') {
      g.fillRect(0, 84, 256, 44)
    } else if (kit.pattern === 'sash') {
      g.beginPath()
      g.moveTo(0, 0)
      g.lineTo(256, 256)
      g.lineTo(0, 256)
      g.fill()
    } else if (kit.pattern === 'halves') {
      g.fillRect(0, 0, 128, 256)
      g.fillRect(384, 0, 128, 256)
    } else {
      for (const x of [34, 96, 158, 220]) g.fillRect(x, 0, 32, 256)
      for (const x of [280, 456]) g.fillRect(x, 0, 32, 256)
    }
  }
  // Double seams down each side, shoulder panels, hem and tonal knit.
  g.fillStyle = kit.trim
  for (const x of [0, 256, 512]) {
    g.globalAlpha = 0.16
    g.fillRect(x - 24, 0, 48, 256)
    g.globalAlpha = 0.88
    g.fillRect(x - 8, 0, 3, 256)
    g.fillRect(x + 5, 0, 3, 256)
  }
  g.globalAlpha = 0.34
  for (let i = 0; i < 2; i++) g.fillRect(0, 244 + i * 4, 512, 1.5)
  g.globalAlpha = 1
  for (const x of [128, 384]) {
    g.beginPath()
    g.moveTo(x - 54, 0)
    g.lineTo(x + 54, 0)
    g.quadraticCurveTo(x, x === 128 ? 62 : 34, x - 54, 0)
    g.fill()
    g.lineWidth = 3
    g.strokeStyle = kit.trim
    g.beginPath()
    for (const s of [-1, 1]) {
      g.moveTo(x + s * 50, 4)
      g.lineTo(x + s * 109, 24)
      g.lineTo(x + s * 124, 84)
    }
    g.stroke()
  }
  // Original shield with diagonal inset.
  g.beginPath()
  g.moveTo(160, 58)
  g.lineTo(187, 58)
  g.lineTo(186, 76)
  g.quadraticCurveTo(183, 85, 173, 89)
  g.quadraticCurveTo(160, 84, 160, 76)
  g.closePath()
  g.fill()
  g.fillStyle = kit.shirt
  g.fillRect(164, 62, 19, 4)
  g.beginPath()
  g.moveTo(164, 70)
  g.lineTo(183, 70)
  g.lineTo(164, 81)
  g.fill()
  g.fillStyle = kit.trim
  g.font = 'bold 31px Arial'
  g.textAlign = 'center'
  g.fillText(String(no), 82, 83, 40)
  g.fillStyle = kit.trim
  g.font = 'bold 17px Arial'
  g.strokeStyle = kit.shirt
  g.lineWidth = 3
  g.strokeText('A R E N A', 384, 51, 93)
  g.fillText('A R E N A', 384, 51, 93)
  g.save()
  g.translate(384, 58)
  g.scale(1, 1.28)
  g.font = '900 121px Arial'
  g.textBaseline = 'top'
  g.lineJoin = 'round'
  g.strokeStyle = kit.shirt
  g.lineWidth = 6
  g.strokeText(String(no), 0, -6, 107)
  g.fillText(String(no), 0, -6, 107)
  g.restore()
  if (compact) return
  g.fillStyle = '#00000012'
  for (let i = 0; i < 512; i += 4) g.fillRect(i, 0, 1, 256)
  for (let i = 0; i < 256; i += 4) g.fillRect(0, i, 512, 1)
  for (let i = 0; i < 11; i++) {
    const y = 128 + 11 * i,
      x = 147 * (i % 4)
    g.beginPath()
    g.moveTo(x, y - 9)
    g.lineTo(x + 85, y + 7)
    g.lineTo(x + 35, y + 3)
    g.fill()
  }
}

// Facial details remain generic. Only swatches and haircut come from the catalog.
function sample(n: number, stream: number) {
  let x = Math.imul(n ^ (stream * 2654435761), 0x45d9f3b)
  x = Math.imul(x ^ (x >>> 16), 0x45d9f3b)
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296
}
function portrait(g: Ink, look: PlayerLook, seed: number) {
  const { skin, hair: top, cut: style, roots: hair = top } = look
  const oval = (x: number, y: number, rx: number, ry: number, tint: string, angle = 0) => {
    g.beginPath()
    g.ellipse(x, y, rx, ry, angle, 0, TAU)
    g.fillStyle = tint
    g.fill()
  }
  const stroke = (
    x: number,
    y: number,
    cx: number,
    cy: number,
    ex: number,
    ey: number,
    width: number,
    color: string,
  ) => {
    g.beginPath()
    g.moveTo(x, y)
    g.quadraticCurveTo(cx, cy, ex, ey)
    g.lineWidth = width
    g.strokeStyle = color
    g.stroke()
  }
  // Keep the procedural stubble subtle so it doesn't recolour the jaw.
  const beard = Math.max(0, Math.floor(sample(seed, 7) * 8) - 2)
  const peak = sample(seed, 8) * 8
  const eye = sample(seed, 9)
  const brow = sample(seed, 10)
  const mouth = 21 + sample(seed, 11) * 5
  const width = sample(seed, 12)
  g.fillStyle = skin
  g.fillRect(0, 0, 512, 256)
  const fade = g.createLinearGradient(0, 30, 0, 180)
  const shaved = style === 'shaved' || style === 'buzz'
  fade.addColorStop(0, hair + (shaved ? 'bf' : 'ff'))
  fade.addColorStop(0.49, hair + (style === 'locks' || style === 'bun' ? 'f7' : shaved ? '65' : 'c2'))
  fade.addColorStop(0.98, hair + '00')
  g.fillStyle = fade
  if (style !== 'bald') g.fillRect(0, 0, 512, 183)
  // Blend the temples into the hairline, with a darker nape and sideburns.
  g.fillStyle = skin
  g.beginPath()
  g.moveTo(-6, 138)
  g.lineTo(16, 92)
  g.lineTo(32, 110)
  g.lineTo(45, 65)
  g.quadraticCurveTo(54, 52, 72, 60 - peak)
  g.quadraticCurveTo(102, 47, 128, 49 + peak)
  g.quadraticCurveTo(170, 46, 184, 60 - peak)
  g.quadraticCurveTo(203, 55, 211, 65)
  g.lineTo(224, 110)
  g.lineTo(240, 92)
  g.lineTo(266, 138)
  g.lineTo(266, 260)
  g.lineTo(-6, 260)
  g.closePath()
  g.fill()
  const light = g.createRadialGradient(128, 112, 1, 128, 122, 126)
  light.addColorStop(0, '#ffe6cb22')
  light.addColorStop(0.46, '#ffdab00d')
  light.addColorStop(0.8, '#40231225')
  light.addColorStop(1, '#280f0d4d')
  g.fillStyle = light
  g.fillRect(0, 0, 256, 256)
  g.lineCap = 'round'
  for (const s of [-1, 1]) {
    g.save()
    g.translate(128, 0)
    g.scale(s, 1)
    const x = 31 + width * 6
    // Orbital shadow, upper lid, iris and the wet lower rim.
    oval(x, 130, 26, 15, '#32130842', -0.11)
    oval(x, 127, 20, 8, '#32121448', -0.095)
    stroke(x - 15, 124, x + 3, 115, x + 17, 126, 2, '#2c140e5d')
    g.beginPath()
    g.moveTo(x - 14, 132)
    g.quadraticCurveTo(x - 3, 122, x + 15, 129)
    g.quadraticCurveTo(x + 1, 138, x - 14, 132)
    g.fillStyle = '#dfc8ac'
    g.fill()
    oval(x - 0.7, 130.3, 5.9, 4.55, eye > 0.9 ? '#49585b' : eye > 0.76 ? '#5b5430' : '#361e11')
    oval(x - 0.7, 130.3, 3, 3.45, '#120f10')
    oval(x + 1.6 * s, 129, 1.25, 1.35, '#ffffffc0')
    stroke(x - 14, 131, x - 5, 122, x + 15, 128, 2.35, '#241313')
    stroke(x - 11, 134, x - 2, 138, x + 10, 134, 1.1, '#ffdac272')
    // Individual brows taper towards the temples.
    g.beginPath()
    g.moveTo(11, 118)
    g.lineTo(13, 111 + brow * 4)
    g.quadraticCurveTo(42, 103 + brow * 6, 60, 116)
    g.lineTo(57, 118)
    g.quadraticCurveTo(44, 112, 34, 114)
    g.lineTo(13, 120)
    g.fillStyle = hair
    g.fill()
    oval(52, 151, 20, 10, '#ffae8c0a', -0.29)
    oval(8.7, 166, 5.25, 2.85, '#281009bf', 0.11)
    stroke(13, 160, 17, 163, 14, 167, 1.6, '#38180987')
    stroke(5, 171, 5, 176, 9, 183, 2, '#fff0d52a')
    if (beard > 1) {
      const shade = g.createLinearGradient(0, 139, 0, 242)
      shade.addColorStop(0, hair + '2b')
      shade.addColorStop(1, hair + ['', '', '39', '4b', '5e', '75'][beard])
      g.fillStyle = shade
      g.beginPath()
      g.moveTo(0, 205)
      g.lineTo(21, 202)
      g.quadraticCurveTo(33, 185, 49, 183)
      g.quadraticCurveTo(83, 170, 92, 128)
      g.lineTo(130, 111)
      g.lineTo(146, 256)
      g.lineTo(0, 256)
      g.fill()
      for (let i = 0; i < 62; i++) {
        const dx = sample(seed, 60 + i) * 85
        const y = 206 - 0.49 * dx + sample(seed, 131 + i) * 43
        stroke(dx, y, dx - 1, y + 2, dx - 1.3, y + 3.8, 1.2, hair + '3d')
      }
    }
    if (beard === 1 || beard > 2) {
      stroke(2, 179, 17, 174, mouth + 9, 194, beard === 5 ? 8 : 5, hair + '67')
      stroke(2, 176, 18, 174, mouth + 6, 185, 2, hair + '79')
    }
    g.restore()
  }
  oval(128, 160, 6.3, 4.1, '#ffe4be47')
  oval(128, 188, mouth, 5.7, '#843932aa')
  oval(128, 194, mouth - 4, 4.7, '#ba655979')
  stroke(128 - mouth, 190, 128, 188 + sample(seed, 13) * 5, 128 + mouth, 190, 2.7, '#381715')
  stroke(119, 195, 128, 196, 136, 195, 1.4, '#ffdaba79')
  oval(128, 203, 13, 3, '#47201c52')
}

// Vertex spacing is densest near the eyes, nose and mouth. Build just one
// face mesh: individual jaw, nose and brow weights travel with each instance.
function faceGeometry() {
  const geometry = sculpt(
    [
      [-0.124, 0.012, 0.018, 0.057, 0.67],
      [-0.119, 0.033, 0.041, 0.052, 0.89],
      [-0.111, 0.043, 0.057, 0.04, 0.97],
      [-0.097, 0.056, 0.069, 0.024],
      [-0.083, 0.064, 0.077, 0.014, 0.93],
      [-0.074, 0.068, 0.081, 0.01, 0.95],
      [-0.067, 0.0705, 0.084, 0.0077, 0.967],
      [-0.063, 0.0718, 0.0855, 0.0067, 0.972],
      [-0.059, 0.073, 0.087, 0.0057, 0.98],
      [-0.051, 0.075, 0.09, 0.0037, 0.987],
      [-0.042, 0.077, 0.093, 0.002, 0.99],
      [-0.037, 0.078, 0.0945, 0.001, 0.995],
      [-0.031, 0.079, 0.096, 0],
      [-0.022, 0.08, 0.0975, -0.0015],
      [-0.014, 0.0805, 0.098, -0.002],
      [-0.009, 0.0806, 0.0984, -0.0024, 0.99],
      [-0.003, 0.0807, 0.0988, -0.0028, 0.975],
      [0.004, 0.0808, 0.0995, -0.003, 0.97],
      [0.012, 0.081, 0.1005, -0.003, 0.985],
      [0.019, 0.0813, 0.1015, -0.0035],
      [0.037, 0.082, 0.103, -0.005],
      [0.059, 0.083, 0.104, -0.009],
      [0.079, 0.075, 0.094, -0.009],
      [0.097, 0.065, 0.075, -0.011],
      [0.11, 0.052, 0.063, -0.012],
      [0.12, 0.031, 0.046, -0.011],
      [0.125, 0.001, 0.001, -0.011],
    ],
    40,
    (p, a) => {
      if (Math.cos(a) < 0.12) return 0.87
      const x = Math.abs(p.x),
        y = p.y
      const bump = (cx: number, cy: number, w: number, h: number) =>
        Math.exp(-(((x - cx) / w) ** 2 + ((y - cy) / h) ** 2))
      const tip = bump(0, -0.033, 0.013, 0.009),
        nostril = bump(0.011, -0.038, 0.009, 0.007)
      const bridge = bump(0, -0.015, 0.012, 0.031),
        socket = bump(0.034, -0.002, 0.019, 0.014)
      const eye = bump(0.033, -0.004, 0.012, 0.006),
        brow = bump(0.035, 0.014, 0.028, 0.01)
      const cheek = bump(0.046, -0.026, 0.028, 0.018),
        chin = bump(0, -0.106, 0.034, 0.022)
      const lip = bump(0, -0.062, 0.029, 0.01)
      p.z += tip * 0.017 + nostril * 0.008 + bridge * 0.016 + eye * 0.004 - socket * 0.009 + brow * 0.006
      p.z += cheek * 0.011 + chin * 0.007 + lip * 0.006
      p.z -= 0.005 * bump(0.048, -0.056, 0.021, 0.019)
      return 1 - 0.16 * socket + 0.05 * brow + 0.075 * cheek - 0.11 * nostril
    },
    true,
  )
  return geometry
}

function earGeometry() {
  return sculpt(
    [
      [-0.03, 0.002, 0.002, 0, 0.76],
      [-0.025, 0.008, 0.01, 0.001, 0.94],
      [-0.016, 0.012, 0.014, -0.001, 0.84],
      [-0.007, 0.011, 0.016, 0.001, 0.82],
      [0.004, 0.011, 0.017, -0.002],
      [0.017, 0.015, 0.019, -0.004],
      [0.024, 0.01, 0.015, -0.006],
      [0.027, 0.003, 0.002, -0.007],
    ],
    12,
    (p, a, i) => {
      // Leave a raised outer rim around a darker concha.
      const recess = Math.pow(Math.abs(Math.sin(a)), 5) * Math.exp(-(((i - 3.7) / 1.3) ** 2))
      p.x *= 1 - 0.45 * recess
      return 0.88 - 0.43 * recess
    },
  )
}

function cutGeometry(style: Cut) {
  const locks = style === 'locks',
    braid = style === 'braids'
  const curled = style === 'curls' || style === 'coils'
  const swept = style === 'swept' || style === 'bun'
  const buzz = style === 'buzz'
  const rows: Ring[] = [
    [-0.006, 0.081, 0.101, -0.009, 0.4],
    [0.015, 0.086, 0.111, -0.008, 0.54],
    [0.037, 0.088, 0.113, -0.009, 0.76],
    [0.055, 0.087, 0.111, -0.008, 0.86],
    [0.071, 0.083, 0.105, -0.008, 0.95],
    [0.087, 0.075, 0.093, -0.007],
    [0.102, 0.066, 0.08, -0.006],
    [0.115, 0.05, 0.066, -0.007],
    [0.124, 0.032, 0.042, -0.007],
    [0.129, 0.015, 0.022, -0.008],
    [0.13, 0.0001, 0.0001, -0.009],
  ]
  return sculpt(rows, braid || locks ? 48 : curled ? 40 : 32, (p, a, i) => {
    const front = Math.cos(a),
      temple = Math.sin(a),
      f = Math.max(0, front)
    const crown = Math.max(0, Math.min(1, (i - 1) / 5))
    const nape = Math.max(0, -front)
    const flow = Math.cos(14 * a + 1.47 * i) * Math.cos(5 * a - 0.77 * i)
    const lift = f * 0.066 - nape * 0.041 + 0.013 * f ** 4
    p.y += Math.max(0, 1 - i / 6) * lift
    if (i < 2) {
      p.z += 0.005 * f
      p.z -= 0.002 * nape
    }
    if (i === 0) p.x *= 0.973
    p.x += temple * 0.0045 * Math.sin((Math.PI * i) / 10)
    p.z += front * 0.004 * Math.sin((Math.PI * i) / 10)
    const fringe = style === 'crop' ? -0.008 * f * f : 0
    p.y += Math.max(0, 1 - i / 3) * fringe
    if (buzz) {
      // A close crop follows the crown. Fade the short sides into the scalp.
      const edge = Math.max(0, 1 - i / 5)
      p.y += edge * (0.017 + 0.008 * nape)
      p.x *= 1 - edge * 0.032
      p.z *= 1 - edge * 0.018
      return 0.87 + 0.07 * flow
    }
    let shade = 0.94 + 0.07 * flow
    if (style === 'quiff') {
      const ruffle = 0.005 * flow * Math.sin((i * Math.PI) / 10)
      p.y += crown * (0.029 + 0.13 * p.x) + ruffle
      p.z += 0.023 * f * crown + 0.007 * crown
      p.x += 0.014 * crown * crown + 0.0025 * temple * Math.sin((i * Math.PI) / 10)
      shade *= 1 + 0.21 * flow
    }
    if (style === 'crop') {
      p.y += 0.006 * crown + 0.0027 * flow * Math.sin((i * Math.PI) / 10)
      p.z += 0.006 * f * crown
      shade *= 1 + 0.12 * flow
    }
    if (curled) {
      const full = style === 'coils'
      const t = Math.min(1, i / 3),
        patch = Math.sin(9 * a + i * 2) * Math.cos(7 * a - i)
      const wave = (patch * 0.008 + flow * 0.006) * Math.sin((i * Math.PI) / 10)
      const increase = t * (full ? 0.025 : 0.009) + wave
      p.y += crown * (full ? 0.048 : 0.025) + wave
      p.z += front * increase * (1 - crown * 0.9)
      p.x += temple * increase * (1 - crown * 0.9)
      p.y -= full ? Math.max(0, 1 - i / 4) * 0.011 : 0
      shade *= 1 + 0.33 * patch + 0.22 * flow
    }
    if (braid || swept) {
      const line = braid ? Math.cos(p.x * 288) : Math.sin(a * 12 + i * 0.75)
      const ridge = braid ? 0.005 * line + 0.002 : 0.002 * line
      p.y += (braid ? 0.008 : 0.015) * crown + ridge * Math.sin((i * Math.PI) / 10)
      p.x += temple * ridge * (1 - crown * 0.95)
      p.z += front * ridge * (1 - crown * 0.95) - 0.014 * crown
      shade *= 1 + (braid ? 0.42 : 0.19) * line
      if (style === 'swept') p.x -= 0.01 * crown * crown
    }
    if (locks) {
      const ripple = Math.sin(a * 13 + i * 0.1)
      const drape = Math.max(0, 1 - i / 6) * Math.pow(1 - f, 2)
      const width = 0.013 + 0.011 * ripple
      p.y += 0.018 * crown - drape * (0.068 + 0.028 * Math.cos(a * 11))
      p.x += temple * width * (1 - crown * 0.76)
      p.z += front * width * (1 - crown * 0.76)
      shade *= 1 + 0.36 * ripple
    }
    return shade
  })
}

// Rigid pieces overlap across bending joints. Limb profiles run from the
// proximal to the distal joint with Y along the bone and Z facing forwards.
function rig(scene: T.Scene) {
  const cloth = new T.MeshLambertMaterial({ vertexColors: true })
  const batches: T.InstancedMesh[] = []
  function batch(name: string, geo: T.BufferGeometry, count = 1, material = cloth) {
    const mesh = new T.InstancedMesh(geo, material, count * 22)
    mesh.name = 'Arena / ' + name
    mesh.frustumCulled = false
    mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
    mesh.count = 0
    batches.push(mesh)
    scene.add(mesh)
    return mesh
  }

  const shades = new Map<string, T.Color>()
  const scale = new T.Vector3(),
    axis = new T.Vector3(),
    down = new T.Vector3(0, -1, 0)
  const dimensions = new T.Vector3()
  const local = new T.Matrix4(),
    segment = new T.Matrix4(),
    foot = new T.Matrix4()
  const swing = new T.Quaternion(),
    flip = new T.Quaternion(0, 0, 1, 0)

  function along(body: T.Matrix4, start: T.Vector3, end: T.Vector3, length: number) {
    axis.subVectors(end, start)
    const distance = axis.length()
    const ratio = distance / length
    swing.setFromUnitVectors(down, axis.divideScalar(distance || 1)).multiply(flip)
    segment.compose(start, swing, scale.set(1, ratio, 1)).premultiply(body)
  }

  function shade(tint: string) {
    let color = shades.get(tint)
    if (!color) {
      color = new T.Color(tint)
      shades.set(tint, color)
    }

    return color
  }
  function put(
    mesh: T.InstancedMesh,
    base: T.Matrix4,
    tint: string,
    x = 0,
    y = 0,
    z = 0,
    w = 1,
    h = 1,
    d = 1,
  ) {
    const color = shade(tint)
    // The common cases are a bone's own matrix or just a change of girth.
    // Avoid composing a second transform for every joint of every player.
    if (x || y || z) {
      local.makeScale(w, h, d).setPosition(x, y, z).premultiply(base)
      mesh.setMatrixAt(mesh.count, local)
    } else if (w === 1 && h === 1 && d === 1) {
      mesh.setMatrixAt(mesh.count, base)
    } else {
      mesh.setMatrixAt(mesh.count, local.copy(base).scale(dimensions.set(w, h, d)))
    }
    mesh.setColorAt(mesh.count++, color)
  }

  return {
    batch,
    along,
    put,
    segment,
    scale,
    foot,
    shade,
    begin() {
      for (const mesh of batches) mesh.count = 0
    },

    end() {
      for (const mesh of batches) {
        if (!mesh.count) continue
        mesh.instanceMatrix.needsUpdate = true
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
      }
    },
    dispose() {
      for (const mesh of batches) {
        scene.remove(mesh)
        mesh.geometry.dispose()
        mesh.dispose()
      }
      shades.clear()
      cloth.dispose()
    },
  }
}

// For a player a few dozen pixels high we keep the same pose and joints, but
// model both the limb and its clothing in one profile. Each colour boundary
// is a pair of close rings so the seam stays sharp without an extra draw.
function mobileModel(scene: T.Scene, detailedHeads = false) {
  const { batch, begin, end, dispose, along, put, segment, scale, foot, shade } = rig(scene)
  const fabric = atlas(128, false, true)
  // Replay faces keep stable tiles even as the camera culls distant players.
  const portraits = detailedHeads ? atlas(128, false, true) : undefined
  const stamps: number[] = []
  function prepareFace(i: number, look: PlayerLook, seed: number) {
    if (!portraits || stamps[i] === seed) return
    stamps[i] = seed
    portraits.paint(i, (g) => portrait(g, look, seed))
  }
  // Populate all 22 tiles before the first upload, including players out of view.
  // A camera pan must never repaint the atlas and regenerate its mipmaps.
  const shirts: Kit[] = []
  const numbers: number[] = []
  function prepareShirt(index: number, kit: Kit, shirtNo: number) {
    if (shirts[index] === kit && numbers[index] === shirtNo) return
    shirts[index] = kit
    numbers[index] = shirtNo
    fabric.paint(index, (g) => jersey(g, kit, shirtNo, true))
  }
  const slots = new T.InstancedBufferAttribute(new Float32Array(22), 1).setUsage(T.DynamicDrawUsage)
  const shirt = batch(
    'shirt',
    sculpt(
      [
        [0.018, 0.085, 0.08, 0, 0.54],
        [0.027, 0.2, 0.14, -0.01, 0.83],
        [0.108, 0.185, 0.124, -0.003, 0.9],
        [0.207, 0.176, 0.12],
        [0.393, 0.22, 0.141],
        [0.503, 0.23, 0.122, -0.01],
        [0.55, 0.211, 0.109, -0.011],
        [0.596, 0.081, 0.085, -0.004, 0.7],
      ],
      12,
    ),
    1,
    fabric.material,
  )
  shirt.geometry.setAttribute('arenaSlot', slots)
  const waist = batch(
    'waist',
    sculpt(
      [
        [-0.108, 0.072, 0.07, -0.014, 0.66],
        [-0.047, 0.185, 0.133, -0.016, 0.87],
        [0.018, 0.193, 0.141, -0.013],
        [0.076, 0.162, 0.116, 0, 0.78],
      ],
      8,
    ),
  )
  const neck = batch(
    'neck',
    sculpt(
      [
        [0.55, 0.091, 0.085, 0, 0.64],
        [0.637, 0.072, 0.069, 0.005, 0.78],
        [0.709, 0.077, 0.075, 0.024, 0.63],
      ],
      8,
    ),
  )
  const face = batch(
    'head',
    sculpt(
      [
        [-0.119, 0.013, 0.019, 0.051, 0.63],
        [-0.092, 0.061, 0.074, 0.019, 0.84],
        [-0.034, 0.081, 0.095],
        [0.012, 0.084, 0.102, -0.003],
        [0.063, 0.081, 0.102, -0.009],
        [0.106, 0.054, 0.069, -0.012],
        [0.126, 0.001, 0.001, -0.011],
      ],
      8,
      (p, a, row) => {
        const front = Math.max(0, Math.cos(a))
        if (row === 2) p.z += 0.019 * front ** 8
        return 1 - (row === 3 ? 0.24 * front : 0)
      },
    ),
    2,
    portraits?.material,
  )
  const extras = portraits ? batch('hair pins', face.geometry.clone(), 2) : face
  if (portraits) face.geometry.setAttribute('arenaSlot', slots)
  const hair = batch(
    'hair',
    sculpt(
      [
        [-0.015, 0.085, 0.108, -0.006, 0.6],
        [0.052, 0.092, 0.117, -0.006, 0.82],
        [0.089, 0.08, 0.1, -0.008],
        [0.12, 0.051, 0.069, -0.007],
        [0.134, 0.001, 0.001, -0.009],
      ],
      8,
      (p, a, row) => {
        const front = Math.cos(a)
        p.y += Math.max(0, 1 - row / 2) * (front > 0 ? 0.08 : 0.034) * front
        return 1
      },
    ),
  )
  const profiles: Partial<Record<Cut, [number, number, number]>> = {
    buzz: [0.98, 0.98, 0.98],
    shaved: [0.97, 0.96, 0.97],
    quiff: [1.04, 1.24, 1.12],
    curls: [1.15, 1.19, 1.08],
    coils: [1.32, 1.37, 1.24],
    locks: [1.21, 1.14, 1.16],
    swept: [1.04, 1.13, 1.04],
    bun: [1.04, 1.08, 1.08],
  }

  const twoTone = new T.MeshLambertMaterial({ vertexColors: true })
  twoTone.customProgramCacheKey = () => 'arena-shirt-and-skin'
  twoTone.onBeforeCompile = (shader) => {
    shader.vertexShader =
      'attribute vec3 detailTint;\nattribute float detailMask;\n' +
      shader.vertexShader.replace(
        '#include <color_vertex>',
        `
        #include <color_vertex>
        vColor.xyz = mix(vColor.xyz, detailTint * color.xyz, detailMask);
      `,
      )
  }
  const accents: T.InstancedBufferAttribute[] = []
  function limb(name: string, rows: Ring[], sides: number, boundary: number) {
    const mesh = batch(name, sculpt(rows, sides), 2, twoTone)
    const mask = new Uint8Array(rows.length * (sides + 1))
    mask.fill(1, boundary * (sides + 1))
    const tint = new T.InstancedBufferAttribute(new Float32Array(44 * 3), 3).setUsage(T.DynamicDrawUsage)
    mesh.geometry.setAttribute('detailMask', new T.BufferAttribute(mask, 1))
    mesh.geometry.setAttribute('detailTint', tint)
    accents.push(tint)
    return (primary: string, secondary: string, width: number) => {
      const color = shade(secondary)
      tint.setXYZ(mesh.count, color.r, color.g, color.b)
      put(mesh, segment, primary, 0, 0, 0, width, 1, width)
    }
  }
  const thigh = limb(
    'shorts and thighs',
    [
      [-0.029, 0.062, 0.079],
      [0.067, 0.108, 0.128],
      [0.195, 0.107, 0.117, 0.005, 0.92],
      [0.248, 0.106, 0.115, 0.005],
      [0.254, 0.086, 0.097, 0.005, 0.61],
      [0.324, 0.078, 0.095, 0.008],
      [0.401, 0.061, 0.068, 0.005],
      [0.46, 0.063, 0.068, 0.006],
      [0.507, 0.019, 0.022, 0.007, 0.82],
    ],
    8,
    4,
  )
  const shin = limb(
    'knees and socks',
    [
      [-0.023, 0.053, 0.06],
      [0.065, 0.054, 0.06],
      [0.083, 0.054, 0.059],
      [0.086, 0.063, 0.069],
      [0.155, 0.069, 0.08, -0.011],
      [0.28, 0.05, 0.054, -0.008],
      [0.381, 0.042, 0.046, 0, 0.93],
      [0.46, 0.044, 0.044, 0, 0.71],
    ],
    8,
    3,
  )
  const upperArm = limb(
    'sleeves and arms',
    [
      [-0.04, 0.026, 0.031],
      [0.028, 0.078, 0.091],
      [0.16, 0.073, 0.079],
      [0.171, 0.062, 0.068, 0, 0.72],
      [0.22, 0.059, 0.062],
      [0.31, 0.042, 0.047],
      [0.35, 0.013, 0.015],
    ],
    6,
    3,
  )
  const forearm = limb(
    'forearms and hands',
    [
      [-0.012, 0.038, 0.041],
      [0.054, 0.052, 0.05],
      [0.227, 0.031, 0.032],
      [0.262, 0.029, 0.033],
      [0.267, 0.031, 0.035],
      [0.315, 0.035, 0.05, 0.009],
      [0.39, 0.023, 0.039, 0.024],
      [0.423, 0.006, 0.012, 0.036],
    ],
    6,
    4,
  )
  const boot = batch(
    'boots',
    sculpt(
      [
        [-0.078, 0.009, 0.028, 0.062, 0.35],
        [-0.073, 0.055, 0.145, 0.07, 0.56],
        [-0.043, 0.058, 0.149, 0.071],
        [-0.018, 0.052, 0.114, 0.044],
        [0.017, 0.049, 0.067, 0.008],
        [0.032, 0.043, 0.048],
      ],
      8,
    ),
    2,
  )

  return {
    begin,
    prepareShirt,
    prepareFace,
    draw(
      pose: AthletePose,
      kit: Kit,
      _shirtNo: number,
      seed: number,
      keeper: boolean,
      look: PlayerLook,
      build = 1,
      fixedSlot = shirt.count,
    ) {
      const { body, torso, head } = pose
      // Draw order may change every frame when the camera culls distant players.
      // Only change the index attribute. Repainting the entire atlas here stalls mobile GPUs.
      slots.setX(shirt.count, fixedSlot)
      const { skin, cut } = look
      put(shirt, torso, '#fff')
      put(waist, body, kit.shorts)
      put(neck, torso, skin)
      put(face, head, portraits ? '#fff' : skin)
      if (cut !== 'bald') {
        const shape = profiles[cut]
        put(hair, head, look.hair, 0, 0, 0, shape?.[0], shape?.[1], shape?.[2])
        if (cut === 'bun') put(extras, head, look.hair, 0, 0.082, -0.115, 0.6, 0.44, 0.55)
        if (cut === 'locks') put(extras, head, look.hair, 0, -0.02, -0.075, 1.15, 1.14, 0.58)
      }
      const bootsTint = boots[(seed >>> 3) % boots.length]
      const muscle = Math.min(1.13, Math.max(0.89, build)) - 1
      const sleeve = keeper ? kit.shirt : skin
      for (const { hip, knee, ankle, shoulder, elbow, wrist, boot: orientation } of pose.limbs) {
        along(body, hip, knee, 0.456)
        thigh(kit.shorts, skin, 1 + 0.6 * muscle)
        along(body, knee, ankle, 0.452)
        shin(skin, kit.socks, 1 + 0.54 * muscle)
        foot.compose(ankle, orientation, scale.setScalar(1)).premultiply(body)
        put(boot, foot, bootsTint)
        along(body, shoulder, elbow, 0.31)
        upperArm(kit.sleeve ?? kit.shirt, sleeve, 1 + 0.64 * muscle)
        along(body, elbow, wrist, 0.262)
        forearm(sleeve, keeper ? '#fffce6' : skin, keeper ? 1.16 : 1 + 0.82 * muscle)
      }
    },
    end() {
      slots.needsUpdate = true
      for (const accent of accents) accent.needsUpdate = true
      end()
    },
    dispose() {
      dispose()
      fabric.dispose()
      portraits?.dispose()
      twoTone.dispose()
    },
  }
}

export function createAthleteModel(scene: T.Scene, mobile = false, detailedHeads = false) {
  if (mobile) return mobileModel(scene, detailedHeads)
  const { batch, begin, end, dispose, along, put, segment, scale, foot } = rig(scene)
  const stamps: string[] = []
  const fabric = atlas(512),
    faces = atlas(384, true)
  const jerseyMesh = batch(
    'shirt',
    sculpt(
      [
        [0.017, 0.023, 0.02, 0, 0.53],
        [0.02, 0.195, 0.137, -0.009, 0.65],
        [0.041, 0.2, 0.141, -0.012, 0.83],
        [0.073, 0.174, 0.116, -0.007, 0.58],
        [0.099, 0.187, 0.123, -0.007],
        [0.119, 0.176, 0.124, 0, 0.77],
        [0.153, 0.179, 0.124, 0.001],
        [0.18, 0.175, 0.118, 0, 0.86],
        [0.231, 0.178, 0.119],
        [0.264, 0.186, 0.126, 0.003, 0.91],
        [0.299, 0.195, 0.128, 0.001],
        [0.343, 0.205, 0.13, -0.004, 0.9],
        [0.395, 0.222, 0.142],
        [0.447, 0.226, 0.137, -0.003],
        [0.481, 0.228, 0.123, -0.013],
        [0.523, 0.228, 0.119, -0.012],
        [0.548, 0.212, 0.108, -0.011],
        [0.566, 0.158, 0.099, -0.006],
        [0.595, 0.098, 0.086, -0.003, 0.7],
        [0.602, 0.018, 0.015, 0, 0.57],
      ],
      24,
      (p, a, i) => {
        const fold = Math.sin(5 * a + i * 0.68) * Math.sin(i * 0.97 + 2 * a)
        const seam = Math.sin(11 * a + p.y * 6)
        const amount = (p.y < 0.3 ? 0.009 : 0.0035) * fold + seam * 0.002
        p.z += Math.cos(a) * amount
        p.x += Math.sin(a) * amount
        p.y += Math.sin(a * 2 + i * 0.67) * (p.y < 0.27 ? 0.012 : 0.003)
        return 0.94 + fold * 0.055 + seam * 0.052
      },
    ),
    1,
    fabric.material,
  )
  const neck = batch(
    'neck',
    sculpt([
      [0.506, 0.096, 0.085, -0.004, 0.6],
      [0.574, 0.078, 0.076, 0, 0.83],
      [0.63, 0.069, 0.068, 0.005, 0.65],
      [0.706, 0.078, 0.074, 0.023, 0.48],
    ]),
  )
  const neckband = batch(
    'neckline',
    sculpt(
      [
        [0.574, 0.109, 0.097],
        [0.588, 0.106, 0.095],
        [0.599, 0.098, 0.088],
        [0.605, 0.074, 0.074],
      ],
      16,
      (p, a) => {
        p.y -= 0.024 * Math.pow(Math.max(Math.cos(a), 0), 6)
        return 0.89
      },
    ),
  )
  const hips = batch(
    'waist',
    sculpt(
      [
        [-0.109, 0.085, 0.075, -0.014, 0.62],
        [-0.087, 0.152, 0.106, -0.017, 0.86],
        [-0.044, 0.187, 0.132, -0.014, 0.93],
        [0.018, 0.19, 0.14, -0.014, 0.91],
        [0.053, 0.183, 0.125, -0.006, 0.7],
        [0.079, 0.163, 0.116, 0, 0.65],
        [0.083, 0.05, 0.042],
      ],
      18,
    ),
  )
  const face = batch('face', faceGeometry(), 1, faces.material)
  const traits = new T.InstancedBufferAttribute(new Float32Array(22 * 3), 3)
  face.geometry.setAttribute('traits', traits)
  const ear = batch('ears', earGeometry(), 2)
  const styles = new Map(
    haircuts.map(
      (style) =>
        [style, style === 'shaved' || style === 'bald' ? null : batch(style, cutGeometry(style))] as const,
    ),
  )
  const knot = batch(
    'hair knot',
    sculpt(
      [
        [-0.042, 0.004, 0.004],
        [-0.034, 0.035, 0.037],
        [-0.018, 0.046, 0.049],
        [0.006, 0.049, 0.052],
        [0.025, 0.041, 0.04],
        [0.041, 0.02, 0.024],
        [0.044, 0.001, 0.002],
      ],
      16,
      (p, a, i) => 0.85 + 0.2 * Math.sin(a * 7 + i * 0.5),
    ),
  )
  const skull = new T.Matrix4()
  const thigh = batch(
    'quadriceps',
    sculpt(
      [
        [0.195, 0.089, 0.09, 0, 0.62],
        [0.242, 0.087, 0.096, 0, 0.74],
        [0.281, 0.084, 0.097, 0.008],
        [0.327, 0.077, 0.094, 0.008],
        [0.38, 0.063, 0.073, 0.006],
        [0.411, 0.059, 0.066, 0.004, 0.83],
        [0.45, 0.061, 0.067, 0.004],
        [0.482, 0.054, 0.059, 0.008],
        [0.505, 0.036, 0.036, 0.01, 0.84],
        [0.515, 0.006, 0.006, 0, 0.7],
      ],
      12,
    ),
    2,
  )
  const shorts = batch(
    'shorts',
    sculpt(
      [
        [-0.036, 0.037, 0.054],
        [-0.014, 0.07, 0.098, -0.011],
        [0.028, 0.096, 0.123, -0.008],
        [0.08, 0.107, 0.127, 0, 0.88],
        [0.133, 0.106, 0.12, 0.001],
        [0.17, 0.104, 0.114, 0.005, 0.8],
        [0.207, 0.11, 0.117, 0.006],
        [0.243, 0.104, 0.116, 0.005, 0.94],
        [0.258, 0.101, 0.113, 0.005],
        [0.26, 0.075, 0.076, 0, 0.55],
      ],
      14,
      (p, a, i) => {
        const f = Math.sin(a * 6 + i * 0.37)
        p.x += f * 0.004
        p.y += Math.sin(a * 2) * 0.008
        return 0.93 + 0.09 * f
      },
    ),
    2,
  )
  const hem = batch(
    'shorts trim',
    sculpt(
      [
        [0.235, 0.112, 0.123, 0.005],
        [0.245, 0.11, 0.123, 0.005],
      ],
      14,
    ),
    2,
  )
  const shin = batch(
    'knees',
    sculpt(
      [
        [-0.027, 0.054, 0.06],
        [0.019, 0.057, 0.065],
        [0.059, 0.054, 0.062, 0.001],
        [0.143, 0.043, 0.048, -0.006],
      ],
      12,
    ),
    2,
  )
  const socks = batch(
    'socks',
    sculpt(
      [
        [0.078, 0.056, 0.06],
        [0.083, 0.062, 0.067],
        [0.131, 0.067, 0.078, -0.008],
        [0.172, 0.066, 0.077, -0.011],
        [0.206, 0.061, 0.073, -0.011],
        [0.277, 0.047, 0.052, -0.008],
        [0.352, 0.039, 0.045],
        [0.367, 0.042, 0.045, 0, 0.91],
        [0.377, 0.039, 0.045, 0, 0.78],
        [0.391, 0.042, 0.048, 0, 0.96],
        [0.413, 0.04, 0.045, 0, 0.86],
        [0.46, 0.044, 0.044, 0, 0.65],
      ],
      12,
    ),
    2,
  )
  const piping = batch(
    'sock stripes',
    sculpt(
      [
        [0.092, 0.065, 0.071, -0.001],
        [0.107, 0.067, 0.074, -0.004],
      ],
      12,
    ),
    2,
  )
  const boot = batch(
    'boots',
    sculpt(
      [
        [-0.065, 0.052, 0.144, 0.069, 0.74],
        [-0.051, 0.057, 0.147, 0.071],
        [-0.033, 0.055, 0.143, 0.069],
        [-0.022, 0.052, 0.117, 0.05],
        [-0.005, 0.049, 0.087, 0.023],
        [0.017, 0.048, 0.065, 0.008, 0.82],
        [0.03, 0.044, 0.048, 0, 0.62],
      ],
      16,
    ),
    2,
  )
  const sole = batch(
    'sole plates',
    sculpt(
      [
        [-0.079, 0.005, 0.016, 0.05, 0.72],
        [-0.077, 0.051, 0.139, 0.069, 0.76],
        [-0.071, 0.055, 0.146, 0.07, 0.86],
        [-0.059, 0.055, 0.146, 0.07],
      ],
      16,
    ),
    2,
  )
  const studs = batch(
    'studs',
    sculpt(
      [
        [-0.086, 0.009, 0.01],
        [-0.074, 0.014, 0.014],
      ],
      5,
    ),
    12,
  )
  const lace = batch(
    'laces',
    sculpt(
      [
        [-0.002, 0.039, 0.008, 0, 0.8],
        [0.002, 0.04, 0.008],
        [0.004, 0.024, 0.006],
      ],
      8,
    ),
    6,
  )
  const deltoid = batch(
    'sleeves',
    sculpt(
      [
        [-0.044, 0.012, 0.024],
        [-0.032, 0.045, 0.051],
        [-0.008, 0.065, 0.078],
        [0.037, 0.073, 0.088, 0, 0.96],
        [0.111, 0.07, 0.081],
        [0.13, 0.069, 0.079, 0, 0.83],
        [0.16, 0.071, 0.077],
        [0.175, 0.07, 0.076],
        [0.176, 0.047, 0.046, 0, 0.54],
      ],
      12,
    ),
    2,
  )
  const cuff = batch(
    'sleeve trim',
    sculpt(
      [
        [0.155, 0.079, 0.08],
        [0.165, 0.078, 0.079],
      ],
      12,
    ),
    2,
  )
  const bicep = batch(
    'upper arms',
    sculpt(
      [
        [0.095, 0.06, 0.074],
        [0.17, 0.063, 0.069, 0, 0.67],
        [0.207, 0.059, 0.062, 0.002],
        [0.253, 0.046, 0.052, 0, 0.91],
        [0.301, 0.04, 0.045, -0.002],
        [0.327, 0.036, 0.041, -0.004],
        [0.35, 0.021, 0.022, -0.004],
        [0.354, 0.001, 0.001],
      ],
      10,
    ),
    2,
  )
  const forearm = batch(
    'forearms',
    sculpt(
      [
        [-0.012, 0.037, 0.041],
        [0.025, 0.048, 0.046],
        [0.063, 0.049, 0.047, 0.001],
        [0.122, 0.042, 0.039],
        [0.201, 0.031, 0.031],
        [0.246, 0.026, 0.028],
        [0.274, 0.027, 0.028],
      ],
      10,
    ),
    2,
  )
  const hand = batch(
    'hands',
    sculpt(
      [
        [0.241, 0.024, 0.026],
        [0.279, 0.028, 0.034],
        [0.304, 0.026, 0.046, 0.004],
        [0.339, 0.024, 0.045, 0.007],
        [0.372, 0.021, 0.041, 0.014],
        [0.409, 0.017, 0.03, 0.028],
        [0.423, 0.006, 0.01, 0.038],
      ],
      10,
    ),
    2,
  )
  const thumb = batch(
    'thumbs',
    sculpt(
      [
        [0.289, 0.018, 0.013, 0.034],
        [0.315, 0.021, 0.02, 0.045],
        [0.348, 0.015, 0.015, 0.056],
        [0.356, 0.006, 0.008, 0.061],
      ],
      7,
    ),
    2,
  )
  const gloveBand = batch(
    'goalkeeper cuff',
    sculpt(
      [
        [0.207, 0.045, 0.044],
        [0.269, 0.043, 0.043],
      ],
      10,
    ),
    2,
  )

  return {
    begin,
    draw(
      pose: AthletePose,
      kit: Kit,
      shirtNo: number,
      seed: number,
      keeper: boolean,
      look: PlayerLook,
      build = 1,
    ) {
      const { body, torso, head } = pose
      const slot = jerseyMesh.count
      const { skin, hair, cut: style } = look
      const shoes = boots[(seed >> 3) % boots.length]
      const stamp = [
        seed,
        skin,
        hair,
        style,
        look.roots,
        shirtNo,
        kit.shirt,
        kit.trim,
        kit.stripe,
        kit.pattern,
      ].join('/')
      if (stamps[slot] !== stamp) {
        stamps[slot] = stamp
        fabric.paint(slot, (g) => jersey(g, kit, shirtNo))
        traits.setXYZ(
          slot,
          (sample(seed, 2) - 0.5) * 0.34,
          (sample(seed, 3) - 0.5) * 0.014,
          (sample(seed, 4) - 0.5) * 0.012,
        )
        traits.needsUpdate = true
        faces.paint(slot, (g) => portrait(g, look, seed))
      }
      put(hips, body, kit.shorts)
      put(jerseyMesh, torso, '#fff')
      put(neckband, torso, kit.trim)
      put(neck, torso, skin)
      skull
        .makeScale(
          0.945 + 0.11 * sample(seed, 5),
          0.978 + 0.044 * sample(seed, 6),
          0.942 + 0.116 * sample(seed, 14),
        )
        .premultiply(head)
      put(face, skull, '#fff')
      const cut = styles.get(style)
      if (cut) put(cut, skull, hair)
      if (style === 'bun') put(knot, skull, hair, 0, 0.08, -0.116)
      const muscle = Math.min(1.13, Math.max(0.89, build))
      const arm = 1 + 0.82 * (muscle - 1),
        thighWidth = 1 + 0.6 * (muscle - 1)
      const calf = 1 + 0.54 * (muscle - 1),
        sleeve = 1 + 0.46 * (muscle - 1)
      for (const limb of pose.limbs) {
        const { side, hip, knee, ankle, shoulder, elbow, wrist } = limb
        put(ear, skull, skin, side * 0.079, -0.013, -0.005)
        along(body, hip, knee, 0.456)
        put(thigh, segment, skin, 0, 0, 0, thighWidth, 1, thighWidth)
        put(shorts, segment, kit.shorts, 0, 0, 0, calf, 1, calf)
        put(hem, segment, kit.shirt, 0, 0, 0, calf, 1, calf)
        along(body, knee, ankle, 0.452)
        put(shin, segment, skin, 0, 0, 0, calf, 1, calf)
        put(socks, segment, kit.socks, 0, 0, 0, calf, 1, calf)
        put(piping, segment, kit.trim, 0, 0, 0, calf, 1, calf)
        foot.compose(ankle, limb.boot, scale.setScalar(1)).premultiply(body)
        put(boot, foot, shoes)
        put(sole, foot, '#171c23')
        for (let i = 0; i < 3; i++) {
          const z = i === 0 ? -0.026 : i === 1 ? 0.105 : 0.164
          put(studs, foot, shoes, -0.029, 0, z)
          put(studs, foot, shoes, 0.029, 0, z)
          put(
            lace,
            foot,
            shoes === '#131920' ? '#cdd0d5' : '#23242b',
            0,
            0.016 - i * 0.008,
            0.063 + i * 0.023,
          )
        }
        along(body, shoulder, elbow, 0.31)
        put(deltoid, segment, kit.sleeve ?? kit.shirt, 0, 0, 0, sleeve, 1, sleeve)
        put(cuff, segment, kit.trim, 0, 0, 0, sleeve, 1, sleeve)
        put(bicep, segment, keeper ? kit.shirt : skin, 0, 0, 0, arm, 1, arm)
        along(body, elbow, wrist, 0.262)
        put(forearm, segment, keeper ? kit.shirt : skin, 0, 0, 0, arm, 1, arm)
        if (keeper) put(gloveBand, segment, kit.shorts, 0, 0, 0, arm, 1, arm)
        const handColor = keeper ? '#fffce6' : skin
        const width = keeper ? 1.55 : 1
        put(hand, segment, handColor, 0, 0, 0, width, keeper ? 1.08 : 1, width)
        put(thumb, segment, handColor, 0, 0, 0, width, 1, width)
      }
    },

    end,
    dispose() {
      dispose()
      fabric.dispose()
      faces.dispose()
    },
  }
}
