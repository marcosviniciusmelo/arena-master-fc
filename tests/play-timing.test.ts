import test from 'node:test'
import assert from 'node:assert/strict'
import { createPlayClock, driveDue, MAX_LEAD } from '../lib/play-timing'
import { DT_MS, HALF_TICKS } from '../lib/arcade'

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
