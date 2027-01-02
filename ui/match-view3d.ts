import * as T from 'three'
import type { Player } from '@/lib/types'
import { bufferDensity, renderBudget } from '@/lib/render-budget'
import { matchRig, type Angle, type Orbit } from '@/lib/camera3d'
import type { PitchFrame } from '@/lib/pitch-motion'
import type { Kit } from './footballer'
import { buildStands } from './stands3d'
import { buildTurf } from './turf3d'
import { createAthletes } from './athletes3d'

function paint(size: number, art: (ctx: CanvasRenderingContext2D) => void) {
  const c = document.createElement('canvas')
  c.width = c.height = size
  art(c.getContext('2d')!)
  const tx = new T.CanvasTexture(c)
  tx.colorSpace = T.SRGBColorSpace
  return tx
}

export function ballMesh(resolution = 512) {
  // Twelve pentagonal panels on the vertices of an icosahedron.
  const map = paint(resolution, (g) => {
    const panels = new T.IcosahedronGeometry(1, 0)
    const v = panels.getAttribute('position')
    const points: T.Vector3[] = []
    for (let i = 0; i < v.count; i++) {
      const point = new T.Vector3().fromBufferAttribute(v, i)
      if (!points.some((p) => p.distanceTo(point) < 0.0001)) points.push(point)
    }
    const image = g.createImageData(resolution, resolution)
    const pixels = image.data
    const sin = new Float32Array(resolution),
      cos = new Float32Array(resolution)
    for (let i = 0; i < resolution; i++) {
      const a = ((2 * i) / resolution) * Math.PI
      sin[i] = Math.sin(a)
      cos[i] = Math.cos(a)
    }
    const v3 = new T.Vector3()
    for (let j = 0; j < resolution; j++) {
      const polar = ((j + 0.5) / resolution) * Math.PI
      const radial = Math.sin(polar),
        vertical = Math.cos(polar)
      for (let i = 0; i < resolution; i++) {
        v3.set(-cos[i] * radial, vertical, sin[i] * radial)
        let best = -2,
          second = -2
        for (const p of points) {
          const d = v3.dot(p)
          if (d > best) {
            second = best
            best = d
          } else if (d > second) second = d
        }
        const dark = best - second > 0.291 || best - second < 0.012
        const index = (j * resolution + i) * 4
        pixels[index] = dark ? 11 : 249
        pixels[index + 1] = dark ? 26 : 252
        pixels[index + 2] = dark ? 52 : 255
        pixels[index + 3] = 255
      }
    }
    g.putImageData(image, 0, 0)
    panels.dispose()
  })
  map.anisotropy = 4
  const mesh = new T.Mesh(
    new T.SphereGeometry(0.12, 22, 14),
    new T.MeshPhongMaterial({ map, emissive: 0x292b30, shininess: 22 }),
  )
  return mesh
}

export function createMatchScene(canvas: HTMLCanvasElement, tag: HTMLSpanElement) {
  const small = window.matchMedia('(pointer: coarse)').matches && Math.min(innerWidth, innerHeight) <= 680
  const antialias = !small || window.devicePixelRatio < 1.75
  const gl = canvas.getContext('webgl2', {
    alpha: false,
    antialias,
    powerPreference: 'high-performance',
  })
  if (!gl) throw Error('WebGL 2 indisponível')
  const renderer = new T.WebGLRenderer({ canvas, context: gl, antialias, alpha: false })
  renderer.setPixelRatio(1)
  renderer.outputColorSpace = T.SRGBColorSpace
  const scene = new T.Scene()
  scene.background = new T.Color(0x0a162f)
  scene.fog = new T.FogExp2(0x243963, 0.0047)
  const camera = new T.PerspectiveCamera(36, 700 / 384, 0.1, 320)
  const sky = new T.HemisphereLight(0xf0f7ff, 0x99a9a3, 1.73)
  const key = new T.DirectionalLight(0xfff1d8, 2.47)
  key.position.set(20.3, 35, -11.9)
  const rim = new T.DirectionalLight(0xc1dfff, 1.68)
  rim.position.set(-20, 10, 28)
  scene.add(sky, key, rim)
  const turf = buildTurf(scene, false, small)
  const stands = buildStands(scene, small)
  const athletes = createAthletes(scene, false, small)
  const ball = ballMesh(small ? 160 : 320)
  scene.add(ball)

  const point = new T.Vector3()
  const clip = small ? new T.Frustum() : undefined
  const projection = new T.Matrix4()
  const budget = renderBudget(window.devicePixelRatio >= 1.75)
  let previous = 0
  let w = 0,
    h = 0
  const size = () => {
    const width = canvas.clientWidth,
      height = canvas.clientHeight
    if (!width || !height) return
    const density = bufferDensity(width, height, window.devicePixelRatio, budget.scale, 'replay')
    const nextW = Math.round(width * density),
      nextH = Math.round(height * density)
    if (nextW === w && nextH === h) return
    w = nextW
    h = nextH
    renderer.setSize(w, h, false)
    camera.aspect = width / height
    camera.updateProjectionMatrix()
  }
  size()
  const render = (
    frame: PitchFrame,
    minute: number,
    focus: { x: number; y: number },
    mode: Angle,
    orbit: Orbit,
    kits: Kit[],
    players: Record<string, Player>,
  ) => {
    const now = performance.now()
    if (!w || budget.sample((now - previous) / 1000)) size()
    previous = now
    const rig = matchRig(mode, focus, frame.ball, orbit)
    // Leave room for a pass on a tall phone without stretching the pitch.
    const fov = camera.aspect < 1 ? Math.min(72, rig.fov / Math.sqrt(camera.aspect)) : rig.fov
    if (camera.fov !== fov) {
      camera.fov = fov
      camera.updateProjectionMatrix()
    }
    camera.position.set(...rig.eye)
    camera.lookAt(...rig.aim)
    const b = frame.ball
    const k = mode === 'Tática' ? 3.4 : mode === 'Perto' ? 1.04 : 1.33
    ball.scale.setScalar(k)
    ball.position.set(b.x, b.z + 0.12 * k, b.y)
    ball.rotation.set(b.y * 8, b.z * 2.2, -b.x * 8)
    stands.update(minute)
    turf.update(frame, minute)
    if (clip) {
      camera.updateMatrixWorld()
      clip.setFromProjectionMatrix(
        projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
      )
    }
    athletes.update(frame, minute, kits, players, clip)

    renderer.render(scene, camera)
    const a = frame.actors[frame.active]
    if (a) {
      point.set(a.x, (a.physique?.height ?? 182) / 100 + 0.48 - Math.abs(a.dive) * 1.05, a.y).project(camera)
      const px = (point.x + 1) * 50,
        py = (1 - point.y) * 50
      const visible =
        point.z > 0 &&
        point.z < 1 &&
        px > 4 &&
        px < 96 &&
        py > 12 &&
        py < 104 &&
        (py > 35 || (px > 34 && px < 66))
      tag.hidden = !visible
      if (visible) {
        const label = players[a.id]?.shortName ?? '#' + (a.slot + 1)
        if (tag.textContent !== label) tag.textContent = label
        tag.style.left = Math.min(88, Math.max(12, px)) + '%'
        tag.style.top = py + '%'
      }
    } else tag.hidden = true
  }
  const dispose = () => {
    turf.dispose()
    stands.dispose()
    athletes.dispose()

    ball.geometry.dispose()
    ball.material.map?.dispose()
    ball.material.dispose()
    renderer.dispose()
    if (!gl.isContextLost()) renderer.forceContextLoss()
  }
  return { size, render, dispose }
}
