import assert from 'node:assert/strict'
import test from 'node:test'
import catalog from '../data/clubs.json'
import { demoProfile } from '../lib/auth'
import { applyAction, createLeague, GameError, ROUND_MS, tick } from '../lib/engine'
import { showcase } from '../lib/server'
import type { Action, Club, League } from '../lib/types'

const now = 1_800_000_000_000
const hour = 3_600_000
const clubs = catalog as Club[]
const owner = demoProfile('demo-marco')!
const guest = demoProfile('demo-ana')!
const random = () => 0.5
const run = (league: League, action: Action, at = now, user = owner) =>
  applyAction(league, action, user, clubs, at, random)
const pause = { type: 'closeMarket' } as const
const play = { type: 'startGames' } as const
const reopen = { type: 'reopen' } as const
const lineup = (l: League) => ({ type: 'lineup', players: l.teams[0].lineup }) as const

function lobby(size: number) {
  let l = createLeague(
    'mercado',
    {
      type: 'create',
      name: 'Liga',
      format: 'points',
      budget: 100e6,
      windowHours: 1,
      clubId: clubs[0].id,
    },
    owner,
    clubs,
    now,
  )
  for (let i = 1; i < size; i++) {
    l = run(l, { type: 'join', clubId: clubs[i].id }, now, { ...guest, id: 'u' + i })
  }
  return l
}

test('fechar manualmente expira propostas e aguarda o dono, mesmo após o prazo original', () => {
  const open = showcase(now)
  assert.equal(open.offers[0].status, 'pending')
  const closed = run(open, pause)
  assert.equal(closed.status, 'closed')
  assert.equal(closed.deadline, null)
  assert.equal(closed.live, undefined)
  assert.deepEqual(closed.rounds, open.rounds)
  assert.equal(closed.offers[0].status, 'expired')
  assert.equal(open.offers[0].status, 'pending')
  const later = open.deadline! + 100 * hour
  assert.equal(tick(closed, clubs, later), closed)
  assert.throws(() => run(closed, pause), GameError)
  assert.throws(() => run(closed, lineup(closed)), GameError)
  assert.throws(() => run(closed, { type: 'edit', format: 'points' }), GameError)
  const fresh = run(closed, reopen, later)
  assert.equal(fresh.status, 'open')
  assert.equal(fresh.deadline, later + open.windowHours * hour)
  assert.equal(fresh.offers[0].status, 'expired')
  assert.deepEqual(fresh.rounds, open.rounds)
  assert.throws(() => run(fresh, reopen, later), GameError)
  assert.equal(tick(fresh, clubs, fresh.deadline! - 1), fresh)
  assert.equal(tick(fresh, clubs, fresh.deadline!, random).live?.startsAt, fresh.deadline)
})

test('apenas o dono controla o mercado e o início dos jogos nas fases permitidas', () => {
  const open = showcase(now)
  const closed = run(open, pause)
  for (const action of [pause, play]) {
    assert.throws(() => run(open, action, now, guest), { name: 'GameError', status: 403 })
  }
  for (const action of [reopen, play]) {
    assert.throws(() => run(closed, action, now, guest), { name: 'GameError', status: 403 })
  }
  const entry = lobby(2)
  const live = run(run(entry, { type: 'start' }), play)
  const end = tick(live, clubs, now + 2 * ROUND_MS, random)
  assert.equal(end.status, 'finished')
  assert.equal(end.deadline, null)
  assert.ok(end.champion)
  for (const league of [entry, live, end]) {
    for (const action of [pause, play, reopen]) assert.throws(() => run(league, action), GameError)
  }
})

test('iniciar com a janela aberta mantém o atalho antigo e encerra os lances pendentes', () => {
  const open = showcase(now)
  const live = run(open, play)
  assert.deepEqual(live, run(open, { type: 'close' }))
  assert.equal(live.offers[0].status, 'expired')
  assert.equal(live.live?.startsAt, now)
  assert.equal(live.status, 'closed')
})

test('a pausa anterior à estreia permite trocar o formato e iniciar duas rodadas sem reabrir', () => {
  const open = run(lobby(6), { type: 'start' })
  assert.equal(open.rounds.length, 10)
  const changed = run(run(open, pause), { type: 'edit', format: 'groups' })
  assert.equal(changed.groups?.length, 2)
  assert.equal(changed.rounds.length, 6)
  assert.equal(changed.status, 'closed')
  assert.equal(changed.deadline, null)
  const kick = now + 3 * hour
  const live = run(changed, play, kick)
  assert.equal(live.live?.round, 1)
  assert.equal(live.live?.startsAt, kick)
  assert.equal(live.deadline, kick + ROUND_MS)
  const second = tick(live, clubs, kick + ROUND_MS, random)
  assert.equal(second.status, 'closed')
  assert.equal(second.live?.round, 2)
  for (const action of [pause, play, reopen, lineup(second)]) {
    assert.throws(() => run(second, action, kick + ROUND_MS), GameError)
  }
  const reopened = tick(second, clubs, kick + 2 * ROUND_MS, random)
  assert.equal(reopened.status, 'open')
  assert.equal(reopened.live, undefined)
  assert.equal(reopened.rounds.filter((r) => r.playedAt).length, 2)
  assert.equal(reopened.deadline, kick + 2 * ROUND_MS + hour)
})
