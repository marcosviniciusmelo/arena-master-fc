import assert from 'node:assert/strict'
import test from 'node:test'
import { PerspectiveCamera, Vector3 } from 'three'
import { angles, initialOrbit, matchRig } from '../lib/camera3d'

test('a bola fica no campo de visão das câmeras 3D inclusive no alto e atrás da linha', () => {
  const camera = new PerspectiveCamera(34, 700 / 384, 0.1, 320)
  for (const mode of angles) {
    for (const x of [-2, 0, 28, 52.5, 75, 105, 107])
      for (const y of [0, 23, 34, 52, 68])
        for (const z of [0, 1, 5.6]) {
          const ball = { x, y, z }
          const at = matchRig(mode, { x: x + 6, y: y - 4 }, ball, {
            ...initialOrbit(),
            goal: x < 52.5 ? -1 : 1,
          })
          camera.position.set(...at.eye)
          camera.lookAt(...at.aim)
          camera.fov = at.fov
          camera.updateProjectionMatrix()
          camera.updateMatrixWorld()
          const p = new Vector3(x, z + 0.2, y).project(camera)
          assert.ok(
            Math.abs(p.x) < 1 && Math.abs(p.y) < 1 && Math.abs(p.z) < 1,
            JSON.stringify({ mode, x, y, z, p }),
          )
        }
  }
})

test('a rotação manual descreve uma órbita em volta da bola e não avança o lance', () => {
  const ball = { x: 59, y: 34, z: 0 }
  const pose = (yaw: number) => matchRig('TV 3D', ball, ball, { ...initialOrbit(), yaw })
  const a = pose(0),
    b = pose(Math.PI),
    c = pose(2 * Math.PI)
  assert.deepEqual(a.aim, b.aim)
  assert.ok(new Vector3(...a.eye).distanceTo(new Vector3(...b.eye)) > 35)
  assert.ok(new Vector3(...a.eye).distanceTo(new Vector3(...c.eye)) < 1e-8)
  assert.equal(ball.x, 59)
})
