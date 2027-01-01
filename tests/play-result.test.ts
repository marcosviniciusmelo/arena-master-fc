import { test } from 'node:test'
import assert from 'node:assert/strict'
import data from '../data/clubs.json'
import { applyAction, createLeague, tick, ROUND_MS } from '../lib/engine'
import { takeField, LAST_TICK } from '../lib/play-room'
import { finishPlayedMatches } from '../lib/simulation'
import type { Club, League, User } from '../lib/types'

const clubs = data as Club[]
const catalog = new Map(clubs.flatMap((c) => c.players.map((p) => [p.id, p] as const)))
const user: User = { id: 'a', name: 'A', email: 'a@example.test', canCreate: true, admin: false }
function kickoff() {
  let l = createLeague(
    'league',
    {
      type: 'create',
      format: 'points',
      name: 'Campeonato',
      clubId: clubs[0].id,
      budget: 30000000,
      windowHours: 2,
    },
    user,
    clubs,
    1,
  )
  l = applyAction(
    l,
    { type: 'join', clubId: clubs[1].id },
    { ...user, id: 'b', email: 'b@example.test' },
    clubs,
    2,
  )
  l = applyAction(l, { type: 'start' }, user, clubs, 3)
  return applyAction(l, { type: 'startGames' }, user, clubs, 4)
}
function freeze(l: League, score: [number, number]) {
  const match = l.rounds.find((r) => r.number === l.live!.round)!.matches[0]
  const room = takeField({ ...match, goals: [], events: [] }, catalog, 33, LAST_TICK - 1)
  l.plays = { [match.home]: room }
  room.game.score = score
  for (const side of [0, 1] as const)
    for (let n = 0; n < score[side]; n++)
      room.game.events.push({
        minute: 12 + n,
        type: 'goal',
        team: room.game.teams[side],
        player: room.game.players[side * 11 + 8].id,
      })
  match.hg = 0
  match.ag = 5
  return match
}
test('o placar jogado decide os prêmios e os pontos uma única vez, mesmo na rodada seguinte', () => {
  const league = kickoff()
  const first = freeze(league, [2, 1])
  const time = league.live!.endsAt
  assert.equal(tick(league, clubs, time - 1), league)
  const after = tick(league, clubs, time)
  assert.deepEqual(
    after.rounds[0].prizes?.map((p) => [p.clubId, p.amount]),
    [[first.home, 5e6]],
  )
  assert.equal(after.live?.round, 2)
  freeze(after, [1, 1])
  const result = tick(after, clubs, time + ROUND_MS)
  assert.equal(result.champion, first.home)
  assert.deepEqual(
    result.rounds[1].prizes?.map((p) => p.amount),
    [2e6, 2e6],
  )
  assert.equal(result.teams.find((t) => t.clubId === first.home)!.cash, 37e6)
  assert.equal(result.teams.find((t) => t.clubId === first.away)!.cash, 32e6)
  assert.equal(tick(result, clubs, time + ROUND_MS + 1), result)
})
test('final jogada descarta vencedor e pênaltis simulados e premia o campeão correto', () => {
  const league = kickoff()
  league.format = 'groups'
  const [round] = league.rounds
  round.stage = 'final'
  league.rounds = [round]
  const match = freeze(league, [2, 0])
  match.winner = match.away
  match.penalties = [3, 4]
  const result = tick(league, clubs, league.live!.endsAt)
  assert.equal(result.champion, match.home)
  assert.equal(result.rounds[0].matches[0].penalties, undefined)
  assert.equal(result.rounds[0].prizes?.find((p) => p.clubId === match.home)?.amount, 100e6)
  assert.equal(result.rounds[0].prizes?.find((p) => p.clubId === match.away)?.amount, 65e6)
  assert.equal(result.status, 'finished')
})
test('a volta jogada usa o agregado da ida e resolve empate nos pênaltis', () => {
  const league = kickoff()
  const [first, second] = league.rounds
  first.stage = second.stage = 'knockout'
  first.playedAt = 1
  first.matches[0].hg = 2
  first.matches[0].ag = 1
  league.live!.round = 2
  const match = second.matches[0]
  match.homeXI = first.matches[0].awayXI
  match.awayXI = first.matches[0].homeXI
  freeze(league, [1, 0])
  finishPlayedMatches(league, clubs, () => 0.01)
  assert.equal(match.winner, match.home)
  assert.deepEqual(match.penalties, [3, 2])
})
