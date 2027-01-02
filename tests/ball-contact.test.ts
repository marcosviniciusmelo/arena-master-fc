import assert from 'node:assert/strict'
import test from 'node:test'
import { startArcade, stepArcade, type Pad, type Side } from '../lib/arcade'
import { bodyTime, bootTime } from '../lib/ball-contact'
import type { MatchSide } from '../lib/types'

const idle: Pad = { x: 0, y: 0, sprint: false }
const xi = (tag: string): MatchSide => ({
  formation: '4-3-3',
  style: 'balanced',
  lineup: Array.from({ length: 11 }, (_, i) => tag + i),
})
function strike(side: Side = 0) {
  const g = startArcade({ home: 'A', away: 'B', homeXI: xi('A'), awayXI: xi('B') }, new Map(), 108)
  const dir = side ? -1 : 1
  const marker = (1 - side) * 11 + 3
  const kicker = side * 11 + 9
  for (const [i, p] of g.players.entries()) {
    Object.assign(p, { x: p.side ? 95 : 10, y: 3 + 6 * (i % 11), heightCm: 180 })
  }
  Object.assign(g, {
    tick: 400,
    owner: -1,
    kicker,
    receiver: -1,
    held: 0,
    flight: 6,
    possession: side,
    shooting: true,
    lastTouchId: g.players[kicker].id,
  })
  g.selected[side] = kicker
  g.selected[side ? 0 : 1] = marker
  g.switchLock = [15, 15]
  g.ball = { x: 52.5, y: 34, z: 0, vx: dir * 33, vy: 0, vz: 0 }
  const place = (index: number, d: number, dy = 0) =>
    Object.assign(g.players[index], { x: g.ball.x + d * dir, y: g.ball.y + dy })
  return { g, dir, marker, place, kicker }
}

test('bola rápida encontra o corpo entre duas amostras, dos dois lados e em alturas diferentes', () => {
  for (const side of [0, 1] as const)
    for (const z of [0, 0.87, 1.31, 1.68]) {
      const { g, dir, marker, place } = strike(side)
      const p = place(marker, 0.8)
      g.ball.z = z
      stepArcade(g, [idle, idle])
      assert.equal(g.contact, 'block')
      assert.equal(g.kicker, marker)
      assert.equal(g.owner, -1)
      assert.ok((g.ball.x - p.x) * dir < 0 && g.ball.vx * dir < 0)
      assert.ok(Math.abs(g.ball.vx) < 33)
      assert.equal(g.lastTouchId, p.id)
      assert.deepEqual(g.score, [0, 0])
      const copy = JSON.parse(JSON.stringify(g))
      for (let k = 0; k < 15; k++) {
        stepArcade(g, [idle, idle])
        stepArcade(copy, [idle, idle])
      }
      assert.deepEqual(g, copy)
    }
})

test('a bola não atravessa um companheiro nem o marcador que cruza a trajetória', () => {
  for (const ally of [true, false]) {
    const { g, marker, place } = strike()
    const index = ally ? 8 : marker
    const p = place(index, 0.77, 0.08)
    p.vy = 8
    g.ball.z = 1.18
    stepArcade(g, [idle, { ...idle, y: 1, sprint: true }])
    assert.ok(p.y > 34.39)
    assert.equal(g.contact, 'block')
    assert.equal(g.kicker, index)
    assert.ok(g.ball.vy < 0)
  }
})

test('quem sai da frente a tempo não desvia a bola com a posição antiga', () => {
  const { g, marker, place } = strike()
  const p = place(marker, 0.77, 0.23)
  p.vy = 8
  g.ball.z = 1.18
  stepArcade(g, [idle, { ...idle, y: 1, sprint: true }])
  assert.ok(p.y > 34.6)
  assert.equal(g.contact, undefined)
  assert.ok(g.shooting && g.ball.x > p.x)
})

test('em um passe forte o primeiro impacto desfaz a seleção, o toque de primeira e o salto agendado', () => {
  const { g, marker, place } = strike()
  g.shooting = false
  g.contact = 'lob'
  g.receiver = 8
  g.firstTouch = { receiver: 8, until: 404, pad: { ...idle, action: 'shoot' } }
  g.aerial = { x: 68, y: 34, z: 1.96, at: 412, bids: [null, null] }
  g.ball.z = 1.21
  g.ball.vz = 4
  g.ball.vx = 26
  place(marker, 0.63)
  stepArcade(g, [idle, idle])
  assert.equal(g.contact, 'block')
  assert.equal(g.kicker, marker)
  assert.equal(g.receiver, -1)
  assert.equal(g.aerial, undefined)
  assert.equal(g.firstTouch, undefined)
  assert.ok(g.ball.vx < 0)
})

test('o contato mais próximo vence independentemente da ordem dos atletas e precede a defesa e o gol', () => {
  const { g, marker, place } = strike()
  g.ball.x = 103.4
  g.ball.z = 0.87
  // The keeper at index 11 and the goal line both lie within the same 50 ms step.
  place(11, 1.05)
  place(marker, 0.5)
  stepArcade(g, [idle, idle])
  assert.equal(g.contact, 'block')
  assert.equal(g.kicker, marker)
  assert.equal(g.events.filter((e) => e.type === 'save' || e.type === 'goal').length, 0)
  const other = strike()
  other.place(2, 1.52)
  other.place(other.marker, 0.5)
  stepArcade(other.g, [idle, idle])
  assert.equal(other.g.kicker, other.marker)
})

test('um chute ao lado, por cima ou atrás do defensor continua livre', () => {
  for (const [d, offset, z] of [
    [0.8, 0.58, 0],
    [0.8, 0, 1.94],
    [-0.45, 0, 1.1],
  ]) {
    const { g, place, marker } = strike()
    place(marker, d, offset)
    g.ball.z = z
    stepArcade(g, [idle, idle])
    assert.ok(g.shooting)
    assert.equal(g.contact, undefined)
    assert.ok(g.ball.x > 54)
  }
})

test('bola em queda cruza a cabeça dentro do passo e o salto deixa espaço por baixo', () => {
  const contact = bodyTime(-0.58, 0, 1.91, 23, 0, -5, 0.05, 1.8)
  assert.ok(contact > 0.02 && contact < 0.023)
  assert.equal(bodyTime(-0.58, 0, 0, 23, 0, 0, 0.05, 1.8, 0.48), Infinity)
  assert.ok(bodyTime(-0.58, 0, 2, 23, 0, 0, 0.05, 1.8, 0.48) < 0.05)
  assert.equal(bodyTime(-0.6, 0, 0.79, 23, 0, 0, 0.05, 0.5), Infinity)
  assert.ok(bootTime(1, -0.9, 0.04, 0, 30, 0, 0.05, Math.PI / 2, 0.9) < 0.05)
  assert.equal(bootTime(1, -0.9, 0.94, 0, 30, 0, 0.05, Math.PI / 2, 0.9), Infinity)
})

test('na condução a bola não passa por uma perna plantada mesmo antes do desarme automático', () => {
  const { g, marker, place, kicker } = strike()
  g.owner = kicker
  g.kicker = -1
  g.shooting = false
  g.held = 2
  g.ball.vx = 8
  const p = place(kicker, -0.61)
  p.vx = 8
  p.heading = Math.PI / 2
  place(marker, 0.65)
  stepArcade(g, [{ ...idle, x: 1, sprint: true }, idle])
  assert.equal(g.owner, marker)
  assert.equal(g.possession, 1)
  assert.ok(g.ball.x < g.players[marker].x)
})

test('uma finalização desviada para o próprio gol mantém o crédito de quem chutou', () => {
  const { g, place, marker, kicker } = strike()
  g.ball.x = 103.72
  g.ball.z = 0.92
  place(marker, 0.65, 0.33)
  stepArcade(g, [idle, idle])
  assert.equal(g.contact, 'block')
  assert.ok(g.ball.vx > 0)
  for (let n = 0; n < 6 && !g.restart; n++) stepArcade(g, [idle, idle])
  assert.deepEqual(g.score, [1, 0])
  assert.equal(g.events.at(-1)?.player, g.players[kicker].id)
  assert.equal(g.events.at(-1)?.team, 'A')
})

test('um chute à queima-roupa sai do corpo no lado do impacto, mesmo com a bola já encostada', () => {
  for (const [z, radius] of [
    [0, 0.43],
    [1, 0.37],
    [1.74, 0.26],
  ]) {
    const { g, place, marker } = strike()
    const p = place(marker, 0.13)
    g.ball.z = z
    stepArcade(g, [idle, idle])
    assert.equal(g.contact, 'block')
    assert.ok(p.x - g.ball.x >= radius && p.x - g.ball.x < radius + 0.03)
    assert.ok(g.ball.vx < 0)
  }
})

test('o marcador pode tocar outra vez na sobra que volta em sua direção', () => {
  const { g, place, marker } = strike()
  place(marker, 0.51)
  Object.assign(g, { flight: 1, kicker: marker, contact: 'block', possession: 1, shooting: false })
  g.ball.vx = 8
  stepArcade(g, [idle, idle])
  assert.equal(g.owner, marker)
  assert.ok(g.ball.x < g.players[marker].x)
})
