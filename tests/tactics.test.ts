import test from 'node:test'
import assert from 'node:assert/strict'
import {
  arrange,
  effectiveRating,
  formationOf,
  formations,
  rolePosition,
  styles,
  validTactics,
} from '../lib/tactics'
import { finishRound, simulateRound, standings, strength } from '../lib/simulation'
import type { Club, League, Match, Player, Position, Style, Team } from '../lib/types'

const positions: Position[] = [
  'GOL',
  'GOL',
  'DEF',
  'DEF',
  'DEF',
  'DEF',
  'DEF',
  'DEF',
  'MEI',
  'MEI',
  'MEI',
  'MEI',
  'MEI',
  'MEI',
  'ATA',
  'ATA',
  'ATA',
  'ATA',
]
function squad(id: string): Club {
  const players = positions.map((position, i): Player => ({
    id: id + i,
    name: id + i,
    shortName: id + i,
    number: i + 1,
    position,
    rating: 82,
    value: 10_000_000,
    photo: '',
  }))
  return { id, code: id, country: 'PT', logo: '', name: id, players }
}
const clubs = [squad('a'), squad('b')]
const catalog = new Map(clubs.flatMap((c) => c.players.map((p) => [p.id, p] as const)))
const resolve = (ids: string[]) => ids.map((id) => catalog.get(id)!)
function team(index: number, formation = '4-4-2', style: Style = 'balanced'): Team {
  const c = clubs[index]
  return {
    clubId: c.id,
    manager: { id: c.id, name: c.id },
    cash: 0,
    players: c.players.map((p) => p.id),
    lineup: arrange(c.players, formation),
    formation,
    style,
  }
}
function fixture(home = team(0), away = team(1), final = false): League {
  return {
    id: 'test',
    name: 'Liga',
    ownerId: 'a',
    status: 'closed',
    budget: 0,
    windowHours: 1,
    createdAt: 0,
    teams: [home, away],
    rounds: [
      { label: 'Teste', number: 1, stage: final ? 'final' : 'league', matches: [{ home: 'a', away: 'b' }] },
    ],
    deadline: null,
    offers: [],
    version: 0,
  }
}
function random(seed: number) {
  return () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
}

test('todos os esquemas válidos, ordem dos setores e migração dos titulares antigos', () => {
  for (let d = 3; d <= 5; d++)
    for (let m = 2; m <= 5; m++) {
      const a = 10 - d - m
      if (a < 1 || a > 3) continue
      const name = [d, m, a].join('-')
      const old = team(0, name)
      delete old.formation
      assert.equal(formationOf(old, catalog), name)
    }
  assert.ok(formations['4-2-3-1'] && formations['4-1-4-1'])
  for (const [name, roles] of Object.entries(formations)) {
    const xi = team(0, name)
    assert.equal(roles.length, 11)
    assert.equal(roles[0], 'GOL')
    assert.equal(formationOf(xi, catalog), name)
    assert.deepEqual(
      resolve(xi.lineup).map((p) => p.position),
      roles.map(rolePosition),
    )
    assert.equal(validTactics(resolve(xi.lineup), name), true)
    assert.deepEqual(arrange(clubs[0].players, name, xi.lineup), xi.lineup)
  }
  assert.equal(Object.keys(styles).length, 5)
})

test('escolhas do técnico, desfalques, deslocamentos, goleiro obrigatório e IDs duplicados', () => {
  const roster = clubs[0].players
  const xi = team(0)
  xi.lineup[2] = 'a7'
  assert.deepEqual(arrange(roster, '4-4-2', xi.lineup), xi.lineup)
  const short = roster.filter((p) => p.position !== 'DEF' || p.number <= 5)
  const forced = arrange(short, '4-4-2', xi.lineup)
  assert.ok(validTactics(resolve(forced), '4-4-2'))
  assert.equal(
    resolve(forced).filter((p, i) => p.position !== rolePosition(formations['4-4-2'][i])).length,
    1,
  )
  assert.deepEqual(
    arrange(
      roster.filter((p) => p.position !== 'GOL'),
      '4-4-2',
    ),
    [],
  )
  assert.deepEqual(arrange(roster, 'constructor'), [])
  assert.deepEqual(arrange(roster.slice(0, 10), '4-4-2'), [])
  assert.equal(validTactics(resolve(xi.lineup), '__proto__'), false)
  assert.equal(validTactics(resolve(xi.lineup.slice(1)), '4-4-2'), false)
  for (const id of ['a1', xi.lineup[2]]) {
    assert.equal(validTactics(resolve([xi.lineup[0], id, ...xi.lineup.slice(2)]), '4-4-2'), false)
  }
  const starters = resolve(xi.lineup)
  assert.equal(effectiveRating(starters[2], 'ZAG'), 82)
  assert.equal(effectiveRating(starters[2], 'VOL'), 76)
  assert.equal(effectiveRating(starters[2], 'CA'), 69)
  assert.equal(strength(xi, clubs), 82)
  const swapped = [...xi.lineup]
  ;[swapped[2], swapped[10]] = [swapped[10], swapped[2]]
  assert.ok(validTactics(resolve(swapped), '4-4-2'))
  assert.ok(strength({ ...xi, lineup: swapped }, clubs) < 82)
})

test('um sorteio por partida, titulares congelados e avanço somente no apito final', () => {
  const league = fixture()
  const repeat = structuredClone(league)
  finishRound(league, 1)
  assert.deepEqual(league, repeat)
  simulateRound(league, clubs, random(123))
  simulateRound(repeat, clubs, random(123))
  assert.deepEqual(league, repeat)
  simulateRound(league, clubs, () => {
    throw Error('Tentativa de sortear outro resultado')
  })
  assert.deepEqual(league, repeat)
  assert.equal(league.rounds[0].playedAt, undefined)
  assert.equal(league.rounds.length, 1)
  assert.ok(standings(league).every((row) => row.played === 0))
  const match = league.rounds[0].matches[0]
  league.teams[0].lineup[1] = 'a7'
  league.teams[0].style = 'attack'
  assert.equal(match.homeXI!.style, 'balanced')
  assert.deepEqual(match.homeXI!.lineup, repeat.teams[0].lineup)
  finishRound(league, 100)
  assert.equal(league.rounds[0].playedAt, 100)
  assert.ok(standings(league).every((row) => row.played === 1))
  assert.equal(league.rounds[1].stage, 'final')
  simulateRound(league, clubs, () => 0)
  const final = league.rounds[1].matches[0]
  assert.ok(final.penalties)
  assert.equal(league.champion, undefined)
  assert.equal(league.rounds[1].playedAt, undefined)
  finishRound(league, 200)
  assert.equal(league.champion, final.winner)
})

test('eventos dos dois tempos ordenados e compatíveis com placar, autores e assistências', () => {
  const rng = random(21)
  for (let i = 0; i < 82; i++) {
    const league = fixture(team(0, '4-2-3-1', 'press'), team(1, '5-3-2', 'counter'))
    simulateRound(league, clubs, i === 80 ? () => 0 : i === 81 ? () => 0.999999 : rng)
    const m = league.rounds[0].matches[0]
    assert.deepEqual(
      m.goals,
      m
        .events!.filter((e) => e.type === 'goal')
        .map(({ team, player, minute }) => ({ team, player, minute })),
    )
    assert.equal(m.goals!.filter((e) => e.team === m.home).length, m.hg)
    assert.equal(m.goals!.filter((e) => e.team === m.away).length, m.ag)
    const events = m.events!
    assert.ok(events[0].minute <= 45 && events.at(-1)!.minute > 45)
    assert.ok(events.length >= 40 && events.length <= 70)
    const kinds = new Set(events.map((e) => e.type))
    for (const type of [
      'chance',
      'corner',
      'cross',
      'longshot',
      'miss',
      'pass',
      'save',
      'shot',
      'tackle',
      'through',
    ] as const) {
      assert.ok(kinds.has(type), type)
    }
    let prev = 0
    for (const [i, e] of events.entries()) {
      assert.ok(Number.isInteger(e.minute) && e.minute > prev && e.minute <= 90)
      prev = e.minute
      const side = e.team === m.home ? m.homeXI! : m.awayXI!
      assert.ok(side.lineup.includes(e.player))
      const before = events[i - 1]
      const after = events[i + 1]
      if (!['tackle', 'miss', 'goal', 'save'].includes(e.type)) {
        assert.equal(after.minute, e.minute + 1)
        assert.notEqual(e.minute, 45)
      }
      if (['pass', 'through', 'cross'].includes(e.type)) {
        assert.ok(e.target && e.target !== e.player && side.lineup.includes(e.target))
        assert.equal(after.team, e.team)
        assert.equal(after.player, e.target)
      } else assert.equal(e.target, undefined)
      if (e.type === 'corner') {
        assert.equal(after.type, 'cross')
        assert.equal(after.player, e.player)
        assert.equal(after.team, e.team)
      }
      if (e.type === 'shot' || e.type === 'longshot') assert.ok(['miss', 'goal', 'save'].includes(after.type))
      if (e.type === 'goal' || e.type === 'miss' || e.type === 'save') {
        assert.ok(['shot', 'longshot'].includes(before.type))
        if (e.type === 'save') assert.notEqual(e.team, before.team)
        else {
          assert.equal(before.team, e.team)
          assert.equal(before.player, e.player)
        }
      }
      if (e.type === 'tackle') {
        assert.equal(before.type, 'chance')
        assert.notEqual(e.team, before.team)
      }
      if (e.type === 'save') assert.equal(e.player, side.lineup[0])
      if (e.assist) {
        assert.equal(e.type, 'goal')
        assert.ok(side.lineup.includes(e.assist) && e.player !== e.assist)
        assert.equal(events[i - 2].player, e.assist)
        assert.equal(events[i - 2].target, e.player)
      }
    }
  }
})

test('a sequência de toques preserva placares, autores e pênaltis da simulação anterior', () => {
  const rng = random(123)
  const results = Array.from({ length: 5 }, () => {
    const league = fixture(team(0), team(1), true)
    simulateRound(league, clubs, rng)
    const m = league.rounds[0].matches[0]
    return [m.hg, m.ag, m.penalties, m.goals!.map((g) => g.player)]
  })
  assert.deepEqual(results, [
    [1, 0, undefined, ['a9']],
    [1, 1, [2, 3], ['b11', 'a15']],
    [3, 2, undefined, ['a15', 'a8', 'b14', 'a10', 'b10']],
    [3, 0, undefined, ['a8', 'a8', 'a14']],
    [2, 1, undefined, ['b3', 'a9', 'a14']],
  ])
})

function sample(home: Team, away: Team, final = false, runs = 1000) {
  const game = fixture(home, away, final)
  let scored = 0
  let conceded = 0
  for (let i = 0; i < runs; i++) {
    const match: Match = { home: 'a', away: 'b' }
    game.rounds[0].matches = [match]
    simulateRound(game, clubs, random(Math.imul(i + 1, 2654435761)))
    scored += match.hg!
    conceded += match.ag!
  }
  return { scored: scored / runs, conceded: conceded / runs, margin: (scored - conceded) / runs }
}

test('mando moderado na liga e campo neutro na final com forças iguais', () => {
  const league = sample(team(0), team(1), false, 2400)
  const final = sample(team(0), team(1), true, 2400)
  assert.ok(league.margin > 0.08 && league.margin < 0.4)
  assert.ok(Math.abs(final.margin) < 0.11)
  assert.ok(final.scored > 1 && final.scored < 1.8)
})

test('estilos mudam risco, contra-ataque explora a pressão e jogadores deslocados perdem força', () => {
  const balanced = sample(team(0), team(1))
  const attack = sample(team(0, '4-4-2', 'attack'), team(1))
  const defense = sample(team(0, '4-4-2', 'defense'), team(1))
  assert.ok(attack.scored > balanced.scored && balanced.scored > defense.scored)
  assert.ok(attack.conceded > balanced.conceded && balanced.conceded > defense.conceded)
  const counter = team(0, '4-4-2', 'counter')
  assert.ok(
    sample(counter, team(1, '4-4-2', 'press')).margin > sample(counter, team(1, '4-4-2', 'defense')).margin,
  )
  const displaced = team(0)
  ;[displaced.lineup[2], displaced.lineup[9]] = [displaced.lineup[9], displaced.lineup[2]]
  assert.ok(sample(displaced, team(1)).margin < balanced.margin)
  assert.ok(sample(team(0, '3-4-3'), team(1)).scored > sample(team(0, '5-4-1'), team(1)).scored)
})
