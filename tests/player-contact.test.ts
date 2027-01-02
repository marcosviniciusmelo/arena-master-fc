import { test } from 'node:test'
import assert from 'node:assert/strict'
import { startArcade, stepArcade, substituteRunner, type Arcade, type Pad } from '../lib/arcade'
import { resolvePlayerContacts } from '../lib/player-contact'
import type { MatchSide, Player } from '../lib/types'

const idle: Pad = { x: 0, y: 0, sprint: false }
const xi = (key: string): MatchSide => ({
  formation: '4-3-3',
  style: 'balanced',
  lineup: Array.from({ length: 11 }, (_, i) => key + i),
})
const homeXI = xi('a'),
  awayXI = xi('b')
function field() {
  const g = startArcade({ home: 'a', away: 'b', homeXI, awayXI }, new Map(), 24)
  for (const [i, p] of g.players.entries()) {
    Object.assign(p, { x: p.side ? 91 : 13, y: 4 + 6 * (i % 11), vx: 0, vy: 0, weightKg: 76, skill: 0.8 })
  }
  g.owner = 9
  g.selected = [9, 15]
  g.switchLock = [30, 30]
  g.held = 10
  g.tick = 200
  const a = g.players[9],
    b = g.players[15]
  Object.assign(a, { x: 52.5, y: 34, heading: Math.PI / 2 })
  Object.assign(b, { x: 54, y: 34, heading: -Math.PI / 2 })
  Object.assign(g.ball, { x: 53.07, y: 34 })
  return { g, a, b }
}
const before = (g: Arcade) => Float64Array.from(g.players.flatMap((p) => [p.x, p.y]))
const gap = (p: Arcade['players'][number], q: Arcade['players'][number]) => Math.hypot(p.x - q.x, p.y - q.y)

test('a trajetória entre dois passos não deixa o atleta trocar de lado, nem em alta velocidade', () => {
  for (const axis of ['x', 'y'] as const) {
    const { g, a, b } = field()
    a.x = b.x = 40
    a.y = b.y = 30
    a[axis] = 25
    b[axis] = 26.01
    const start = before(g)
    a[axis] += 1.25
    b[axis] -= 1.25
    resolvePlayerContacts(g, start)
    assert.ok(b[axis] - a[axis] > 0.979)
  }
})

test('a corrida contra um carrinho frontal não cruza o adversário e sobrevive à sincronização', () => {
  const { g, a, b } = field()
  Object.assign(a, { vy: -8.55, skill: 0.8947368421, heading: Math.PI })
  Object.assign(b, { x: a.x, y: 32.92, vy: 9, skill: 0.6578947368, heading: 0 })
  Object.assign(g.ball, { x: a.x, y: 33.35, vy: -8.55 })
  const copy = JSON.parse(JSON.stringify(g)) as Arcade
  for (let step = 0; step < 10; step++) {
    const pads: [Pad, Pad] = [
      { x: 0, y: -1, sprint: true },
      { x: 0, y: 1, sprint: true, ...(!step ? { action: 'slide' as const } : {}) },
    ]
    stepArcade(g, pads)
    stepArcade(copy, pads)
    assert.ok(gap(a, b) > 0.975)
    assert.ok(a.y > b.y)
  }
  assert.deepEqual(g, copy)
})

test('no ombro a ombro só o movimento de aproximação é amortecido e o atleta mais pesado cede menos', () => {
  const { g, a, b } = field()
  g.owner = -1
  a.weightKg = 91
  b.weightKg = 63
  a.vx = b.vx = 6.3
  a.vy = 3
  b.vy = -3
  a.x = b.x = 50
  a.y = 28
  b.y = 29.05
  const start = before(g)
  a.y += 0.15
  b.y -= 0.15
  resolvePlayerContacts(g, start)
  assert.ok(28.15 - a.y < b.y - 28.9)
  assert.ok(b.vy >= a.vy && a.vy > 0)
  assert.equal(a.vx, 6.3)
  assert.equal(b.vx, 6.3)
  assert.ok(b.y - a.y > 0.979)
})

test('junto à lateral a correção passa ao atleta do lado de dentro do campo', () => {
  const { g, a, b } = field()
  a.y = 0.5
  b.y = 1.09
  b.x = a.x
  resolvePlayerContacts(g)
  assert.equal(a.y, 0.5)
  assert.ok(b.y - a.y > 0.979)
})

test('o contato com outro companheiro não deixa uma fila se comprimir', () => {
  const { g } = field()
  const row = [8, 9, 15, 16].map((i) => g.players[i])
  row.forEach((p, i) => Object.assign(p, { x: 53 + i, y: 34 }))
  const start = before(g)
  row[0].x += 0.44
  row[3].x -= 0.47
  resolvePlayerContacts(g, start)
  for (let i = 1; i < row.length; i++) assert.ok(row[i].x - row[i - 1].x > 0.976)
})

test('o bote exige alcance e caminho livre até a bola, inclusive se um colega estiver na frente', () => {
  for (const mode of ['shield', 'free', 'distant', 'blocked']) {
    const { g, a, b } = field()
    if (mode === 'shield') b.x = a.x - 1.05
    if (mode === 'free') b.x = g.ball.x + 1.61
    if (mode === 'distant') b.x = g.ball.x + 2.51
    if (mode === 'blocked') {
      b.x = g.ball.x + 1.75
      Object.assign(g.players[8], { x: g.ball.x + 0.65, y: a.y })
    }
    stepArcade(g, [idle, { ...idle, action: 'tackle' }])
    assert.equal(g.owner, mode === 'free' ? 15 : 9, mode)
    assert.equal(
      g.events.some((e) => e.type === 'tackle'),
      mode === 'free',
      mode,
    )
  }
})

test('proteger a bola de costas funciona mesmo depois de uma posse longa', () => {
  const { g, a, b } = field()
  b.x = a.x - 0.99
  g.held = 80
  for (let k = 0; k < 10; k++) stepArcade(g, [idle, { ...idle, x: 1, sprint: true }])
  assert.equal(g.owner, 9)
  assert.ok(a.x - b.x > 0.975)
})

test('o peso acompanha o substituto e não é herdado na ausência de medidas', () => {
  const { g, a } = field()
  const reserve: Player = {
    id: 'reserve',
    number: 17,
    name: 'R',
    shortName: 'R',
    photo: '',
    value: 1e6,
    rating: 80,
    position: 'ATA',
    weightKg: 84,
  }
  substituteRunner(g, 0, a.id, reserve, homeXI.formation)
  assert.equal(a.weightKg, 84)
  substituteRunner(g, 0, a.id, { ...reserve, id: 'other', weightKg: undefined }, homeXI.formation)
  assert.equal(a.weightKg, undefined)
})

test('na sobra entre dois jogadores, quem está preparado para receber pode vencer dos dois lados', () => {
  for (const winner of [9, 15]) {
    const { g, a, b } = field()
    g.owner = -1
    g.held = 0
    g.kicker = 7
    g.receiver = -1
    g.flight = 9
    g.possession = 0
    g.ball.x = 52.5
    a.x = 51.7
    b.x = 53.3
    const ready = g.players[winner],
      tired = winner === 9 ? b : a
    ready.stamina = 1
    ready.skill = 1
    tired.heading += Math.PI
    tired.skill = 0.25
    tired.stamina = 0.24
    stepArcade(g, [idle, idle])
    assert.equal(g.owner, winner)
  }
})
