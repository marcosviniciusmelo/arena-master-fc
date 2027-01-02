import assert from 'node:assert/strict'
import test from 'node:test'
import { PerspectiveCamera, Vector3 } from 'three'
import type { PitchFrame } from '../lib/pitch-motion'
import type { CameraRig } from '../lib/camera3d'
import { createPlayCamera } from '../lib/play-camera'

function frame(x: number, y: number, z = 0, dx = 0, dy = 0): PitchFrame {
  return {
    active: 0,
    source: 0,
    target: 0,
    impact: 0,
    illustration: false,
    ball: { x, y, z },
    event: { team: 'A', player: '1', minute: 1, type: 'pass' },
    actors: [
      {
        id: '1',
        team: 'A',
        slot: 9,
        dir: 1,
        x: Math.min(105, Math.max(0, x + dx)),
        y: Math.min(68, Math.max(0, y + dy)),
        vx: 0,
        vy: 0,
        stride: 0,
        heading: 0,
        turn: 0,
        control: 1,
        kick: 0,
        dive: 0,
      },
    ],
  }
}

const modes = ['tv', 'close'] as const
const sides = [0, 1] as const
const lens = new PerspectiveCamera(35, 1, 0.1, 320)
function project(rig: CameraRig, aspect: number) {
  lens.position.set(...rig.eye)
  lens.lookAt(...rig.aim)
  lens.aspect = aspect
  lens.fov = rig.fov
  lens.updateProjectionMatrix()
  lens.updateMatrixWorld()
  return (x: number, y: number, z: number) => new Vector3(x, z, y).project(lens)
}

test('Em ambas as arquibancadas a equipe controlada avança para a direita', () => {
  for (const side of sides)
    for (const aspect of [0.7, 1.85, 2.2]) {
      const sample = frame(52.5, 34)
      const spans = modes.map((mode) => {
        const rig = createPlayCamera()(sample, side, aspect, mode, 1 / 60)
        const spot = project(rig, aspect)
        const sign = side === 0 ? 1 : -1
        assert.ok((rig.eye[2] - rig.aim[2]) * sign > 0)
        const start = spot(52.5, 34, 0)
        const end = spot(52.5 + sign * 5, 34, 0)
        assert.ok(end.x > start.x)
        assert.ok(spot(52.5, 34 + sign * 5, 0).y < start.y)
        return 10 / (end.x - start.x)
      })
      const [wide, close] = spans
      assert.ok(aspect < 1 ? wide > 19 && wide < 26 : wide > 38 && wide < 50)
      assert.ok(wide / close > 1.38 && wide / close < 1.52)
    }
})

test('Bola e jogador próximos ficam à vista nos cantos, laterais e áreas sem entrar na arquibancada', () => {
  for (const aspect of [0.55, 0.78, 1.33, 1.78, 2.22, 3.2])
    for (const mode of modes)
      for (const side of sides)
        for (const x of [0, 12, 52.5, 93, 105])
          for (const y of [0, 34, 68])
            for (const z of [0, 2.44, 6.2])
              for (const [dx, dy] of [
                [0, 0],
                [6, 6],
                [-6, -6],
                [28, -32],
                [-40, 20],
              ]) {
                const sample = frame(x, y, z, dx, dy)
                const rig = createPlayCamera()(sample, side, aspect, mode, 1 / 60)
                const spot = project(rig, aspect)
                const b = spot(x, y, z + 0.12)
                assert.ok(Math.abs(b.x) < 0.78 && Math.abs(b.y) < 0.8 && Math.abs(b.z) < 1)
                if (Math.hypot(dx, dy) < 10) {
                  const player = sample.actors[0]
                  for (const height of [0, 1.9]) {
                    const p = spot(player.x, player.y, height)
                    assert.ok(Math.abs(p.x) < 0.94 && Math.abs(p.y) < 0.94 && Math.abs(p.z) < 1)
                  }
                }
                const [left, up, across] = rig.eye
                const stand = side ? -across : across - 68
                assert.ok(left > 0 && left < 105)
                assert.ok(stand < 20 && up < 28)
                if (stand >= 10) assert.ok(up > 3.5 + (stand - 10) * 0.54)
              }
})

test('A câmera amortece a troca de zoom, acompanha o chute e corta direto para a nova saída', () => {
  const follow = createPlayCamera()
  const start = frame(72, 27)
  const current = follow(start, 0, 2.15, 'tv', 1 / 60)
  const first = follow(start, 0, 2.15, 'close', 1 / 60)
  const end = createPlayCamera()(start, 0, 2.15, 'close', 1 / 60)
  assert.ok(current.eye[1] > first.eye[1] && first.eye[1] > end.eye[1])
  let prev = first
  for (let i = 1; i <= 60; i++) {
    const f = frame(
      72 + i * 0.55,
      27 + (i * 7) / 60,
      2.6 * Math.sin((i * Math.PI) / 60),
      -i * 0.55,
      (-i * 7) / 60,
    )
    const next = follow(f, 0, 2.15, 'close', 1 / 60)
    const p = project(next, 2.15)(f.ball.x, f.ball.y, f.ball.z + 0.12)
    assert.ok(Math.abs(p.x) < 0.65 && Math.abs(p.y) < 0.65)
    assert.ok(Math.abs(next.aim[0] - prev.aim[0]) < 1.6)
    prev = next
  }
  const kickoff = frame(52.5, 34)
  const expected = createPlayCamera()(kickoff, 0, 2.15, 'close', 1 / 60)
  const restored = follow(kickoff, 0, 2.15, 'close', 1 / 60)
  assert.ok(new Vector3(...restored.eye).distanceTo(new Vector3(...expected.eye)) < 1e-6)
})

test('A câmera segue a corrida sem oscilar a cada toque de bola', () => {
  for (const side of sides) {
    const follow = createPlayCamera()
    for (let i = 0; i < 60; i++) {
      const f = frame(44 + (side ? -i : i) * 0.1, 34)
      f.event.type = 'chance'
      f.ball.y += Math.cos(i / 3) * 0.15
      f.ball.z = 0.04 * Math.abs(Math.sin(i / 3))
      const rig = follow(f, side, 1.8, 'tv', 1 / 60)
      assert.equal(rig.aim[2], 34)
      assert.equal(rig.aim[1], 0.73)
    }
  }
})

test('Trocar para um jogador distante reenquadra o campo sem pular no primeiro quadro', () => {
  const follow = createPlayCamera()
  const start = follow(frame(30, 34), 0, 1.8, 'tv', 1 / 60)
  const pass = frame(30, 34, 0, 40, -28)
  const first = follow(pass, 0, 1.8, 'tv', 1 / 60)
  assert.ok(new Vector3(...first.aim).distanceTo(new Vector3(...start.aim)) < 0.35)
  assert.ok(Math.abs(start.fov - first.fov) < 0.6)
  let final = first
  for (let n = 0; n < 30; n++) final = follow(pass, 0, 1.8, 'tv', 1 / 60)
  assert.ok(final.aim[0] > start.aim[0] + 3)
})

test('a câmera acompanha o arco e mantém a disputa à vista antes do cabeceio', () => {
  for (const side of sides)
    for (const aspect of [0.62, 2.17])
      for (const mode of modes) {
        const camera = createPlayCamera()
        const target = { x: side ? 12 : 93, y: side ? 28 : 40 }
        const fromX = side ? 24 : 81
        const fromY = side ? 56 : 12
        const dt = 1 / 60
        camera(frame(fromX, fromY), side, aspect, mode, dt)
        for (let n = 1; n <= 100; n++) {
          const u = n / 100
          const sample = frame(
            fromX + (target.x - fromX) * u,
            fromY + (target.y - fromY) * u,
            1.9 * u + 13.6 * u * (1 - u),
          )
          const rig = camera(sample, side, aspect, mode, dt, target)
          const spot = project(rig, aspect)
          const ball = spot(sample.ball.x, sample.ball.y, sample.ball.z)
          const head = spot(target.x, target.y, 1.94)
          const foot = spot(target.x, target.y, 0)
          assert.ok(Math.max(Math.abs(ball.x), Math.abs(ball.y)) < 0.94)
          if (n >= 55) {
            assert.ok(
              Math.max(Math.abs(head.x), Math.abs(head.y), Math.abs(foot.y)) < 0.79,
              JSON.stringify({ aspect, side, mode, n, head, foot }),
            )
          }
        }
      }
})

test('ao mirar no celular o receptor e a bola ficam no quadro sem arrancar a câmera', () => {
  for (const side of sides)
    for (const aspect of [0.59, 0.7, 0.85]) {
      const follow = createPlayCamera()
      const f = frame(52.5, 34)
      f.event.type = 'chance'
      const dir = side ? -1 : 1
      const runner = { x: 52.5 + dir * 15, y: 34 + dir * 6 }
      const before = follow(f, side, aspect, 'tv', 1 / 60)
      const first = follow(f, side, aspect, 'tv', 1 / 60, undefined, runner)
      assert.ok(Math.abs(before.aim[0] - first.aim[0]) < 0.3)
      assert.ok(Math.abs(before.fov - first.fov) < 0.6)
      let rig = first
      for (let n = 0; n < 28; n++) rig = follow(f, side, aspect, 'tv', 1 / 60, undefined, runner)
      const projectPoint = project(rig, aspect)
      const ball = projectPoint(f.ball.x, f.ball.y, 0.12),
        target = projectPoint(runner.x, runner.y, 0)
      assert.ok(Math.abs(ball.x) < 0.65 && Math.abs(ball.y) < 0.65)
      assert.ok(target.x > 0 && target.x < 0.98 && Math.abs(target.y) < 0.95)
      const opposite = follow(f, side, aspect, 'tv', 1 / 60, undefined, { x: 52.5 - dir * 15, y: 29 })
      assert.ok(Math.abs(opposite.aim[0] - rig.aim[0]) < 0.4)
    }
})
