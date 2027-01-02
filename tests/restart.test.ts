import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'
import { MongoClient } from 'mongodb'
import data from '../data/clubs.json'
import { Store } from '../lib/db'
import { applyAction, createLeague } from '../lib/engine'
import { takeField } from '../lib/play-room'
import { visibleLeague } from '../lib/server'
import type { Action, Club, League, User } from '../lib/types'

const clubs = data as Club[]
const [home, away, vacant, fourth] = clubs
const ids = clubs.slice(0, 4).map((c) => c.id)
const now = 1_870_000_000_000
const user = (id: string): User => ({
  id,
  name: id,
  email: id + '@example.com',
  admin: false,
  canCreate: id === 'dono',
})
const owner = user('dono'),
  partner = user('parceiro'),
  rival = user('oponente')
const run = (league: League, action: Action, actor = owner) =>
  applyAction(league, action, actor, clubs, now, () => 0.42)
const reset = (league: League, actor = owner) =>
  run(league, { type: 'restart', version: league.version }, actor)
const begin = (league: League) => run(league, { type: 'start' })
function lobby(format: 'points' | 'groups' = 'groups') {
  let l = createLeague(
    'convite',
    {
      type: 'create',
      name: 'Copa local',
      format,
      allowedClubIds: ids,
      clubId: home.id,
      budget: 500e6,
      windowHours: 8,
      bidMinutes: 3,
      winPrize: 6e6,
      drawPrize: 3e6,
    },
    owner,
    clubs,
    now,
  )
  l = run(l, { type: 'join', clubId: away.id }, rival)
  return run(l, { type: 'addOwner', manager: partner })
}

test('reiniciar exige dono, campeonato iniciado e a versão que o dono confirmou', () => {
  const preparation = lobby()
  assert.throws(() => reset(preparation), { status: 409 })
  const l = begin(preparation)
  assert.throws(() => reset(l, rival), { status: 403 })
  assert.throws(() => reset(l, { ...rival, admin: true }), { status: 403 })
  const later = run(l, { type: 'closeMarket' })
  assert.throws(() => run(later, { type: 'restart', version: l.version }), { status: 409 })
  const fresh = reset(later)
  assert.equal(fresh.status, 'lobby')
  assert.equal(fresh.version, later.version + 1)
  assert.throws(() => reset(fresh), { status: 409 })
})

test('codono reinicia sem transferências, partidas, prêmios ou convites de amistoso da edição anterior', () => {
  const preparation = lobby()
  let l = begin(preparation)
  l = run(l, { type: 'addParticipant', manager: user('removido'), clubId: fourth.id })
  l = run(l, { type: 'removeParticipant', userId: 'removido' })
  const star = vacant.players.find((p) => p.position === 'ATA' && p.value > 0)!
  l = run(l, { type: 'offer', to: vacant.id, direct: true, want: [star.id], give: [], money: star.value })
  assert.equal(l.offers[0].status, 'accepted')
  l = run(l, { type: 'challenge', clubId: away.id })
  l = run(l, { type: 'endStage', scope: 'stage', round: 1, version: l.version, after: 'wait' })
  assert.ok(l.rounds.some((r) => r.prizes?.length))
  const before = structuredClone(l)
  const fresh = reset(l, partner)
  assert.deepEqual(l, before)
  assert.equal(fresh.season, 2)
  assert.deepEqual(fresh.teams, preparation.teams)
  for (const k of [
    'id',
    'name',
    'ownerId',
    'coOwners',
    'removedManagerIds',
    'allowedClubIds',
    'budget',
    'windowHours',
    'bidMinutes',
    'createdAt',
    'format',
  ] as const)
    assert.deepEqual(fresh[k], l[k])
  for (const k of [
    'groups',
    'duels',
    'duelDueAt',
    'duelRooms',
    'plays',
    'stageEnd',
    'live',
    'champion',
  ] as const)
    assert.equal(fresh[k], undefined)
  assert.equal(fresh.deadline, null)
  assert.deepEqual(fresh.rounds, [])
  assert.deepEqual(fresh.offers, [])
  assert.throws(() => run(fresh, { type: 'join', clubId: fourth.id }, user('removido')), { status: 403 })
  const season = begin(fresh)
  assert.equal(season.teams.length, 4)
  assert.equal(season.teams.filter((t) => t.ai).length, 2)
  assert.ok(season.teams.every((t) => t.cash === l.budget))
  assert.ok(season.teams.find((t) => t.clubId === vacant.id)!.players.includes(star.id))
  assert.ok(season.rounds.every((r) => !r.playedAt && !r.prizes))
})

test('a liga encerrada mantém os prêmios configurados e libera uma nova disputa', () => {
  const l = begin(lobby('points'))
  const final = run(l, { type: 'endStage', scope: 'stage', round: 1, version: l.version, after: 'wait' })
  assert.equal(final.status, 'finished')
  assert.ok(final.champion)
  const fresh = reset(final)
  assert.equal(fresh.champion, undefined)
  assert.equal(fresh.winPrize, 6e6)
  assert.equal(fresh.drawPrize, 3e6)
  assert.equal(fresh.status, 'lobby')
  assert.equal(begin(fresh).status, 'open')
})

test('links antigos de ofertas e convites não atingem a edição nova', () => {
  const auction: Action = {
    type: 'offer',
    to: away.id,
    want: [away.players.find((p) => p.position === 'MEI')!.id],
    give: [],
    money: 40e6,
  }
  const transact = (l: League) => run(run(l, auction), { type: 'challenge', clubId: away.id })
  const first = transact(begin(lobby()))
  const next = transact(begin(reset(first)))
  assert.notEqual(first.offers[0].id, next.offers[0].id)
  assert.notEqual(first.duels![0].id, next.duels![0].id)
  assert.throws(() => run(next, { type: 'cancel', offerId: first.offers[0].id }), { status: 409 })
  assert.throws(() => run(next, { type: 'acceptChallenge', duelId: first.duels![0].id }, rival), {
    status: 409,
  })
  assert.equal(reset(next).season, 3)
})

test('uma simulação pode recomeçar, mas partidas jogadas e amistosos ativos ficam protegidos', () => {
  const start = begin(lobby())
  const live = run(start, { type: 'startGames' })
  assert.equal(reset(live).live, undefined)
  const match = live.rounds[0].matches[0]
  live.plays = { [match.home]: takeField(match, new Map(), 217, 0) }
  const invited = run(start, { type: 'challenge', clubId: away.id })
  const playing = run(invited, { type: 'acceptChallenge', duelId: invited.duels![0].id }, rival)
  for (const l of [live, playing, run(start, { type: 'playAI', clubId: vacant.id })]) {
    assert.throws(() => reset(l), { status: 409 })
    assert.equal(visibleLeague(l, partner, now).restartBlocked, true)
    assert.equal(visibleLeague(l, rival, now).restartBlocked, undefined)
  }
  assert.deepEqual(visibleLeague(playing, partner, now).duels, [])
})

test('temporada legada usa os clubes sorteados sem acrescentar o restante do catálogo', () => {
  const old = begin({ ...lobby('points'), fillAI: undefined, allowedClubIds: undefined })
  const fresh = reset(old)
  assert.deepEqual(fresh.allowedClubIds, [home.id, away.id])
  assert.equal(begin(fresh).teams.length, 2)
})

const uri = process.env.ARENA_TEST_MONGODB_URI
test(
  'MongoDB • a reinicialização mantém as revisões e rejeita uma escrita concorrente',
  { skip: !uri },
  async (t) => {
    const client = new MongoClient(uri!)
    const db = client.db('arena_test_' + randomUUID().replaceAll('-', ''))
    const store = new Store(db, true)
    t.after(async () => {
      try {
        if (/^arena_test_[a-f0-9]{32}$/.test(db.databaseName)) await db.dropDatabase()
      } finally {
        await client.close()
      }
    })
    const l = begin(lobby())
    assert.ok(await store.add(l))
    const stale = reset(l)
    const updated = run(l, { type: 'closeMarket' })
    assert.ok(await store.replace(l.version, updated))
    assert.equal(await store.replace(l.version, stale), false)
    const fresh = reset(updated)
    assert.ok(await store.replace(updated.version, fresh))
    const reloaded = (await store.get(l.id))!
    assert.equal(reloaded.status, 'lobby')
    assert.ok(await store.replace(reloaded.version, begin(reloaded)))
    const active = (await store.get(l.id))!
    await db
      .collection<{ _id: string; playRevision: number }>('demo_leagues')
      .updateOne({ _id: l.id }, { $inc: { playRevision: 1 } })
    assert.equal(await store.replace(active.version, reset(active)), false)
    const latest = (await store.get(l.id))!
    assert.ok(await store.replace(latest.version, reset(latest)))
    assert.equal((await store.get(l.id))!.playRevision, 1)
  },
)
