import assert from 'node:assert/strict'
import test from 'node:test'
import catalog from '../data/clubs.json'
import { applyAction, createLeague, GameError } from '../lib/engine'
import { effectiveClubIds, lockedClubIds } from '../lib/formats'
import { visibleLeague } from '../lib/server'
import type { Action, Club, Create, League, User } from '../lib/types'

const clubs = catalog as Club[]
const all = clubs.map((club) => club.id)
const [home, away, reserve, other, excluded] = all
const pair = [home, away]
const four = [home, away, reserve, other]
const user = (id: string): User => ({
  id,
  name: id,
  email: id + '@example.com',
  admin: false,
  canCreate: id === 'dono',
})
const owner = user('dono')
const guest = user('visitante')
const partner = user('socio')
const lobby = (options: Partial<Create> = {}) =>
  createLeague(
    'liga',
    {
      type: 'create',
      name: 'Copa',
      format: 'points',
      clubId: home,
      budget: 150e6,
      windowHours: 1,
      ...options,
    },
    owner,
    clubs,
  )
const run = (league: League, action: Action, actor = owner) => applyAction(league, action, actor, clubs)
const edit = (allowedClubIds: string[]): Action => ({ type: 'edit', format: 'points', allowedClubIds })

test('a seleção exige clubes distintos do catálogo e o mínimo de cada formato', () => {
  const original = lobby()
  for (const invalid of [[], [home], [home, home], [home, 'desconhecido'], [home, 42], null, home]) {
    const ids = invalid as string[]
    assert.throws(() => lobby({ allowedClubIds: ids }), GameError)
    assert.throws(() => run(original, edit(ids)), GameError)
  }
  assert.throws(() => lobby({ allowedClubIds: pair, clubId: excluded }), GameError)
  assert.throws(() => lobby({ format: 'groups', allowedClubIds: four.slice(0, 3) }), GameError)
  const restricted = lobby({ format: 'groups', allowedClubIds: four })
  assert.deepEqual(visibleLeague(restricted, guest).allowedClubIds, four)
  assert.deepEqual(
    restricted.teams.map((t) => t.clubId),
    [home],
  )
})

test('a mesma restrição vale para entrada, troca de clube e inclusão manual', () => {
  const league = lobby({ allowedClubIds: four })
  const add = (clubId: string): Action => ({ type: 'addParticipant', manager: guest, clubId })
  assert.throws(() => run(league, { type: 'join', clubId: excluded }, guest), GameError)
  assert.throws(() => run(league, { type: 'switch', clubId: excluded }), GameError)
  assert.throws(() => run(league, add(excluded)), GameError)
  const joined = run(league, { type: 'join', clubId: away }, guest)
  const switched = run(joined, { type: 'switch', clubId: reserve }, guest)
  assert.deepEqual(
    switched.teams.map((t) => t.clubId),
    [home, reserve],
  )
  assert.equal(run(league, add(away)).teams[1].clubId, away)
})

test('só os donos editam a lista e os clubes ocupados ficam protegidos antes e depois do sorteio', () => {
  const joined = run(lobby(), { type: 'join', clubId: away }, guest)
  const shared = run(joined, { type: 'addOwner', manager: partner })
  assert.throws(() => run(shared, edit(pair), guest), GameError)
  assert.throws(() => run(shared, edit([home, reserve])), GameError)
  const limited = run(shared, edit(pair), partner)
  assert.deepEqual(limited.allowedClubIds, pair)
  assert.throws(() => run(limited, { type: 'edit', format: 'groups' }), GameError)
  const expanded = run(limited, { type: 'edit', format: 'groups', allowedClubIds: four })
  assert.deepEqual(expanded.allowedClubIds, four)
  const started = run(limited, { type: 'start' })
  assert.throws(() => run(started, edit(all), guest), GameError)
  assert.throws(() => run(started, edit([home, reserve])), GameError)
  const filled = run(started, edit(all), partner)
  assert.equal(filled.teams.length, all.length)
  assert.deepEqual(filled.teams.slice(0, 2), started.teams)
  assert.ok(filled.teams.slice(2).every((team) => team.ai && team.cash === started.budget))
  assert.equal(filled.deadline, started.deadline)
  assert.equal(filled.allowedClubIds, undefined)
  assert.throws(() => run(filled, { type: 'join', clubId: reserve }, partner), GameError)
  const updated = run(started, { type: 'edit', format: 'points', winPrize: 8e6 })
  assert.deepEqual(updated.allowedClubIds, pair)
  assert.equal(updated.winPrize, 8e6)
})

test('trocar formato e clubes refaz o calendário uma vez, sem reabrir o mercado nem alterar os demais clubes', () => {
  const drawn = run(lobby({ allowedClubIds: four }), { type: 'start' })
  const paused = run(drawn, { type: 'closeMarket' })
  let calls = 0
  const next = [home, away, reserve, excluded]
  const changed = applyAction(
    paused,
    { type: 'edit', format: 'groups', allowedClubIds: next },
    owner,
    clubs,
    Date.now(),
    () => {
      calls++
      return 0.5
    },
  )
  assert.equal(calls, next.length - 1)
  assert.equal(changed.deadline, null)
  assert.equal(changed.status, 'closed')
  assert.deepEqual(changed.teams.slice(0, 3), drawn.teams.slice(0, 3))
  assert.deepEqual(new Set(changed.groups!.flat()), new Set(next))
  assert.deepEqual(
    new Set(changed.rounds.flatMap((r) => r.matches.flatMap((m) => [m.home, m.away]))),
    new Set(next),
  )
  assert.throws(() => run(changed, { type: 'edit', format: 'groups', allowedClubIds: pair }), GameError)
  const same = applyAction(
    changed,
    { type: 'edit', format: 'groups', allowedClubIds: [...next].reverse() },
    owner,
    clubs,
    Date.now(),
    () => assert.fail('A ordem da seleção não deve gerar novo sorteio.'),
  )
  assert.deepEqual(same.rounds, changed.rounds)
  const live = run(changed, { type: 'startGames' })
  assert.throws(() => run(live, edit(all)), GameError)
})

test('a liga antiga começa com os inscritos e só adiciona os clubes escolhidos na edição', () => {
  const waiting = run(lobby(), { type: 'join', clubId: away }, guest)
  assert.deepEqual(effectiveClubIds(waiting, clubs), all)
  const drawn = run(waiting, { type: 'start' })
  assert.deepEqual(effectiveClubIds(drawn, clubs), pair)
  const updated = run(drawn, { type: 'edit', format: 'points', winPrize: 8e6 })
  assert.deepEqual(updated.teams, drawn.teams)
  assert.deepEqual(updated.rounds, drawn.rounds)
  const larger = run(updated, edit(four))
  assert.deepEqual(effectiveClubIds(larger, clubs), four)
  assert.ok(larger.fillAI)
  assert.equal(larger.teams.filter((team) => team.ai).length, 2)
  const smaller = run(larger, edit(pair))
  assert.deepEqual(smaller.teams, drawn.teams)
  assert.equal(smaller.rounds.length, 2)
  assert.equal(smaller.deadline, drawn.deadline)
})

test('a proteção é por clube e considera negociações, amistosos, saldo e elenco mesmo sem treinador', () => {
  const entrants = all.slice(0, 10)
  const [a, b, c, d, e, f, g, h, i, j] = entrants
  const drawn = run(lobby({ allowedClubIds: entrants }), { type: 'start' })
  drawn.offers = [
    {
      id: 'pendente',
      from: a,
      to: b,
      give: [],
      want: [drawn.teams[1].players[0]],
      money: 1e6,
      createdAt: 1,
      status: 'pending',
    },
    {
      id: 'aceita',
      from: c,
      to: a,
      give: [],
      want: [drawn.teams[2].players[0]],
      money: 1e6,
      createdAt: 1,
      status: 'accepted',
    },
    {
      id: 'recusada',
      from: a,
      to: j,
      give: [],
      want: [drawn.teams[9].players[0]],
      money: 1e6,
      createdAt: 1,
      status: 'declined',
    },
  ]
  drawn.duels = [
    { id: 'em-jogo', home: a, away: d, ai: true, status: 'playing', expiresAt: 1 },
    { id: 'pago', home: e, away: f, ai: false, status: 'finished', expiresAt: 1, credits: [5e6, 0] },
    { id: 'convite', home: a, away: g, ai: false, status: 'pending', expiresAt: 1 },
  ]
  drawn.teams[7].cash += 1e6
  drawn.teams[8].players.pop()
  drawn.teams[9].players.reverse()
  const protectedIds = [a, b, c, d, e, f, g, h, i]
  assert.deepEqual(lockedClubIds(drawn, clubs), new Set(protectedIds))
  for (const id of protectedIds) {
    assert.throws(() => run(drawn, edit(entrants.filter((club) => club !== id))), GameError)
  }
  const next = run(drawn, edit(protectedIds))
  assert.deepEqual(next.teams, drawn.teams.slice(0, -1))
  assert.deepEqual(next.offers, drawn.offers)
  assert.deepEqual(next.duels, drawn.duels)
  assert.equal(next.deadline, drawn.deadline)
})

test('selecionar todos restaura o catálogo inteiro, como nas ligas sem restrição', () => {
  const restored = run(lobby({ allowedClubIds: pair }), edit(all))
  for (const league of [lobby(), lobby({ allowedClubIds: all }), restored]) {
    for (const clubId of all.slice(1)) {
      const joined = run(league, { type: 'join', clubId }, guest)
      assert.equal(joined.teams[1].clubId, clubId)
    }
  }
})
