import assert from 'node:assert/strict'
import test from 'node:test'
import catalog from '../data/clubs.json'
import { applyAction, createLeague, GameError } from '../lib/engine'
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

test('só os donos editam a lista, sem retirar clubes ocupados nem alterar a lista após o sorteio', () => {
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
  assert.throws(() => run(started, edit(all)), GameError)
  const updated = run(started, { type: 'edit', format: 'points', winPrize: 8e6 })
  assert.deepEqual(updated.allowedClubIds, pair)
  assert.equal(updated.winPrize, 8e6)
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
