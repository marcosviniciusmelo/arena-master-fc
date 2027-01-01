import test from 'node:test'
import assert from 'node:assert/strict'
import { liveSnapshot, matchInsights } from '../lib/match-insights'
import { impactTime } from '../lib/playback'
import type { Match, MatchEvent } from '../lib/types'

const fixture: Match = { home: 'one', away: 'two' }
const goal: MatchEvent = { team: 'one', player: 'forward', type: 'goal', minute: 6, assist: 'winger' }
const shot: MatchEvent = { ...goal, minute: 5, type: 'shot' }

test('o placar, o histórico e o destaque só recebem o gol no instante do impacto', () => {
  for (const prior of [shot, { ...shot, type: 'longshot' as const }, undefined]) {
    const match = { ...fixture, events: prior ? [prior, goal] : [goal], goals: [goal] }
    const impact = goal.minute + impactTime(Boolean(prior))
    const before = liveSnapshot(match, impact - 0.001)
    assert.deepEqual(before.goals, [])
    assert.deepEqual(before.events, prior ? [prior] : [])
    assert.equal(matchInsights(before).star?.counts.goal, undefined)
    assert.equal(liveSnapshot(match, impact), match)
    assert.equal(matchInsights(match).star?.best, 'goal')
    assert.equal(match.events.length, prior ? 2 : 1)
  }
})

test('o gráfico usa blocos de 5 minutos e não duplica a pressão ao revelar a defesa', () => {
  const keeper = { team: 'two', player: 'keeper', type: 'save', minute: 6 } as const
  const match = {
    ...fixture,
    events: [shot, keeper, { ...shot, minute: 90, team: 'two', player: 'striker' }],
  }
  const before = matchInsights(liveSnapshot(match, 6))
  const after = matchInsights(liveSnapshot(match, 6 + impactTime(true)))
  assert.equal(before.star?.player, shot.player)
  assert.deepEqual(before.pressure, after.pressure)
  assert.equal(after.star?.player, keeper.player)
  assert.equal(after.pressure.length, 18)
  assert.ok(after.pressure[0].home > 0)
  assert.ok(after.pressure.slice(1).every((p) => !p.away && !p.home))
  assert.ok(matchInsights(match).pressure[17].away > 0)
})

test('o destaque valoriza assistências, sem eleger um jogador antes dos lances', () => {
  assert.equal(matchInsights(fixture).star, undefined)
  const match = { ...fixture, events: [goal, { ...goal, minute: 20, player: 'another' }] }
  assert.equal(matchInsights(liveSnapshot(match, 19)).star?.player, goal.player)
  const { star } = matchInsights(match)
  assert.equal(star?.player, goal.assist)
  assert.equal(star?.counts.assist, 2)
})
