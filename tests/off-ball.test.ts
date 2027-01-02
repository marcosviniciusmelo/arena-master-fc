import assert from 'node:assert/strict'
import test from 'node:test'
import { startArcade, stepArcade, HALF_TICKS, type Pad, type Side } from '../lib/arcade'
import { planAttack } from '../lib/off-ball'
import { formations } from '../lib/tactics'
import type { MatchSide } from '../lib/types'

const idle: Pad = { x: 0, y: 0, sprint: false }
function setup(side: Side = 0, formation = '4-3-3') {
  const xi = (id: string): MatchSide => ({
    formation,
    lineup: Array.from({ length: 11 }, (_, i) => id + i),
    style: 'balanced',
  })
  const g = startArcade(
    { home: 'A', away: 'B', homeXI: xi('A'), awayXI: xi('B') },
    new Map(),
    101,
    side ? HALF_TICKS : 0,
  )
  const dir = side ? -1 : 1
  const place = (slot: number, x: number, y: number, rival = false) => {
    const i = (rival ? 1 - side : side) * 11 + slot
    Object.assign(g.players[i], { x: 52.5 + dir * (x - 52.5), y: 34 + dir * (y - 34), vx: 0, vy: 0 })
  }
  for (let j = 1; j < 11; j++) place(j, 90, j * 6, true)
  g.owner = side * 11 + 6
  g.selected[side] = g.owner
  place(5, 45, 23)
  place(6, 52.5, 34)
  place(7, 56, 42)
  place(8, 62, 18)
  place(9, 70, 34)
  place(10, 64, 54)
  const step = (pad: Pad = idle) => stepArcade(g, side ? [idle, pad] : [pad, idle])
  return { g, step, place, dir }
}

test('o time oferece dois ângulos de passe e uma corrida profunda, sem puxar os zagueiros', () => {
  for (const side of [0, 1] as const) {
    const { g, place, dir, step } = setup(side)
    // Two markers screen the straight pass and one diagonal.
    place(3, 57, 34, true)
    place(4, 57, 39, true)
    const plan = planAttack(g)!
    const short = plan.runs.find((r) => r.role === 'short')!
    const forward = plan.runs.find((r) => r.role === 'diagonal')!
    const deep = plan.runs.find((r) => r.role === 'deep')!
    assert.equal(new Set(plan.runs.map((r) => r.index)).size, 3)
    assert.ok(plan.runs.every((r) => g.players[r.index].depth > 0))
    assert.ok((forward.x - 52.5) * dir > 3 && (forward.y - 34) * dir < 0)
    assert.ok((deep.x - forward.x) * dir > 3)
    const a = Math.atan2(short.y - 34, short.x - 52.5),
      b = Math.atan2(forward.y - 34, forward.x - 52.5)
    assert.ok(Math.cos(a - b) < 0.7)
    const runner = g.players[forward.index]
    const gap = () => Math.hypot(forward.x - runner.x, forward.y - runner.y)
    const before = gap()
    step()
    const initial = g.attackPlan
    for (let n = 0; n < 5; n++) step()
    assert.equal(g.attackPlan, initial)
    assert.ok(gap() < before - 0.35)
  }
})

test('tabela no passe curto inicia a ultrapassagem antes do domínio e libera o passe de volta', () => {
  for (const side of [0, 1] as const) {
    const { g, place, step, dir } = setup(side)
    place(7, 53, 43)
    const passer = g.owner,
      target = side * 11 + 7
    step({ ...idle, action: 'pass', y: dir, power: 0.25 })
    assert.equal(g.receiver, target)
    const p = g.players[passer]
    for (let n = 0; n < 6; n++) step()
    assert.equal(g.attackPlan?.runs.find((r) => r.role === 'return')?.index, passer)
    assert.ok(dir * p.vx > 0)
    for (let n = 0; n < 20 && g.owner < 0; n++) step()
    assert.equal(g.owner, target)
    for (let n = 0; n < 11; n++) step()
    assert.ok(dir * (p.x - 52.5) > 3)
    const q = g.players[target]
    step({ ...idle, action: 'pass', x: p.x - q.x, y: p.y - q.y, power: 0.32 })
    assert.equal(g.receiver, passer)
    for (let n = 0; n < 28 && g.owner < 0; n++) step()
    assert.equal(g.owner, passer)
  }
})

test('os alvos não se repetem nas duas traves e há apoio para o passe para trás', () => {
  const { g, place } = setup()
  place(6, 89, 13)
  place(8, 86, 23)
  place(9, 89, 36)
  place(10, 83, 46)
  place(7, 79, 18)
  const { runs } = planAttack(g)!
  const near = runs.find((r) => r.role === 'near')!,
    far = runs.find((r) => r.role === 'far')!
  const back = runs.find((r) => r.role === 'short')!
  assert.ok(near.y < 34 && far.y > 34 && far.y - near.y >= 7)
  assert.ok(back.x < 89 && back.y < 28)
  assert.equal(new Set(runs.map((r) => r.index)).size, 4)
})

test('em cada esquema o plano é estável após o envio ao celular e não sobreviverá ao intervalo', () => {
  for (const formation of Object.keys(formations)) {
    const { g, step } = setup(0, formation)
    step()
    const seed = g.seed
    const snapshot = JSON.stringify(g)
    planAttack(g)
    assert.equal(seed, g.seed)
    assert.equal(snapshot, JSON.stringify(g))
    const copy = JSON.parse(snapshot)
    for (let n = 0; n < 40; n++) {
      const pad = { ...idle, x: 1, y: n < 20 ? -0.4 : 0.4 }
      step(pad)
      stepArcade(copy, [pad, idle])
    }
    assert.deepEqual(JSON.parse(JSON.stringify(g)), JSON.parse(JSON.stringify(copy)))
    g.tick = HALF_TICKS - 1
    step()
    assert.equal(g.attackPlan, undefined)
    assert.equal(g.giveGo, undefined)
  }
})
