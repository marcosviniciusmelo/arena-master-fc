import assert from 'node:assert/strict'
import test from 'node:test'
import { athleteProfile } from '../lib/athlete-profile'
import type { Player } from '../lib/types'
import { Vector3 } from 'three'
import { buildSeed, createPoseSolver, newPose } from '../ui/athlete-pose'
import type { PitchActor, PitchFrame } from '../lib/pitch-motion'

function action(seed: number): PitchFrame {
  const actor: PitchActor = {
    id: 'x' + seed,
    team: 'away',
    dir: -1,
    slot: 8,
    heading: -0.62,
    turn: 0,
    x: 13,
    y: 34,
    vx: -6,
    vy: 8,
    stride: 1.25,
    dive: 0,
    control: 0,
    kick: 0,
  }
  return {
    actors: [actor],
    active: 0,
    ball: { x: 12, y: 36, z: 0 },
    event: { type: 'shot', team: 'away', player: actor.id, minute: 2 },
    illustration: false,
    source: 0,
    target: -1,
    impact: 0.86,
  }
}
const solve = createPoseSolver()
const pose = newPose()
test('a perna de apoio fica no chão e a ponta da chuteira chega à bola nos dois lados', () => {
  for (const foot of [-1, 1])
    for (const yaw of [-2.7, -0.72, 0, 1.57, 3.14159])
      for (const seed of [0, 144, 351, 58951]) {
        const f = action(seed),
          a = f.actors[0]
        a.physique = athleteProfile(
          a.id,
          { heightCm: [166, 179, 194, 202][[0, 144, 351, 58951].indexOf(seed)] } as Player,
          false,
        )
        a.strike = {
          time: 0,
          yaw,
          foot,
          power: 1,
          plant: { x: a.x - Math.cos(yaw) * 0.18 * foot, y: a.y + Math.sin(yaw) * 0.18 * foot },
        }
        a.kick = 1
        const centre = new Vector3(
          a.x + Math.sin(yaw) * 0.62 + Math.cos(yaw) * 0.15 * foot,
          0.124,
          a.y + Math.cos(yaw) * 0.62 - Math.sin(yaw) * 0.15 * foot,
        )
        solve(pose, f, 0, 2.66, seed)
        for (const l of pose.limbs) {
          const p = new Vector3(0, l.side === foot ? -0.024 : -0.086, l.side === foot ? 0.218 : 0.035)
            .applyQuaternion(l.boot)
            .add(l.ankle)
            .applyMatrix4(pose.body)
          if (l.side === foot)
            assert.ok(
              p.distanceTo(centre) < 0.154 && p.distanceTo(centre) > 0.064,
              String(p.distanceTo(centre)),
            )
          else assert.ok(Math.abs(p.y) < 0.006, String(p.y))
        }
      }
})
test('o esqueleto conserva o comprimento dos ossos na corrida, no chute e na defesa', () => {
  for (let i = 0; i <= 120; i++) {
    const f = action(230),
      a = f.actors[0]
    a.stride = (i * Math.PI) / 20
    a.turn = Math.sin(i * 0.12)
    if (i >= 40 && i < 80)
      a.strike = { yaw: -2, foot: 1, power: 1, plant: { x: a.x, y: a.y + 0.18 }, time: (i - 60) / 106 }
    else if (i >= 80) {
      a.slot = 0
      a.dive = Math.sin((i - 80) * 0.156)
    }
    solve(pose, f, 0, 2 + i / 121, buildSeed(a.id))
    for (const l of pose.limbs) {
      for (const [d, expected] of [
        [l.hip.distanceTo(l.knee), 0.456],
        [l.knee.distanceTo(l.ankle), 0.452],
        [l.shoulder.distanceTo(l.elbow), 0.31],
        [l.elbow.distanceTo(l.wrist), 0.262],
      ]) {
        assert.ok(Math.abs(d - expected) < 0.00001, String(d))
      }
    }
  }
})
test('voltar ao mesmo instante reproduz a pose sem depender da ordem dos quadros', () => {
  const f = action(123)
  const seed = buildSeed(f.actors[0].id)
  const start = solve(newPose(), f, 0, 2.3, seed)
  f.actors[0].stride += 5
  solve(pose, f, 0, 2.6, seed)
  assert.notDeepEqual(pose.limbs, start.limbs)
  f.actors[0].stride -= 5
  assert.deepEqual(solve(pose, f, 0, 2.3, seed), start)
})

test('durante o apoio o quadril avança sem arrastar a sola pelo gramado', () => {
  const f = action(91),
    a = f.actors[0]
  const plant = { x: 13.18, y: 34 }
  for (let tick = -6; tick <= 6; tick++) {
    const dt = tick * 0.01
    a.y = 34 + 3.1 * dt
    a.strike = { time: dt, foot: -1, yaw: 0, power: 1, plant }
    solve(pose, f, 0, 2.66 + dt, 213)
    const sole = new Vector3(0, -0.086, 0)
      .applyQuaternion(pose.limbs[1].boot)
      .add(pose.limbs[1].ankle)
      .applyMatrix4(pose.body)
    assert.ok(sole.distanceTo(new Vector3(plant.x, 0, plant.y)) < 0.005, String(sole.toArray()))
  }
})

test('altura altera o alcance e o peso ajusta o porte sem mudar a estatura', () => {
  const short = athleteProfile('short', { heightCm: 166, weightKg: 57 } as Player, false)
  const tall = athleteProfile('tall', { heightCm: 202, weightKg: 96 } as Player, false)
  const heavier = athleteProfile('tall', { heightCm: 202, weightKg: 105 } as Player, false)
  const height = (profile: ReturnType<typeof athleteProfile>) => {
    const f = action(0)
    Object.assign(f.actors[0], { physique: profile, vx: 0, vy: 0 })
    solve(pose, f, 0, 2, profile.seed)
    return new Vector3(0, 0.124, 0).applyMatrix4(pose.head).y
  }
  assert.ok(height(tall) > height(short) + 0.3)
  assert.ok(heavier.width > tall.width)
  assert.equal(tall.scale, heavier.scale)
  assert.equal(athleteProfile('legacy', undefined, false).build, 1)
  assert.equal(athleteProfile('legacy', undefined, false).side, 0)
})
