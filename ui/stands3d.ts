import * as THREE from 'three'

type P = [number, number, number]
type Draw = CanvasRenderingContext2D
const navy = '#11233e'
const lime = '#bbfb45'
const white = '#f0f8ff'

// One indexed buffer per material, including the steps, signs and roof structure.
class Batch {
  positions: number[] = []
  colors: number[] = []
  uvs: number[] = []
  indices: number[] = []
  private tint = new THREE.Color()

  face(a: P, b: P, c: P, d: P, ink: string, u = 0, v = 0, right = 1, top = 1) {
    const offset = this.positions.length / 3
    this.positions.push(...a, ...b, ...c, ...d)
    const { r, g, b: blue } = this.tint.set(ink)
    for (let i = 0; i < 4; i++) this.colors.push(r, g, blue)
    this.uvs.push(u, v, right, v, right, top, u, top)
    this.indices.push(offset, offset + 1, offset + 2, offset, offset + 2, offset + 3)
  }

  bake(map?: THREE.Texture, flare = false) {
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3))
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(this.colors, 3))
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(this.uvs, 2))
    geometry.setIndex(this.indices)
    const material = new THREE.MeshBasicMaterial({
      vertexColors: true,
      map: map ?? null,
      toneMapped: false,
      transparent: flare,
      alphaTest: flare || !map ? 0 : 0.32,
      blending: flare ? THREE.AdditiveBlending : THREE.NormalBlending,
      depthWrite: !flare,
      fog: !flare,
    })
    return new THREE.Mesh(geometry, material)
  }
}

function texture(w: number, h: number, draw: (g: Draw) => void) {
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  draw(canvas.getContext('2d')!)
  const map = new THREE.CanvasTexture(canvas)
  map.colorSpace = THREE.SRGBColorSpace
  map.wrapS = THREE.RepeatWrapping
  map.anisotropy = 2
  return map
}

// Tangents run from left to right as seen from the pitch. All terrace faces
// are one-sided, so the orbit camera can see back into play from behind them.
function outline() {
  const rim: Array<(radius: number, y: number) => P> = []
  const corners = [
    [101, 4],
    [101, 64],
    [4, 64],
    [4, 4],
  ]
  for (let i = 0; i < 4; i++) {
    const [x, z] = corners[i]
    for (let j = 0; j <= 8; j++) {
      const theta = ((i - 1 + j / 8) * Math.PI) / 2
      const nx = Math.cos(theta),
        nz = Math.sin(theta)
      rim.push((distance, y) => [x + (distance + 4) * nx, y, z + (distance + 4) * nz])
    }
  }
  rim.push(rim[0])
  return rim
}

// A small atlas of shaded cutouts. A strip maps to each step of the stand.
// Distant rows share mip levels, but neighboring seats have distinct poses.
function crowdSheet(g: Draw, random: () => number) {
  const jerseys = [
    '#576b88',
    '#a39985',
    '#88334a',
    '#345a80',
    '#eef3fc',
    '#557db1',
    '#73869c',
    '#354159',
    '#1a2f54',
  ]
  const skin = ['#a67561', '#c29273', '#cc9a84', '#986248', '#684539']
  const pick = (a: string[]) => a[Math.floor(random() * a.length)]
  function oval(x: number, y: number, w: number, h: number, fill: string) {
    g.fillStyle = fill
    g.beginPath()
    g.ellipse(x, y, w, h, 0, 0, 2 * Math.PI)
    g.fill()
  }
  function stroke(x: number, y: number, b: number, c: number, w: number, col: string) {
    g.lineWidth = w
    g.strokeStyle = col
    g.beginPath()
    g.moveTo(x, y)
    g.lineTo(b, c)
    g.stroke()
  }
  g.lineCap = 'round'
  g.scale(2, 2)
  for (let row = 0; row < 8; row++) {
    const base = row * 64 + 62
    g.save()
    g.beginPath()
    g.rect(0, base - 61, 1024, 61)
    g.clip()
    for (let i = 0; i < 50; i++) {
      const x = 12 + 20 * i + (i >= 25 ? 20 : 0) + (random() - 0.5) * 3
      const y = base - 29 - 10 * random()
      const club = i < 25 ? '#406699' : '#743449'
      const kit = random() < 0.3 ? club : pick(jerseys)
      const face = pick(skin)
      const dark = '#11182b'
      const raised = random() < 0.2
      const scarf = raised && random() < 0.23
      const lean = (random() - 0.5) * 7
      g.save()
      g.translate(x, y)
      // Seats peek through gaps between the fans.
      oval(0, 23, 8, 10, '#243551')
      if (random() < 0.035) {
        g.restore()
        continue
      }
      for (const sign of [-1, 1]) {
        stroke(4 * sign, 24, 5 * sign, 40, 6, dark)
        stroke(3 * sign, 28, 6 * sign, 27, 3, '#303649')
      }
      oval(0, 23, 8, 5, '#18203a')
      const shade = g.createLinearGradient(-8, 2, 6, 24)
      shade.addColorStop(0, '#b3cde2')
      shade.addColorStop(0.18, kit)
      shade.addColorStop(0.62, kit)
      shade.addColorStop(1, '#111e36')
      g.fillStyle = shade
      g.beginPath()
      g.moveTo(lean - 2, 4)
      g.quadraticCurveTo(lean - 9, 5, lean - 8, 10)
      g.lineTo(-7, 24)
      g.lineTo(7, 24)
      g.quadraticCurveTo(lean + 10, 4, lean + 2, 4)
      g.closePath()
      g.fill()
      const altitude = -9 - random() * 6
      for (const sign of [-1, 1]) {
        const elbow = lean + sign * (7 + random() * 3)
        const ey = raised ? 1 : 13 + random() * 4
        const hx = raised ? lean + sign * (8 + random() * 4) : lean + sign * 5
        const hy = raised ? altitude : random() * 12 + 8
        stroke(lean + sign * 6, 8, elbow, ey, 4.6, kit)
        stroke(elbow, ey, hx, hy, 2.8, random() < 0.7 ? kit : face)
        oval(hx, hy, 1.65, 2.35, face)
      }
      if (scarf) {
        stroke(lean - 10, altitude, lean + 10, altitude, 4, kit)
        stroke(lean - 10, altitude, lean + 10, altitude, 1.2, '#dbe2ed')
      }
      oval(lean, 5, 2.1, 2.6, '#654236')
      oval(lean, 0, 3.45, 4.25, face)
      oval(lean + 1, 0, 2.65, 4.2, '#080f2280')
      oval(lean, -2.6, 3.48, 2.6, random() < 0.82 ? dark : '#907360')
      stroke(lean - 1.5, -4.25, lean + 0.5, -4.8, 1.4, '#d6e8ff51')
      if (random() < 0.16) stroke(lean - 3, 5, lean + 3, 5.4, 2, '#dce3ff')
      stroke(lean - 5, 13, lean + 1, 16, 1.4, '#0a182e51')
      if (random() < 0.04) oval(lean + 4, 10, 1, 1.5, '#d9ecff')
      const falloff = g.createLinearGradient(0, -5, 0, 26)
      falloff.addColorStop(0, '#15234200')
      falloff.addColorStop(1, '#070f20b0')
      g.fillStyle = falloff
      g.globalCompositeOperation = 'source-atop'
      g.fillRect(-10, -5, 20, 39)
      g.restore()
    }
    g.restore()
  }
}

function ribbon(g: Draw) {
  g.fillStyle = '#09234a'
  g.fillRect(0, 0, 2048, 128)
  const light = g.createLinearGradient(0, 0, 2048, 0)
  for (const [i, color] of ['#0c2354', '#244f8f', '#0f305d', '#0d1d3f', '#0c2354'].entries())
    light.addColorStop(i / 4, color)
  g.fillStyle = light
  g.fillRect(0, 0, 2048, 128)
  for (const offset of [0, 1024]) {
    g.save()
    g.translate(offset, 0)
    g.transform(1, 0, -0.24, 1, 16, 0)
    g.fillStyle = lime
    for (let k = 0; k < 3; k++) g.fillRect(39 + k * 22, 35 - k * 5, 14, 56 + k * 5)
    g.font = '900 76px Arial, sans-serif'
    g.fillStyle = white
    g.fillText('ARENA', 127, 91)
    g.font = '400 74px Arial, sans-serif'
    g.fillStyle = '#b8deec'
    g.fillText('MASTER FC', 422, 91)
    g.restore()
  }
  g.fillStyle = '#345485'
  g.fillRect(0, 0, 2048, 3)
  g.fillStyle = '#03081539'
  for (let j = 3; j < 128; j += 5) g.fillRect(0, j, 2048, 1)
}

// Photographers in the technical zone, below the front tier.
function pressArea(g: Draw) {
  g.lineCap = 'round'
  function segment(x: number, y: number, b: number, c: number, d: number, col: string) {
    g.strokeStyle = col
    g.lineWidth = d
    g.beginPath()
    g.moveTo(x, y)
    g.lineTo(b, c)
    g.stroke()
  }
  segment(44, 155, 38, 256, 23, '#12192b')
  segment(74, 151, 81, 255, 21, '#151c2f')
  segment(62, 87, 61, 155, 55, '#202939')
  segment(62, 89, 61, 132, 46, '#b07336')
  segment(64, 35, 63, 48, 33, '#a97c60')
  segment(61, 25, 68, 23, 33, '#111727')
  segment(38, 115, 19, 80, 17, '#1c273c')
  segment(19, 80, 33, 51, 16, '#262e40')
  segment(88, 114, 104, 81, 15, '#1c273c')
  segment(104, 81, 83, 52, 17, '#242d40')
  segment(42, 50, 77, 50, 34, '#141b2a')
  segment(62, 50, 55, 58, 29, '#dae3e6')
  segment(55, 58, 55, 58.5, 24, '#22242a')
  segment(54, 57, 54, 58, 17, '#0a1325')
  segment(50, 55, 52, 53, 4, '#93b3d4')
}

export function buildStands(scene: THREE.Scene, compact = false) {
  const group = new THREE.Group()
  group.name = 'ARENA • estádio'
  let state = 76001
  const random = () => (state = (Math.imul(1664525, state) + 1013904223) >>> 0) / 4294967296
  const structure = new Batch(),
    fans = new Batch(),
    ads = new Batch(),
    lamps = new Batch()
  const press = new Batch()
  const lights = [new Batch(), new Batch(), new Batch()]
  const rim = outline()
  function band(
    b: Batch,
    r: number,
    y: number,
    R: number,
    Y: number,
    ink: string,
    length = 0,
    phase = 0,
    v = 0,
    top = 1,
  ) {
    const points = rim.map((p) => p(r, y))
    let arc = 0
    const dist = points.map((p, i) => {
      if (i > 0) arc += Math.hypot(p[0] - points[i - 1][0], p[2] - points[i - 1][2])
      return arc
    })
    const scale = length ? Math.round(arc / length) / arc : 0
    for (let i = 0; i < rim.length - 1; i++) {
      b.face(
        points[i],
        points[i + 1],
        rim[i + 1](R, Y),
        rim[i](R, Y),
        ink,
        phase + dist[i] * scale,
        v,
        phase + dist[i + 1] * scale,
        top,
      )
    }
  }

  band(structure, 3.78, -0.025, 11, -0.025, '#253a52')
  for (const distance of [5.1, 7.92, 8.2])
    band(structure, distance, -0.012, distance + 0.07, -0.012, '#697c90')
  band(structure, 4.46, -0.05, 4.46, 1.18, '#041324')
  band(ads, 4.44, 0.05, 4.44, 1.11, white, 24)
  band(structure, 4.46, 1.18, 4.78, 1.04, '#415367')
  band(structure, 10.2, -0.07, 10.2, 1.72, navy)
  band(structure, 10.12, 1.34, 10.12, 1.42, '#8fa4bd')
  band(structure, 10.06, 1.72, 10.06, 1.8, '#e5f5ff')
  band(structure, 10.06, 1.98, 10.06, 2.032, '#869eb1')
  band(structure, 10.06, 2.18, 10.06, 2.21, '#d1dfe9')

  // Each row is a 3D step. The upper part of the cut-out audience overlaps
  // the next row, giving genuine parallax at touchline camera height.
  for (const [r, y, count, rise] of [
    [10.25, 1.68, 15, 0.42],
    [22, 10.4, 14, 0.52],
    [33, 20.4, 13, 0.58],
  ]) {
    for (let i = 0; i < count; i++) {
      const d = r + i * 0.78,
        h = y + i * rise
      const row = Math.floor(random() * 8)
      band(structure, d, h, d + 0.8, h + rise, '#0c1729')
      band(
        fans,
        d,
        h,
        d + 0.04,
        h + 1.7,
        i >= count - 3 ? '#788caa' : i % 3 === 0 ? '#a9bbd5' : '#c7d7e7',
        24,
        (i % 2) * 0.012 + r * 0.064,
        row / 8,
        (row + 1) / 8,
      )
    }
    const back = r + count * 0.78,
      high = y + count * rise
    band(structure, back, high - 0.03, back, high + 2.5, '#122948')
    band(structure, back - 0.22, high + 0.8, back - 0.22, high + 0.96, '#d4e3f7')
    band(ads, back - 0.23, high + 1.02, back - 0.23, high + 2.16, '#c0daf6', 31, 0.5)
    band(structure, back - 0.07, high + 2.24, back - 0.07, high + 2.32, '#6d9bf6')
  }

  // Inner roof lip, rafters and a continuous line of floodlights.
  band(structure, 43, 28, 43, 34.2, navy)
  band(structure, 44.5, 34, 12, 29.8, '#14253d')
  band(structure, 12, 28.93, 12, 30.2, '#25436c')
  band(structure, 11.97, 29.99, 11.97, 30.17, '#58a7f8')
  band(structure, 11.97, 28.94, 11.97, 29.07, white)
  for (const d of [16, 24, 32, 40]) {
    band(structure, d, 29 + (d - 12) * 0.13, d, 29.86 + (d - 12) * 0.13, '#31517e')
  }

  // Local coordinates for fixtures on each side, looking out from the grass.
  for (let side = 0; side < 4; side++) {
    const length = side % 2 ? 68 : 105
    function p(u: number, y: number, distance: number): P {
      if (side === 0) return [u, y, -distance]
      if (side === 1) return [105 + distance, y, u]
      if (side === 2) return [105 - u, y, 68 + distance]
      return [-distance, y, 68 - u]
    }
    function panel(b: Batch, u: number, y: number, distance: number, w: number, h: number, ink: string) {
      b.face(
        p(u - w / 2, y, distance),
        p(u + w / 2, y, distance),
        p(u + w / 2, y + h, distance),
        p(u - w / 2, y + h, distance),
        ink,
      )
    }
    for (let u = 3; u < length; u += 6) {
      panel(structure, u, 28.3, 11.78, 5.7, 1.36, '#162642')
      for (let i = 0; i < 8; i++) {
        panel(structure, u - 2.32 + i * 0.66, 28.52, 11.71, 0.52, 0.82, white)
      }
      panel(lamps, u, 20.9, 11.55, 16, 16.4, '#ceeaff')
      structure.face(
        p(u - 0.25, 29.06, 12),
        p(u + 0.25, 29.06, 12),
        p(u + 0.25, 33.32, 44),
        p(u - 0.25, 33.32, 44),
        '#304767',
      )
      panel(structure, u, 27, 42.3, 0.62, 7, '#3b5c80')
      panel(structure, u, 8.02, 21.88, 5.62, 0.58, '#30618f')
      for (let i = 0; i < 5; i++)
        panel(structure, u - 2.28 + i * 1.13, 8.12, 21.86, 0.98, 0.4, random() < 0.48 ? '#86aac6' : '#253d58')
      if (u % 24 === 3) {
        panel(structure, u, 1.69, 10.08, 3, 2.09, '#091627')
        panel(structure, u, 3.72, 10.07, 3.22, 0.1, '#62788f')
        for (let j = 0; j < 7; j++)
          panel(structure, u, 1.74 + j * 0.14, 10.07, 2.7 - j * 0.1, 0.048, '#405375')
        for (const k of [-1, 1]) panel(structure, u + 1.46 * k, 1.69, 10.065, 0.09, 2.01, '#364663')
        panel(structure, u, 3.4, 10.06, 0.41, 0.19, '#4dd5aa')
      }
    }
    for (let i = 0; i < 40; i++) {
      const row = Math.floor(random() * 14),
        tier = i % 2
      panel(
        lights[i % 3],
        5 + random() * (length - 10),
        (tier ? 10.85 : 2.16) + row * (tier ? 0.52 : 0.42),
        (tier ? 21.36 : 9.66) + row * 0.78,
        1.04,
        1.04,
        white,
      )
    }
    // Crews behind the advertising hoardings. Small white telephoto lenses.
    for (let u = 7; u < length - 3; u += 4.6 + random() * 4) {
      if (side % 2 && Math.abs(u - 34) < 6) continue
      const d = 5.81 + random() * 0.97
      panel(press, u, 0.01, d, 1.01, 2.02, random() < 0.54 ? '#9bacbb' : '#afc7e1')
    }
    for (let u = 1; u < length; u += 1.8) panel(structure, u, 1.52, 10.04, 0.038, 0.69, '#6d819a')
  }

  const photographers = texture(128, 256, pressArea)
  const crowd = texture(compact ? 1024 : 2048, compact ? 512 : 1024, (g) => {
    if (compact) g.scale(0.5, 0.5)
    crowdSheet(g, random)
  })
  const led = texture(2048, 128, ribbon)
  const glow = texture(128, 128, (g) => {
    const halo = g.createRadialGradient(64, 64, 0, 64, 64, 64)
    halo.addColorStop(0, '#ffffffdd')
    halo.addColorStop(0.15, '#d7edff5e')
    halo.addColorStop(0.43, '#719aff22')
    halo.addColorStop(1, '#4477ff00')
    g.fillStyle = halo
    g.fillRect(0, 0, 128, 128)
  })
  const flashes = lights.map((b) => b.bake(glow, true))
  const objects = [
    structure.bake(),
    fans.bake(crowd),
    press.bake(photographers),
    ads.bake(led),
    lamps.bake(glow, true),
    ...flashes,
  ]
  group.add(...objects)
  scene.add(group)
  const update = (minute: number) => {
    flashes.forEach((mesh, i) => {
      const pulse = Math.max(0, Math.cos(minute * (8 + i * 0.94) + i * 4.2))
      mesh.material.opacity = 0.31 * pulse ** 14
      mesh.visible = mesh.material.opacity > 0.03
    })
  }
  update(0)
  return {
    update,
    dispose() {
      scene.remove(group)
      for (const object of objects) {
        object.geometry.dispose()
        object.material.dispose()
      }
      for (const map of [crowd, photographers, led, glow]) map.dispose()
    },
  }
}
