import test from 'node:test'
import assert from 'node:assert/strict'
import { createPlayClock, driveDue, MAX_LEAD, movementSnapshot, predictionPads } from '../lib/play-timing'
import { DT_MS, HALF_TICKS, startArcade, stepArcade } from '../lib/arcade'
import type { PlayRoom } from '../lib/play-room'
import type { MatchSide } from '../lib/types'

test('o relógio visual mantém passos de 50 ms com respostas irregulares, inclusive atrasadas', () => {
  const clock = createPlayClock()
  const responses = [80, 130, 200, 510, 600, 705, 810]
  let last = -1
  for (let now = 80; now < 1000; now += 5) {
    if (responses.includes(now)) {
      const delay = now === 510 ? 300 : 20
      const at = now - delay + 10
      clock.confirm(Math.floor(at / DT_MS), at % DT_MS, now - delay, now)
    }
    const tick = clock.target(now)
    assert.ok(tick >= last)
    assert.equal(tick, Math.floor(now / DT_MS))
    last = tick
  }
})
test('a previsão fica limitada quando a rede para e reinicia sem acelerar após uma pausa', () => {
  const clock = createPlayClock()
  clock.confirm(40, 20, 0, 20)
  assert.equal(clock.target(6000), 40 + MAX_LEAD)
  clock.reset()
  clock.confirm(42, 1, 45000, 45012)
  assert.equal(clock.target(45012), 42)
  assert.equal(clock.target(45062), 43)
  clock.confirm(HALF_TICKS - 2, 0, 60000, 60020, HALF_TICKS)
  assert.equal(clock.target(60200), HALF_TICKS)
})
test('início, parada, mudança de direção, corrida e chute têm prioridade sobre o envio periódico', () => {
  const idle = { x: 0, y: 0, sprint: false },
    walk = { ...idle, x: 1 }
  assert.ok(driveDue(idle, walk, 32))
  assert.ok(driveDue(walk, idle, 32))
  assert.ok(driveDue(walk, { ...walk, x: -1 }, 32))
  assert.ok(driveDue(walk, { ...walk, sprint: true }, 32))
  assert.ok(driveDue(walk, { ...walk, action: 'shoot' }, 10))
  assert.equal(driveDue(walk, { ...walk, x: 0.91 }, 32), false)
  assert.equal(driveDue(walk, idle, 12), false)
  assert.ok(driveDue(walk, walk, 65))
})

function fixture() {
  const side = (id: string): MatchSide => ({
    lineup: Array.from({ length: 11 }, (_, i) => id + i),
    formation: '4-3-3',
    style: 'balanced',
  })
  return startArcade({ home: 'a', away: 'b', homeXI: side('a'), awayXI: side('b') }, new Map(), 801)
}

test('a amostra de movimento só publica eixos e corrida e respeita a expiração', () => {
  const controls: PlayRoom['controls'] = [
    {
      device: 'private-home',
      until: 25,
      pad: { x: -0.6, y: 0.8, sprint: true, action: 'shoot', power: 0.91 },
    },
    { device: 'private-away', until: 24, pad: { x: 0, y: 0, sprint: false, action: 'tackle' } },
  ]
  const motion = movementSnapshot(controls, 23)
  assert.deepEqual(motion, [
    [-0.6, 0.8, 1],
    [0, 0, 0],
  ])
  assert.deepEqual(movementSnapshot(controls, 24), [[-0.6, 0.8, 1], null])
  assert.deepEqual(movementSnapshot(controls, 25), [null, null])
  assert.deepEqual(predictionPads(fixture(), [true, true], motion), [
    { x: -0.6, y: 0.8, sprint: true },
    { x: 0, y: 0, sprint: false },
  ])
  assert.equal(controls[0]?.pad.action, 'shoot')
})

test('a previsão conserva uma arrancada nos dez passos sem resposta e não inverte o visitante', () => {
  const server = fixture()
  for (const p of server.players) if (p.side === 1) p.x = 97
  server.players[server.owner].x = 27
  const home = { x: 1, y: 0, sprint: true }
  const away = { x: -0.8, y: 0.6, sprint: true }
  for (let i = 0; i < 18; i++) stepArcade(server, [home, away])
  assert.ok(server.players[server.owner].vx > 7)
  const client = structuredClone(server)
  const motion = movementSnapshot(
    [
      { device: 'a', until: server.tick + 20, pad: home },
      { device: 'b', until: server.tick + 20, pad: away },
    ],
    server.tick,
  )
  const projected = predictionPads(client, [true, true], motion)
  assert.deepEqual(projected, [home, away])
  for (let i = 0; i < MAX_LEAD; i++) {
    stepArcade(server, [home, away])
    stepArcade(client, projected)
    assert.deepEqual(client.players, server.players)
  }
  assert.deepEqual(client.ball, server.ball)
})

test('uma versão antiga do servidor mantém o sentido do movimento e os times de IA', () => {
  const g = fixture()
  const p = g.players[g.selected[1]]
  p.vx = -8
  p.vy = 0
  const pads = predictionPads(g, [false, true])
  assert.deepEqual(pads, [null, { x: -1, y: 0, sprint: true }])
  assert.deepEqual(predictionPads(g, [false, false]), [null, null])
})
