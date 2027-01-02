import { test } from 'node:test'
import assert from 'node:assert/strict'
import catalog from '../data/clubs.json'
import { applyAction, createLeague, tick, ROUND_MS } from '../lib/engine'
import { marketPaused, stagePlan } from '../lib/formats'
import { takeField, LAST_TICK } from '../lib/play-room'
import { visibleLeague } from '../lib/server'
import type { Action, Club, User, League } from '../lib/types'
const clubs = catalog as Club[]
const ids = clubs.slice(0, 16).map((c) => c.id)
const person = (id: string): User => ({
  id,
  name: id,
  email: id + '@test.local',
  admin: false,
  canCreate: true,
})
const owner = person('organizador'),
  guest = person('visitante'),
  coOwner = person('parceiro')
const now = 100000
function rng() {
  let seed = 275
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 4294967296
  }
}
function run(l: League, a: Action, u = owner) {
  return applyAction(l, a, u, clubs, now, rng())
}
function init(format: 'groups' | 'points' = 'groups') {
  let l = createLeague(
    'exemplo',
    {
      type: 'create',
      name: 'Copa local',
      format,
      allowedClubIds: ids.slice(0, 4),
      clubId: ids[0],
      budget: 300e6,
      windowHours: 6,
    },
    owner,
    clubs,
    now,
  )
  l = run(l, { type: 'join', clubId: ids[1] }, guest)
  l = run(l, { type: 'addOwner', manager: coOwner })
  if (format === 'groups') l = run(l, { type: 'edit', format, allowedClubIds: ids }, coOwner)
  return run(l, { type: 'start' }, coOwner)
}
function end(l: League, after: 'wait' | 'play' = 'wait', scope: 'stage' | 'round' = 'stage'): Action {
  return { type: 'endStage', version: l.version, round: stagePlan(l)!.first, after, scope }
}

test('codono monta 16 clubes, preserva os dois participantes e termina grupos, quartas, semi e final', () => {
  let l = init()
  assert.equal(l.teams.length, 16)
  assert.deepEqual(
    l.teams.filter((t) => !t.ai).map((t) => t.manager.id),
    [owner.id, guest.id],
  )
  assert.equal(l.teams.filter((t) => t.ai).length, 14)
  assert.equal(l.groups?.length, 4)
  const before = l.teams.map((t) => t.cash)
  const action = end(l)
  assert.throws(() => run(l, action, guest), { status: 403 })
  assert.throws(() => run(l, end(l, 'play', 'round')))
  assert.throws(() => run(l, { ...action, version: 0 } as Action))
  l = run(l, action, coOwner)
  assert.ok(marketPaused(l))
  assert.equal(l.rounds.length, 8)
  assert.equal(l.rounds.filter((r) => r.playedAt !== undefined).length, 6)
  assert.equal(l.rounds[6].matches.length, 4)
  assert.equal(l.rounds[5].prizes?.length, 24)
  assert.throws(() => run(l, action), { status: 409 })
  assert.equal(tick(l, clubs, now + 999999), l)
  l = run(l, { type: 'reopen' })
  const live = run(l, { type: 'startGames' })
  const first = structuredClone(live.rounds[6].matches)
  l = run(live, end(live, 'play'))
  assert.deepEqual(l.rounds[6].matches, first)
  assert.equal(l.live?.round, 9)
  assert.equal(stagePlan(l)?.title, 'Semifinal')
  l = run(l, end(l, 'play'), coOwner)
  assert.equal(l.live?.round, 11)
  assert.equal(l.live?.remaining, 1)
  assert.equal(stagePlan(l)?.closing, true)
  assert.throws(() => run(l, end(l, 'play')), { status: 409 })
  const finish = end(l)
  l = run(l, finish)
  assert.equal(l.status, 'finished')
  assert.equal(l.deadline, null)
  assert.equal(l.live, undefined)
  assert.ok(l.champion)
  assert.equal(l.rounds.at(-1)?.matches[0].winner, l.champion)
  assert.ok(l.rounds.every((r) => r.matches.every((m) => m.hg !== undefined && m.ag !== undefined)))
  assert.throws(() => run(l, finish))
  for (const [index, t] of l.teams.entries()) {
    const awards = l.rounds.flatMap((r) => r.prizes ?? []).filter((p) => p.clubId === t.clubId)
    assert.equal(t.cash, before[index] + awards.reduce((n, p) => n + p.amount, 0))
  }
  assert.equal(tick(l, clubs, now + 9 * ROUND_MS), l)
})

test('pontos corridos permite concluir uma rodada ou apurar todo o campeonato', () => {
  let l = init('points')
  l = run(l, end(l, 'play', 'round'))
  assert.equal(l.live?.round, 2)
  assert.ok(l.rounds[0].playedAt)
  assert.equal(l.rounds[1].playedAt, undefined)
  const prize = l.rounds[0].prizes
  l = run(l, end(l))
  assert.equal(l.status, 'finished')
  assert.ok(l.champion)
  assert.ok(l.rounds.every((r) => r.playedAt))
  assert.deepEqual(l.rounds[0].prizes, prize)
})

test('na partida jogada o encerramento aguarda o apito, conserva o placar e inicia só a fase seguinte', () => {
  let l = run(init(), { type: 'startGames' })
  const m = l.rounds[0].matches[0]
  const room = takeField(m, new Map(), 343, LAST_TICK - 1)
  room.game.score = [7, 2]
  room.game.restart = 3
  l.plays = { [m.home]: room }
  const action = end(l, 'play')
  l = run(l, action)
  assert.equal(l.stageEnd?.last, 6)
  assert.equal(l.rounds[0].playedAt, undefined)
  assert.throws(() => run(l, end(l)))
  assert.equal(visibleLeague(l, guest, now).rounds[0].matches[0].interactive, true)
  l = tick(l, clubs, l.deadline!, rng())
  assert.equal(l.live?.round, 7)
  assert.equal(l.stageEnd, undefined)
  assert.equal(l.plays, undefined)
  assert.equal(l.rounds[0].matches[0].hg, 7)
  assert.equal(l.rounds[0].matches[0].ag, 2)
  assert.equal(l.rounds[5].prizes?.length, 24)
})
