import test from 'node:test'
import assert from 'node:assert/strict'
import { REPLAY_SECONDS, matchTime, videoTime, timestamp, goalTime } from '../lib/playback'

test('replay de dois minutos reserva 60 s para cada tempo e inclui o último lance', () => {
  assert.equal(REPLAY_SECONDS, 120)
  assert.equal(matchTime(60), 45)
  assert.equal(matchTime(120), 91)
  assert.equal(timestamp(119.99), '1:59')
  assert.equal(timestamp(120), '2:00')
  for (let i = 0; i <= 1200; i++) {
    const t = i / 10
    assert.ok(Math.abs(videoTime(matchTime(t)) - t) < 1e-9)
  }
})
test('o placar muda quando a bola chega ao gol, inclusive em jogadas do minuto 90', () => {
  const match = { home: 'a', away: 'b' }
  const legacy = goalTime(match, 90)
  const shot = goalTime({ ...match, events: [{ type: 'longshot', minute: 89, player: 'x', team: 'a' }] }, 90)
  assert.ok(shot > videoTime(90) && shot < legacy && legacy < REPLAY_SECONDS)
})
