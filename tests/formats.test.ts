import test from 'node:test'
import assert from 'node:assert/strict'
import catalog from '../data/clubs.json'
import { applyAction, createLeague, GameError, ROUND_MS, standings, tick } from '../lib/engine'
import { DEFAULT_DRAW_PRIZE, DEFAULT_WIN_PRIZE } from '../lib/formats'
import { visibleLeague } from '../lib/server'
import type { Action, Club, Create, League, LeagueFormat, User } from '../lib/types'

const clubs = catalog as Club[]
const startTime = 1_800_000_000_000
const afterSeason = startTime + 100 * 3_600_000
const config: Create = {
  type: 'create',
  name: 'Torneio',
  budget: 150e6,
  windowHours: 1,
  clubId: clubs[0].id,
}
const manager = (n: number): User => ({
  id: 'm' + n,
  name: 'Técnico ' + n,
  email: n + '@example.com',
  admin: false,
  canCreate: n === 0,
})
const random = () => 0.5
const run = (league: League, action: Action, n = 0, at = startTime) =>
  applyAction(league, action, manager(n), clubs, at, random)
function lobby(size: number, format?: LeagueFormat) {
  let league = createLeague('test', { ...config, format }, manager(0), clubs, startTime)
  for (let n = 1; n < size; n++) league = run(league, { type: 'join', clubId: clubs[n].id }, n)
  return league
}
const start = (size: number, format?: LeagueFormat) => run(lobby(size, format), { type: 'start' })
const cash = (league: League, id: string) => league.teams.find((team) => team.clubId === id)!.cash
const total = (league: League, id: string) =>
  league.rounds.flatMap((r) => r.prizes ?? []).reduce((sum, p) => sum + (p.clubId === id ? p.amount : 0), 0)

test('somente o organizador edita o formato antes de começar a primeira rodada', () => {
  const initial = lobby(8)
  const edit = { type: 'edit', format: 'points', winPrize: 9e6, drawPrize: 3e6 } as const
  assert.throws(() => run(initial, edit, 1), GameError)
  const lobbyEdit = run(initial, edit)
  assert.equal(lobbyEdit.format, 'points')
  assert.equal(lobbyEdit.winPrize, edit.winPrize)
  assert.equal(lobbyEdit.drawPrize, edit.drawPrize)
  assert.deepEqual(lobbyEdit.rounds, [])
  const market = run(lobbyEdit, { type: 'start' })
  assert.equal(market.rounds.length, 14)
  const change = run(market, { type: 'edit', format: 'groups' })
  assert.equal(change.groups?.length, 2)
  assert.equal(change.rounds.length, 6)
  assert.equal(change.deadline, market.deadline)
  assert.deepEqual(change.teams, market.teams)
  const live = run(change, { type: 'close' })
  assert.throws(() => run(live, edit), GameError)
  const opened = tick(live, clubs, startTime + 2 * ROUND_MS, random)
  assert.equal(opened.status, 'open')
  assert.throws(() => run(opened, edit, 0, startTime + 2 * ROUND_MS), GameError)
  assert.throws(() => run(tick(opened, clubs, afterSeason, random), edit), GameError)
})

test('criação e edição recusam formato inválido e prêmios fora dos limites', () => {
  const initial = lobby(4, 'points')
  assert.equal(initial.winPrize, DEFAULT_WIN_PRIZE)
  assert.equal(initial.drawPrize, DEFAULT_DRAW_PRIZE)
  assert.ok(DEFAULT_WIN_PRIZE > DEFAULT_DRAW_PRIZE && DEFAULT_DRAW_PRIZE > 0)
  const invalid = [
    { format: 'outro' },
    { format: 'points', winPrize: 1e6, drawPrize: 1e6 },
    { format: 'points', winPrize: 2e6, drawPrize: 3e6 },
    { format: 'points', winPrize: 4e6, drawPrize: 0 },
    { format: 'points', winPrize: '5000000', drawPrize: 1e6 },
    { format: 'points', winPrize: 1_000_000_001, drawPrize: 1e6 },
    { format: 'points', winPrize: 5e6, drawPrize: 2_000_000.5 },
  ]
  for (const fields of invalid) {
    assert.throws(() => createLeague('id', { ...config, ...fields } as Create, manager(0), clubs), GameError)
    assert.throws(() => run(initial, { type: 'edit', ...fields } as Action), GameError)
  }
  assert.throws(() => start(3, 'groups'), GameError)
  assert.throws(() => run(start(2, 'points'), { type: 'edit', format: 'groups' }), GameError)
})

test('pontos corridos premiam vitória e empate somente no apito final, sem duplicar créditos', () => {
  const edit = { type: 'edit', format: 'points', winPrize: 7e6, drawPrize: 3e6 } as const
  const live = run(run(start(4, 'points'), edit), { type: 'close' })
  const [won, tied] = live.rounds[0].matches
  Object.assign(won, { hg: 0, ag: 1 })
  Object.assign(tied, { hg: 2, ag: 2 })
  const whistle = startTime + ROUND_MS
  const before = visibleLeague(tick(live, clubs, whistle - 1), null, whistle - 1)
  assert.ok(before.teams.every((t) => t.cash === config.budget))
  assert.equal(before.rounds[0].prizes, undefined)
  const after = tick(live, clubs, whistle, random)
  assert.equal(cash(after, won.home), config.budget)
  assert.equal(cash(after, won.away), config.budget + edit.winPrize)
  for (const id of [tied.home, tied.away]) assert.equal(cash(after, id), config.budget + edit.drawPrize)
  assert.equal(after.rounds[0].prizes?.length, 3)
  assert.equal(tick(after, clubs, whistle), after)
  const finished = tick(after, clubs, afterSeason, random)
  const table = standings(finished)
  assert.equal(finished.champion, table[0].clubId)
  for (const row of table) {
    const earnings = edit.winPrize * row.wins + edit.drawPrize * row.draws
    assert.equal(cash(finished, row.clubId), config.budget + earnings)
    assert.equal(total(finished, row.clubId), earnings)
  }
})

// Cada par ordenado ocorre uma vez, sem dois jogos do mesmo clube na mesma rodada.
function checkFixtures(league: League, pools: string[][]) {
  const expected = pools.flatMap((pool) =>
    pool.flatMap((a) => pool.filter((b) => a !== b).map((b) => a + '/' + b)),
  )
  const actual = []
  for (const round of league.rounds.filter((r) => r.stage === 'league')) {
    const ids = round.matches.flatMap((m) => [m.home, m.away])
    assert.equal(new Set(ids).size, ids.length)
    for (const m of round.matches) actual.push(m.home + '/' + m.away)
  }
  assert.deepEqual(actual.sort(), expected.sort())
}

test('pontos corridos cobrem turno e returno completos, folgas e título sem mata-mata', () => {
  for (const n of [2, 3, 7, 16, 32]) {
    const league = tick(start(n, 'points'), clubs, afterSeason, random)
    checkFixtures(league, [league.teams.map((t) => t.clubId)])
    assert.equal(league.status, 'finished')
    assert.equal(league.deadline, null)
    assert.ok(league.rounds.every((r) => r.stage === 'league' && r.playedAt))
    const ranking = standings(league)
    assert.ok(ranking.every((r) => r.played === (n - 1) * 2))
    assert.equal(league.champion, ranking[0].clubId)
  }
})

test('campeonatos sem formato mantêm regulamento e caixa da versão anterior', () => {
  const legacy = start(8)
  assert.equal(legacy.rounds.length, 8)
  const league = tick(legacy, clubs, afterSeason, random)
  assert.equal(league.rounds.at(-1)?.stage, 'final')
  assert.ok(league.teams.every((t) => t.cash === config.budget && total(league, t.clubId) === 0))
})

test('de 4 a 32 clubes só os dois primeiros de cada grupo disputam o mata-mata', () => {
  for (let n = 4; n <= 32; n++) {
    const league = tick(start(n, 'groups'), clubs, afterSeason, random)
    const groups = league.groups!
    const sizes = groups.map((g) => g.length)
    assert.deepEqual(groups.flat().sort(), league.teams.map((team) => team.clubId).sort())
    assert.ok(sizes.every((length) => length >= 2 && length <= 4))
    assert.ok(Math.max(...sizes) - Math.min(...sizes) <= 1)
    checkFixtures(league, groups)
    const rank = standings(league).map((r) => r.clubId)
    const ordered = groups.map((group) => rank.filter((id) => group.includes(id)))
    const qualified = new Set(ordered.flatMap((group) => group.slice(0, 2)))
    assert.equal(qualified.size, 2 * groups.length)
    const bracket = league.rounds.filter((r) => r.stage !== 'league')
    const entrants = bracket.flatMap((r) => r.matches.flatMap((m) => [m.home, m.away]))
    assert.deepEqual(new Set(entrants), qualified, n + ' clubes')
    const [firstStage, firstPrize] =
      groups.length === 1
        ? ['Final', 50e6]
        : groups.length === 2
          ? ['Semifinal', 40e6]
          : groups.length <= 4
            ? ['Quartas de final', 25e6]
            : ['Oitavas de final', 20e6]
    assert.equal(bracket[0].label, firstStage + (groups.length === 1 ? '' : ' · Ida'))
    const groupEnd = league.rounds.findLast((r) => r.stage === 'league')!
    const rewards = groupEnd.prizes ?? []
    assert.equal(rewards.length, n + qualified.size)
    for (const group of ordered) {
      group.forEach((id, place) => {
        const groupBonus = [25e6, 20e6, 15e6, 10e6][place]
        const prizes = rewards.filter((p) => p.clubId === id)
        assert.equal(prizes[0].amount, groupBonus)
        if (place < 2) {
          assert.deepEqual(prizes[1], { clubId: id, amount: firstPrize, reason: firstStage })
        } else {
          assert.equal(total(league, id), groupBonus)
          assert.equal(cash(league, id), config.budget + groupBonus)
        }
      })
    }
    const final = league.rounds.at(-1)!
    assert.equal(league.status, 'finished')
    assert.equal(final.stage, 'final')
    assert.equal(final.matches.length, 1)
    assert.ok(league.champion)
    assert.equal(league.champion, final.matches[0].winner)
    for (const team of league.teams) assert.equal(team.cash, config.budget + total(league, team.clubId))
  }
})

test('prêmios de grupo, avanço e decisão entram uma vez por fase e por clube', () => {
  const opened = start(32, 'groups')
  assert.equal(opened.groups!.length, 8)
  assert.ok(opened.groups!.every((group) => group.length === 4))
  const finish = tick(opened, clubs, afterSeason, random)
  const rank = standings(finish).map((r) => r.clubId)
  const places = new Map<string, number>()
  const expected = new Map<string, number>()
  const groupRounds = finish.rounds.filter((r) => r.stage === 'league')
  assert.ok(groupRounds.slice(0, -1).every((r) => !r.prizes?.length))
  const groupEnd = groupRounds.at(-1)!
  const before = tick(opened, clubs, groupEnd.playedAt! - 1, random)
  assert.ok(before.teams.every((t) => t.cash === config.budget))
  const qualified = tick(before, clubs, groupEnd.playedAt!, random)
  for (const group of finish.groups!) {
    const ordered = rank.filter((id) => group.includes(id))
    ordered.forEach((id, i) => {
      places.set(id, i)
      const prize = [25e6, 20e6, 15e6, 10e6][i] + (i < 2 ? 20e6 : 0)
      expected.set(id, prize)
      assert.equal(cash(qualified, id), config.budget + prize)
    })
  }
  const rounds = finish.rounds.filter((r) => r.stage === 'knockout')
  assert.deepEqual(
    rounds.map((r) => r.matches.length),
    [8, 8, 4, 4, 2, 2],
  )
  for (const [i, bonus] of [25e6, 40e6, 50e6].entries()) {
    const firstLeg = rounds[2 * i]
    const secondLeg = rounds[2 * i + 1]
    assert.ok(!firstLeg.prizes?.length)
    for (const { home, away, winner } of secondLeg.matches) {
      assert.ok(firstLeg.matches.some((m) => m.home === away && m.away === home))
      if (i === 0) {
        assert.equal(places.get(home), 0)
        assert.equal(places.get(away), 1)
        assert.ok(!finish.groups!.some((g) => g.includes(home) && g.includes(away)))
      }
      assert.ok(winner)
      expected.set(winner, expected.get(winner)! + bonus)
    }
  }
  const final = finish.rounds.at(-1)!.matches[0]
  for (const id of [final.home, final.away]) {
    expected.set(id, expected.get(id)! + (id === finish.champion ? 100e6 : 65e6))
  }
  for (const [id, amount] of expected) {
    assert.equal(total(finish, id), amount)
    assert.equal(cash(finish, id), config.budget + amount)
  }
  assert.equal(tick(finish, clubs, afterSeason + 1), finish)
})

test('com três grupos, os dois melhores líderes por partida vão direto à semifinal', () => {
  const opened = start(10, 'groups')
  const [a, b, c] = opened.groups!
  // O líder de A soma 14 em 6 jogos. Os de B e C somam 12 em 4 jogos cada.
  for (const round of opened.rounds) {
    for (const m of round.matches) {
      const group = opened.groups!.find((g) => g.includes(m.home))!
      const h = group.indexOf(m.home)
      const v = group.indexOf(m.away)
      const draw = group === a && Math.min(h, v) === 0 && Math.max(h, v) === 3
      m.hg = !draw && h < v ? 1 : 0
      m.ag = !draw && v < h ? 1 : 0
    }
  }
  const league = tick(opened, clubs, afterSeason, random)
  const [first, second, semis] = league.rounds.filter((r) => r.stage === 'knockout')
  assert.equal(first.matches.length, 2)
  const playing = new Set(first.matches.flatMap((m) => [m.home, m.away]))
  assert.deepEqual(playing, new Set([a[0], a[1], b[1], c[1]]))
  const semifinalists = new Set(semis.matches.flatMap((m) => [m.home, m.away]))
  assert.deepEqual(semifinalists, new Set([b[0], c[0], ...second.matches.map((m) => m.winner)]))
  const throughQuarters = { ...league, rounds: league.rounds.slice(0, second.number) }
  for (const id of [b[0], c[0]]) assert.equal(total(throughQuarters, id), 25e6 + 25e6 + 40e6)
})

test('mata-mata já sorteado pela regra antiga mantém os classificados e os prêmios pagos', () => {
  const opened = start(4, 'groups')
  const lastGroup = tick(opened, clubs, afterSeason, random).rounds.findLast((r) => r.stage === 'league')!
  const legacy = tick(opened, clubs, lastGroup.playedAt!, random)
  const [a, b, c, d] = standings(legacy).map((r) => r.clubId)
  // Reproduz uma liga salva em que os quatro já receberam o prêmio da semifinal.
  const round = legacy.rounds.findLast((r) => r.stage === 'league')!
  round.prizes = round.prizes!.filter((p) => p.reason.includes('do grupo'))
  for (const team of legacy.teams) {
    round.prizes.push({ clubId: team.clubId, amount: 40e6, reason: 'Semifinal' })
    team.cash = config.budget + round.prizes.find((p) => p.clubId === team.clubId)!.amount + 40e6
  }
  legacy.rounds = legacy.rounds.filter((r) => r.stage === 'league')
  const ties = [
    { home: d, away: a },
    { home: c, away: b },
  ]
  legacy.rounds.push(
    {
      number: round.number + 1,
      stage: 'knockout',
      label: 'Semifinal · Ida',
      matches: ties.map((m) => ({ ...m, hg: 1, ag: 0 })),
    },
    {
      number: round.number + 2,
      stage: 'knockout',
      label: 'Semifinal · Volta',
      matches: ties.map(({ home, away }) => ({ home: away, away: home, hg: 0, ag: 1, winner: home })),
    },
  )
  const finished = tick(legacy, clubs, afterSeason, random)
  const final = finished.rounds.at(-1)!
  assert.equal(final.stage, 'final')
  assert.deepEqual(new Set([final.matches[0].home, final.matches[0].away]), new Set([c, d]))
  assert.deepEqual(finished.rounds.slice(0, round.number), legacy.rounds.slice(0, round.number))
  for (const [id, groupPrize] of [
    [c, 15e6],
    [d, 10e6],
  ] as const) {
    assert.equal(total(finished, id), groupPrize + 40e6 + 50e6 + (id === finished.champion ? 100e6 : 65e6))
  }
})
