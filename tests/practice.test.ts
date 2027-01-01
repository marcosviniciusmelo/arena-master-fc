import assert from 'node:assert/strict'
import test from 'node:test'
import data from '../data/clubs.json'
import { practiceFixture, simulatePractice } from '../lib/practice'
import { standings } from '../lib/simulation'
import { arrange } from '../lib/tactics'
import type { Club, League, Team } from '../lib/types'

const clubs = data.slice(0, 3) as Club[]

function league(): League {
  const teams = clubs.map((c): Team => ({
    clubId: c.id,
    manager: { id: c.id, name: 'Técnico ' + c.name },
    cash: 100_000_000,
    players: c.players.map((p) => p.id),
    formation: '4-3-3',
    style: 'balanced',
    lineup: arrange(c.players, '4-3-3'),
  }))
  const [a, b, c] = clubs.map((club) => club.id)
  return {
    id: 'league',
    name: 'Copa',
    ownerId: a,
    budget: 100_000_000,
    windowHours: 2,
    status: 'open',
    deadline: 5000,
    createdAt: 1,
    version: 17,
    teams,
    offers: [],
    rounds: [
      {
        number: 1,
        stage: 'league',
        label: 'Rodada 1',
        playedAt: 500,
        matches: [{ home: a, away: b, hg: 1, ag: 0 }],
      },
      { number: 2, stage: 'league', label: 'Rodada 2', matches: [{ home: b, away: c }] },
      { number: 3, stage: 'league', label: 'Rodada 3', matches: [{ home: c, away: a }] },
    ],
  }
}

test('o treino ignora rodadas encerradas e folgas, respeitando o próximo mando', () => {
  const cup = league()
  const [a, b, c] = cup.teams
  assert.deepEqual(practiceFixture(cup, a.clubId), { rival: c, away: true })
  assert.deepEqual(practiceFixture(cup, b.clubId), { rival: c, away: false })
})

test('nas inscrições o treino só fica disponível quando há outro clube', () => {
  const cup = league()
  cup.status = 'lobby'
  cup.rounds = []
  const [a, b] = cup.teams
  assert.deepEqual(practiceFixture(cup, a.clubId), { rival: b, away: false })
  cup.teams = [a]
  assert.equal(practiceFixture(cup, a.clubId), undefined)
})

test('o rascunho entra em campo sem gravar escalação, partidas, nomes ou pontos na liga', () => {
  const cup = league()
  const [mine, , rival] = cup.teams
  const draft: Team = {
    ...mine,
    style: 'counter',
    formation: '4-4-2',
    lineup: arrange(clubs[0].players, '4-4-2'),
  }
  const sub = clubs[0].players.find((p) => p.position !== 'GOL' && !draft.lineup.includes(p.id))!
  draft.lineup[10] = sub.id
  const before = structuredClone({ cup, draft, clubs })
  const fixture = practiceFixture(cup, mine.clubId)!
  const match = simulatePractice(draft, fixture, clubs, () => 0.5)
  assert.equal(match.away, mine.clubId)
  assert.equal(match.home, rival.clubId)
  assert.deepEqual(match.awayXI, { formation: '4-4-2', style: 'counter', lineup: draft.lineup })
  assert.deepEqual(match.homeXI?.lineup, rival.lineup)
  assert.ok(match.events?.length)
  assert.ok(match.hg !== undefined && match.ag !== undefined)
  assert.equal(match.winner, undefined)
  assert.notEqual(match.awayXI?.lineup, draft.lineup)
  assert.notEqual(match.homeXI?.lineup, rival.lineup)
  assert.deepEqual(standings(cup), standings(before.cup))
  assert.deepEqual({ cup, draft, clubs }, before)
})
