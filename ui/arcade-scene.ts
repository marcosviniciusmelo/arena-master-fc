import * as T from 'three'
import type { Arcade, Side } from '@/lib/arcade'
import { createArcadeMotion } from '@/lib/arcade-motion'
import { renderBudget, bufferDensity } from '@/lib/render-budget'
import { createPlayCamera } from '@/lib/play-camera'
import { buildStands } from './stands3d'
import { buildTurf } from './turf3d'
import { createAthletes } from './athletes3d'
import { uniforms, type Kit } from './footballer'
import { ballMesh } from './match-view3d'
import { players } from './common'

type Angle = 'tv' | 'close'

// A directional ring sits on the grass, while the screen-space selector stays
// legible at every camera distance. Both use the same server-controlled index.
function indicator(scene: T.Scene) {
  const group = new T.Group()
  const lime = new T.MeshBasicMaterial({
    color: 0xc7ff36,
    transparent: true,
    opacity: 0.99,
    depthWrite: false,
  })
  const border = new T.MeshBasicMaterial({
    color: 0x052519,
    transparent: true,
    opacity: 0.74,
    depthWrite: false,
  })
  const ring = new T.Mesh(new T.RingGeometry(0.63, 0.71, 48).rotateX(-Math.PI / 2), lime)
  const outline = new T.Mesh(new T.RingGeometry(0.595, 0.75, 48).rotateX(-Math.PI / 2), border)
  const tip = new T.Mesh(new T.ConeGeometry(0.22, 0.33, 3).rotateX(Math.PI / 2), lime)
  tip.scale.y = 0.01
  tip.position.z = 0.86
  outline.renderOrder = 2
  ring.renderOrder = tip.renderOrder = 3
  group.add(outline, ring, tip)
  scene.add(group)
  return {
    group,
    dispose() {
      scene.remove(group)
      for (const mesh of [ring, outline, tip]) mesh.geometry.dispose()
      lime.dispose()
      border.dispose()
    },
  }
}

export function createPlayScene(canvas: HTMLCanvasElement, marker: HTMLSpanElement, side: Side) {
  const small = window.matchMedia('(pointer: coarse)').matches && Math.min(innerWidth, innerHeight) <= 680
  const antialias = !small || window.devicePixelRatio < 1.75
  const gl = canvas.getContext('webgl2', {
    antialias,
    alpha: false,
    powerPreference: 'high-performance',
  })
  if (!gl) throw Error('WebGL 2 indisponível')
  const renderer = new T.WebGLRenderer({ canvas, context: gl, antialias, alpha: false })
  renderer.setPixelRatio(1)
  renderer.outputColorSpace = T.SRGBColorSpace
  const scene = new T.Scene()
  scene.background = new T.Color(0x213955)
  scene.fog = new T.FogExp2(0x567890, 0.0046)
  const camera = new T.PerspectiveCamera(35, 1, 0.12, 245)
  const sky = new T.HemisphereLight(0xf2f8ff, 0x84a68b, 1.72)
  const sun = new T.DirectionalLight(0xfff3d9, 2.56)
  sun.position.set(20, 35, -12)
  const rim = new T.DirectionalLight(0xd0e6ff, 1.38)
  rim.position.set(-24, 11, 25)
  scene.add(sky, sun, rim)
  const turf = buildTurf(scene, true, small)
  const stands = buildStands(scene, small)
  const athletes = createAthletes(scene, true)
  const ring = indicator(scene)
  const target = new T.Mesh(
    new T.RingGeometry(1.09, 1.2, 48).rotateX(-Math.PI / 2),
    new T.MeshBasicMaterial({ color: 0xffd662, transparent: true, opacity: 0.92, depthWrite: false }),
  )
  target.renderOrder = 2
  scene.add(target)
  const ball = ballMesh(160)
  const hint = new T.Mesh(
    ball.geometry,
    new T.MeshBasicMaterial({
      color: 0xffffec,
      depthTest: true,
      depthWrite: false,
      depthFunc: T.GreaterDepth,
      transparent: true,
      opacity: 0.52,
    }),
  )
  // A translucent locator behind a player's boot during a close tackle.
  hint.renderOrder = 4
  scene.add(ball, hint)
  const motion = createArcadeMotion()
  const follow = createPlayCamera()
  const frustum = new T.Frustum()
  const projection = new T.Matrix4()
  const point = new T.Vector3()
  let kits: Kit[] | undefined
  let w = 0,
    h = 0
  const budget = renderBudget(window.devicePixelRatio >= 1.75)
  function setBuffer() {
    const density = bufferDensity(w, h, window.devicePixelRatio, budget.scale, 'play')
    const x = Math.max(1, Math.round(w * density))
    const y = Math.max(1, Math.round(h * density))
    if (canvas.width !== x || canvas.height !== y) renderer.setSize(x, y, false)
  }
  let lastX = 0,
    lastZ = 0
  function resize(width: number, height: number) {
    if (!width || !height) return
    w = width
    h = height
    budget.reset()
    setBuffer()
    camera.aspect = w / h
    camera.updateProjectionMatrix()
  }
  // Build the materials and all player attributes during loading. Otherwise a
  // newly visible keeper or kit can force a new shader in the middle of play.
  function prepare(game: Arcade) {
    kits = uniforms(...game.teams)
    const { frame, minute } = motion(game, side, 1)
    athletes.update(frame, minute, kits, players)
    renderer.compile(scene, camera)
  }
  function render(game: Arcade, mode: Angle, dt: number, watch: boolean, recipient = -1) {
    if (!w || !h || gl!.isContextLost()) return
    if (budget.sample(dt)) setBuffer()
    kits ??= uniforms(...game.teams)
    const { frame, minute } = motion(game, side, dt)
    const candidate = watch ? undefined : frame.actors[recipient]
    const rig = follow(frame, side, camera.aspect, mode, dt, game.aerial, candidate)
    if (Math.abs(camera.fov - rig.fov) > 0.012) {
      camera.fov = rig.fov
      camera.updateProjectionMatrix()
    }
    camera.position.set(...rig.eye)
    camera.lookAt(...rig.aim)
    camera.updateMatrixWorld()
    frustum.setFromProjectionMatrix(
      projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
    )
    const a = game.aerial
    target.visible = (!!a || !!candidate) && !watch
    if (a && !watch) {
      target.position.set(a.x, 0.031, a.y)
      target.scale.setScalar(1 + Math.min(1, (a.at - game.tick) / 28) * 0.69)
      target.material.color.setHex(a.bids[side] ? 0xc7ff36 : 0xffd662)
    } else if (candidate && !watch) {
      target.position.set(candidate.x, 0.031, candidate.y)
      target.scale.setScalar(0.85)
      target.material.color.setHex(0x69efff)
    }
    const actor = frame.actors[frame.active]
    ring.group.visible = !watch && !!actor && Math.abs(actor.dive) < 0.3
    if (ring.group.visible) {
      ring.group.position.set(actor.x, 0.035, actor.y)
      ring.group.rotation.y = actor.heading
      // Project the head into the same frame as the pitch. If the selected defender
      // is out of shot, point to them from the nearest visible edge.
      point.set(actor.x, 2.03 + (actor.jump?.height ?? 0), actor.y).project(camera)
      const px = (point.x + 1) * w * 0.5,
        py = (1 - point.y) * h * 0.5 - 12
      const x = Math.max(16, Math.min(w - 16, px)),
        y = Math.max(18, Math.min(h - 26, py))
      const outside = Math.abs(x - px) > 1 || Math.abs(y - py) > 1
      const angle = outside ? Math.atan2(py - y, px - x) - Math.PI / 2 : 0
      marker.style.transform =
        'translate3d(' +
        x.toFixed(1) +
        'px,' +
        y.toFixed(1) +
        'px,0) translate(-50%,-50%) rotate(' +
        angle +
        'rad)'
    }
    if (marker.hidden === ring.group.visible) marker.hidden = !ring.group.visible
    const b = frame.ball
    const k = mode === 'close' ? 1.21 : 1.52
    ball.scale.setScalar(k)
    ball.position.set(b.x, b.z + 0.12 * k, b.y)
    if (dt < 0.3) {
      ball.rotation.x += (b.y - lastZ) * 6.2
      ball.rotation.z -= (b.x - lastX) * 6.2
    }
    lastX = b.x
    lastZ = b.y
    hint.position.copy(ball.position)
    hint.scale.setScalar(k * 1.02)
    turf.update(frame, minute)
    stands.update(minute)
    athletes.update(frame, minute, kits, players, frustum)
    renderer.render(scene, camera)
  }
  function dispose() {
    ring.dispose()
    target.geometry.dispose()
    target.material.dispose()
    athletes.dispose()
    turf.dispose()
    stands.dispose()
    hint.material.dispose()
    ball.material.map?.dispose()
    ball.material.dispose()
    ball.geometry.dispose()
    renderer.dispose()
    if (!gl!.isContextLost()) renderer.forceContextLoss()
  }
  return { prepare, render, resize, dispose }
}
