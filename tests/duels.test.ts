import { test } from 'node:test'
import assert from 'node:assert/strict'
import data from '../data/clubs.json'
import { applyAction, createLeague, GameError, tick } from '../lib/engine'
import { DT_MS, HALF_TICKS, MATCH_TICKS } from '../lib/arcade'
import { endTime, substitution, syncDuel } from '../lib/duels'
import { activeDuel, BREAK_MS, PAUSE_MS, READY_MS } from '../lib/duel-types'
import type { Action, Club, League, User } from '../lib/types'

const clubs = data as Club[]
const catalog = new Map(clubs.flatMap((c) => c.players.map((p) => [p.id, p] as const)))
const [home, away, third, free, blocked] = clubs.map((c) => c.id)
const now = 1_840_000_000_000
const cash = 150e6
const manager = (id: string): User => ({
  id,
  name: id,
  email: id + '@example.com',
  admin: false,
  canCreate: id === home,
})
const run = (l: League, id: string, action: Action, at = now) =>
  applyAction(l, action, manager(id), clubs, at, () => 0.5)

function lobby() {
  let l = createLeague(
    'amigos',
    {
      type: 'create',
      name: 'Amigos',
      budget: cash,
      windowHours: 1,
      clubId: home,
      format: 'points',
      allowedClubIds: [home, away, third, free],
    },
    manager(home),
    clubs,
    now,
  )
  for (const clubId of [away, third]) l = run(l, clubId, { type: 'join', clubId })
  return l
}
const invite = () => run(lobby(), home, { type: 'challenge', clubId: away })
function accepted() {
  const pending = invite()
  return run(pending, away, { type: 'acceptChallenge', duelId: pending.duels![0].id })
}
const roomOf = (l: League) => l.duelRooms![l.duels![0].id]

test('só o adversário convidado pode aceitar ou recusar, e apenas o remetente pode cancelar', () => {
  const l = invite()
  const duel = l.duels![0]
  const duelId = duel.id
  assert.equal(duel.status, 'pending')
  assert.equal(activeDuel(l.duels, away), duel)
  assert.equal(activeDuel(l.duels, third), undefined)
  for (const id of [home, third, 'visitante']) {
    assert.throws(() => run(l, id, { type: 'acceptChallenge', duelId }), GameError)
    assert.throws(() => run(l, id, { type: 'declineChallenge', duelId }), GameError)
  }
  assert.throws(() => run(l, away, { type: 'withdrawChallenge', duelId }), GameError)
  assert.throws(() => run(l, third, { type: 'challenge', clubId: away }), GameError)
  assert.throws(() => run(l, away, { type: 'playAI', clubId: third }), GameError)
  const declined = run(l, away, { type: 'declineChallenge', duelId })
  assert.equal(declined.duels![0].status, 'declined')
  assert.equal(declined.duelDueAt, undefined)
  assert.throws(() => run(declined, away, { type: 'acceptChallenge', duelId }), GameError)
  const withdrawn = run(l, home, { type: 'withdrawChallenge', duelId })
  assert.equal(withdrawn.duels![0].status, 'cancelled')
  assert.equal(activeDuel(withdrawn.duels, home), undefined)
})

test('o convite expira aos cinco minutos exatos, inclusive se ninguém acessou a liga nesse período', () => {
  const pending = invite()
  const { id: duelId, expiresAt } = pending.duels![0]
  assert.equal(expiresAt, now + 300_000)
  assert.equal(tick(pending, clubs, expiresAt - 1), pending)
  const early = run(pending, away, { type: 'acceptChallenge', duelId }, expiresAt - 1)
  assert.equal(early.duels![0].status, 'playing')
  assert.equal(roomOf(early).startsAt, expiresAt - 1 + READY_MS)
  assert.throws(() => run(pending, away, { type: 'acceptChallenge', duelId }, expiresAt), GameError)
  for (const t of [expiresAt, expiresAt + 1_000_000]) {
    const expired = tick(pending, clubs, t)
    assert.equal(expired.duels![0].status, 'expired')
    assert.equal(expired.duels![0].closedAt, expiresAt)
    assert.equal(expired.duelDueAt, undefined)
    assert.equal(activeDuel(expired.duels, away), undefined)
    assert.equal(tick(expired, clubs, t + 1), expired)
  }
})

test('desafios exigem um treinador da mesma liga; saída, troca e remoção cancelam o confronto sem prêmio', () => {
  const l = lobby()
  for (const clubId of [home, free, blocked, 'ausente'])
    assert.throws(() => run(l, home, { type: 'challenge', clubId }), GameError)
  assert.throws(() => run(l, home, { type: 'playAI', clubId: blocked }), GameError)
  for (const source of [invite(), accepted()]) {
    for (const changed of [
      run(source, away, { type: 'leave' }),
      run(source, away, { type: 'switch', clubId: free }),
      run(source, home, { type: 'removeParticipant', userId: away }),
    ]) {
      const duel = changed.duels![0]
      assert.equal(duel.status, 'cancelled')
      assert.equal(changed.duelRooms?.[duel.id], undefined)
      assert.equal(changed.duelDueAt, undefined)
      assert.ok(changed.teams.every((t) => t.cash === cash))
    }
  }
})

test('dois tempos de cinco minutos reais e intervalo de dez segundos, sem movimentar a bola no intervalo', () => {
  const league = accepted()
  const r = roomOf(league),
    start = r.startsAt
  assert.equal(BREAK_MS, 10_000)
  assert.equal(HALF_TICKS * DT_MS, 300_000)
  assert.equal(endTime(r), start + 610_000)
  assert.equal(league.duelDueAt, endTime(r))
  assert.equal(syncDuel(r, start - 1).phase, 'ready')
  assert.equal(syncDuel(r, start).phase, 'first')
  assert.equal(syncDuel(r, start + 299999).phase, 'first')
  assert.equal(r.game.tick, 5999)
  assert.equal(syncDuel(r, start + 300000).phase, 'break')
  assert.equal(r.game.tick, 6000)
  const ball = structuredClone(r.game.ball)
  assert.equal(syncDuel(r, start + 309999).phase, 'break')
  assert.deepEqual(r.game.ball, ball)
  assert.equal(syncDuel(r, start + 310000).phase, 'second')
  assert.equal(r.game.tick, 6000)
  assert.equal(syncDuel(r, start + 310050).phase, 'second')
  assert.equal(r.game.tick, 6001)
  assert.equal(syncDuel(r, start + 609999).phase, 'second')
  assert.equal(syncDuel(r, start + 610000).phase, 'finished')
  assert.equal(r.game.tick, 12000)
})

test('a pausa congela os dois lados; troca só vale para o titular e o banco do treinador que pausou', () => {
  const league = accepted()
  const r = roomOf(league)
  const t = r.startsAt + 1234
  const pause = { command: 'pause', number: 1 } as const
  assert.throws(() => substitution(r, 0, pause, catalog, r.startsAt - 1), GameError)
  substitution(r, 0, pause, catalog, t)
  const frozen = structuredClone(r.game)
  const state = syncDuel(r, t + 15000)
  assert.equal(state.phase, 'pause')
  assert.equal(state.pausedBy, 0)
  assert.deepEqual(r.game, frozen)
  assert.throws(() => substitution(r, 1, pause, catalog, t + 15000), GameError)
  assert.throws(() => substitution(r, 1, { command: 'resume', number: 1 }, catalog, t + 15000), GameError)
  const incoming = r.bench[0].find((id) => catalog.get(id)?.position !== 'GOL')!
  const outgoing = r.game.players[1].id
  const sub = { command: 'sub', number: 1, outgoing, incoming } as const
  for (const args of [
    { outgoing: r.game.players[0].id },
    { outgoing: r.game.players[12].id },
    { incoming: r.bench[1][0] },
    { number: 2 },
  ])
    assert.throws(() => substitution(r, 0, { ...sub, ...args }, catalog, t + 15000), GameError)
  assert.throws(() => substitution(r, 1, sub, catalog, t + 15000), GameError)
  substitution(r, 0, sub, catalog, t + 15000)
  assert.equal(r.pause, undefined)
  assert.equal(r.game.players[1].id, incoming)
  assert.equal(r.game.players[1].stamina, 1)
  assert.equal(r.bench[0].includes(incoming), false)
  assert.equal(r.bench[0].includes(outgoing), false)
  assert.equal(league.teams[0].lineup[1], outgoing)
  assert.equal(r.stoppedMs, 15000)
  assert.equal(endTime(r), r.startsAt + 625000)
  assert.throws(() => substitution(r, 0, pause, catalog, t + 15000), GameError)
  syncDuel(r, t + 15050)
  assert.equal(r.game.tick, frozen.tick + 1)
  const pending = tick(league, clubs, r.startsAt + 610000)
  assert.equal(pending.duels![0].status, 'playing')
  assert.equal(pending.duelDueAt, r.startsAt + 625000)
  assert.equal(tick(pending, clubs, pending.duelDueAt!).duels![0].status, 'finished')
})

test('cada técnico tem três pausas independentes e o jogo volta automaticamente no limite', () => {
  const r = roomOf(accepted())
  let at = r.startsAt
  for (const side of [0, 1] as const) {
    for (const number of [1, 2, 3]) {
      substitution(r, side, { command: 'pause', number }, catalog, at)
      assert.equal(syncDuel(r, at + PAUSE_MS - 1).phase, 'pause')
      at += PAUSE_MS
      assert.equal(syncDuel(r, at).phase, 'first')
      assert.equal(r.game.tick, 0)
      assert.throws(() => substitution(r, side, { command: 'resume', number }, catalog, at), GameError)
    }
    assert.throws(() => substitution(r, side, { command: 'pause', number: 4 }, catalog, at), GameError)
  }
  assert.deepEqual(r.pauses, [3, 3])
  assert.equal(r.stoppedMs, 6 * PAUSE_MS)
  assert.equal(endTime(r), r.startsAt + 610000 + 6 * PAUSE_MS)
})

test('a IA não ocupa o clube rival e paga menos; vitória e empate entram uma vez apenas para quem jogou', () => {
  for (const [ai, score, participated, expected] of [
    [false, [3, 2], [true, true], [5e6, 0]],
    [false, [0, 1], [true, true], [0, 5e6]],
    [false, [1, 1], [true, true], [2e6, 2e6]],
    [false, [1, 1], [true, false], [2e6, 0]],
    [true, [2, 0], [true, false], [2e6, 0]],
    [true, [2, 2], [true, false], [1e6, 0]],
    [true, [0, 2], [true, false], [0, 0]],
    [true, [2, 0], [false, false], [0, 0]],
  ] as const) {
    const league = ai ? run(lobby(), home, { type: 'playAI', clubId: away }) : accepted()
    if (ai) assert.equal(activeDuel(league.duels, away), undefined)
    const r = roomOf(league)
    r.participated = [...participated]
    r.game.tick = MATCH_TICKS
    r.game.score = [...score]
    const end = endTime(r)
    assert.equal(tick(league, clubs, end - 1), league)
    const done = tick(league, clubs, end)
    assert.deepEqual(done.duels![0].score, score)
    assert.deepEqual(done.duels![0].credits, expected)
    assert.equal(done.duelRooms?.[done.duels![0].id], undefined)
    assert.equal(done.duelDueAt, undefined)
    assert.deepEqual(
      done.teams.map((t) => t.cash),
      [cash + expected[0], cash + expected[1], cash],
    )
    assert.equal(tick(done, clubs, end + 50000), done)
    assert.deepEqual(done.rounds, [])
  }
})
