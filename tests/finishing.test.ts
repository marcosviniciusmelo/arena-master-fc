import assert from 'node:assert/strict'
import { test } from 'node:test'
import { HALF_TICKS, startArcade, stepArcade, type Pad, type Side } from '../lib/arcade'
import type { MatchSide } from '../lib/types'

const team = (id: string): MatchSide => ({
  lineup: Array.from({ length: 11 }, (_, i) => id + i),
  formation: '4-3-3',
  style: 'balanced',
})
const match = { home: 'A', away: 'B', homeXI: team('A'), awayXI: team('B') }
const idle: Pad = { x: 0, y: 0, sprint: false }
function space(side: Side) {
  const g = startArcade(match, new Map(), 47, side ? HALF_TICKS : 0)
  for (const [i, p] of g.players.entries()) {
    if (i === g.owner) continue
    p.x = p.side ? 98 : 5
    p.y = 4 + (i % 11) * 6
  }
  return g
}

test('um toque curto privilegia o apoio a quatro metros na direção indicada', () => {
  const g = space(0)
  const p = g.players[g.owner]
  Object.assign(g.players[8], { x: p.x + 4, y: p.y })
  Object.assign(g.players[10], { x: p.x + 7.5, y: p.y + 3.4 })
  stepArcade(g, [{ ...idle, action: 'pass', power: 0.25, x: 1 }, idle])
  assert.equal(g.receiver, 8)
  assert.ok(g.ball.vx > 10 && g.ball.vx < 16)
  assert.equal(g.ball.z, 0)
  for (let n = 0; n < 8 && g.owner < 0; n++) stepArcade(g, [idle, idle])
  assert.equal(g.owner, 8)
})

test('o atacante recebe na passada sem inverter a corrida em passes diagonais e verticais', () => {
  for (const side of [0, 1] as const)
    for (const [vx, vy] of [
      [0, 6],
      [6, 0],
      [5, -4],
    ]) {
      const g = space(side)
      const dir = side ? -1 : 1
      const i = side * 11 + 8
      const q = g.players[i]
      const x = g.players[g.owner].x + dir * 15
      Object.assign(q, { x, y: 34, vx: dir * vx, vy: dir * vy })
      const pass: Pad = { ...idle, action: 'pass', power: 0.25, x: dir }
      stepArcade(g, side ? [idle, pass] : [pass, idle])
      assert.equal(g.receiver, i)
      assert.equal(g.ball.z, 0)
      if (vy) assert.ok(g.ball.vy * dir * Math.sign(vy) > 1)
      for (let n = 0; n < 28 && g.owner < 0; n++) {
        assert.ok(dir * (q.vx * vx + q.vy * vy) > 0)
        stepArcade(g, [idle, idle])
      }
      assert.equal(g.owner, i)
      assert.ok(Math.hypot(q.x - x, q.y - 34) > 2)
      assert.ok(Math.hypot(q.vx, q.vy) > 2)
    }
})

function shot(side: Side, aim: number, power: number, speed = 0) {
  const g = space(side)
  const dir = side ? -1 : 1
  const p = g.players[g.owner]
  p.x = side ? 13 : 92
  p.vx = dir * speed
  p.skill = 0.88
  const input: Pad = { ...idle, x: dir * 0.85, y: dir * aim, action: 'shoot', power }
  stepArcade(g, side ? [idle, input] : [input, idle])
  assert.ok(g.shooting)
  const b = g.ball
  const t = ((side ? 0 : 105) - b.x) / b.vx
  return {
    offset: dir * (b.y + t * b.vy - 34),
    height: b.z + t * b.vz - 4.9 * t * t,
    pace: Math.hypot(b.vx, b.vy),
  }
}

test('pequenos ajustes do analógico movem a mira sem saltar de uma trave à outra', () => {
  for (const side of [0, 1] as const) {
    const left = shot(side, -0.7, 0.62)
    const near = shot(side, 0.19, 0.62)
    const next = shot(side, 0.27, 0.62)
    const right = shot(side, 0.7, 0.62)
    assert.ok(left.offset < -1.5 && right.offset > 1.5)
    assert.ok(next.offset > near.offset && next.offset - near.offset < 0.5)
  }
})

test('o toque finaliza rasteiro, a carga levanta a bola e a corrida em direção ao gol dá impulso', () => {
  for (const side of [0, 1] as const) {
    const tap = shot(side, 0.55, 0.33)
    const drive = shot(side, 0.55, 0.92)
    const moving = shot(side, 0.55, 0.92, 6)
    assert.ok(tap.height < 0.5)
    assert.ok(drive.height > 0.9 && drive.pace > tap.pace)
    assert.ok(moving.pace > drive.pace)
    assert.deepEqual(moving, shot(side, 0.55, 0.92, 6))
  }
})
