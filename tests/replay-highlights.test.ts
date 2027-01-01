import assert from 'node:assert/strict'
import test from 'node:test'
import type { Match, MatchEvent } from '../lib/types'
import { goalTime, REPLAY_SECONDS } from '../lib/playback'
import { durationOf, frameAt, highlights, railTime, seekGoal, wholeMatch } from '../lib/replay-highlights'

const game: Match = { home: 'home', away: 'away' }
const event = (minute: number, type: MatchEvent['type'] = 'goal'): MatchEvent => ({
  team: 'home',
  minute,
  player: 'striker',
  type,
})

test('replay integral conserva o relógio original, sem cortes ou escurecimento', () => {
  assert.equal(durationOf(wholeMatch), REPLAY_SECONDS)
  for (let i = 0; i <= 1200; i++) {
    const time = i / 10
    assert.deepEqual(frameAt(wholeMatch, time), { time, index: 0, shade: 0 })
    assert.equal(railTime(wholeMatch, time), time)
  }
})

test('melhores lances preservam todos os gols, a construção da jogada e o placar de 90 minutos', () => {
  const goals = [1, 6, 28, 29, 37, 48, 55, 70, 90].map((minute) => event(minute))
  const match = { ...game, goals, events: [...goals, event(54, 'shot'), event(89, 'longshot')] }
  const snapshot = JSON.stringify(match)
  const clips = highlights(match)
  assert.equal(JSON.stringify(match), snapshot)
  assert.ok(clips.length < goals.length, 'lances colados são reunidos')
  assert.ok(durationOf(clips) < REPLAY_SECONDS)
  assert.equal(clips[0].start, 0)
  assert.equal(clips.at(-1)?.end, REPLAY_SECONDS)
  for (const goal of goals) {
    const impact = goalTime(match, goal.minute)
    const rail = railTime(clips, impact)
    assert.ok(Math.abs(frameAt(clips, rail).time - impact) < 1e-8)
    assert.ok(frameAt(clips, rail - 0.1).time < impact)
    assert.ok(frameAt(clips, rail + 0.1).time > impact)
    assert.equal(frameAt(clips, rail).shade, 0)
  }
})

test('sem gols seleciona defesas e finalizações e só usa lances existentes em partidas antigas', () => {
  assert.deepEqual(highlights(game), [])
  assert.deepEqual(highlights({ ...game, goals: [], events: [event(10, 'pass')] }), [])
  const plays = highlights({ ...game, events: [event(12, 'shot'), event(13, 'save'), event(81, 'miss')] })
  assert.equal(plays.length, 2)
  assert.equal(plays[1].offset, plays[0].end - plays[0].start)
  assert.equal(frameAt(plays, plays[1].offset).time, plays[1].start)
  assert.equal(frameAt(plays, plays[1].offset).shade, 1)
  assert.equal(frameAt(plays, durationOf(plays)).time, plays[1].end)
  assert.equal(highlights({ ...game, goals: [event(12)] }).length, 1)
})

test('pular ao gol dá contexto em movimento, mantém a pausa e não volta no tempo', () => {
  assert.equal(seekGoal(40, 12, false), 37)
  assert.equal(seekGoal(40, 39.9, false), 39.9)
  assert.ok(seekGoal(40, 12, true) > 40)
  assert.ok(seekGoal(119.95, 95, true) <= REPLAY_SECONDS)
})
