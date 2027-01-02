import { test } from 'node:test'
import assert from 'node:assert/strict'
import data from '../data/clubs.json'
import { applyAction, createLeague, GameError } from '../lib/engine'
import { hasManager } from '../lib/ownership'
import { visibleLeague } from '../lib/server'
import { validTactics } from '../lib/tactics'
import type { Action, Club, League, LeagueFormat, User } from '../lib/types'

const clubs = data as Club[]
const ids = clubs.map((c) => c.id)
const [home, away, third, bot, excluded] = ids
const four = [home, away, third, bot]
const at = 1_840_000_000_000
const budget = 150e6
const user = (id: string): User => ({
  id,
  name: id,
  email: id + '@example.test',
  admin: false,
  canCreate: id === home,
})
const lobby = (format: LeagueFormat, allowedClubIds?: string[]) =>
  createLeague(
    'amigos',
    {
      type: 'create',
      name: 'Liga dos Amigos',
      budget,
      windowHours: 1,
      clubId: home,
      format,
      allowedClubIds,
    },
    user(home),
    clubs,
    at,
  )
const run = (league: League, action: Action, actor = home) =>
  applyAction(league, action, user(actor), clubs, at, () => 0.5)
const start = (league: League) => run(league, { type: 'start' })
const team = (league: League, id: string) => league.teams.find((t) => t.clubId === id)!

test('o único treinador humano pode iniciar a fase de grupos com os clubes selecionados', () => {
  const waiting = lobby('groups', four)
  assert.equal(waiting.teams.length, 1)
  const league = start(waiting)
  assert.equal(league.status, 'open')
  assert.equal(league.teams.filter(hasManager).length, 1)
  assert.deepEqual(team(league, home), waiting.teams[0])
  assert.deepEqual(new Set(league.groups!.flat()), new Set(four))
  assert.equal(league.rounds.length, 6)
  assert.equal(league.teams.filter((t) => t.ai).length, 3)
  for (const t of league.teams) {
    assert.equal(t.cash, budget)
    if (t.ai) assert.ok(!hasManager(t))
    const c = clubs.find((club) => club.id === t.clubId)!
    const lineup = t.lineup.map((id) => c.players.find((p) => p.id === id)!)
    assert.ok(validTactics(lineup, t.formation!), c.name)
  }
})

test('selecionar todos ao criar ou editar sorteia oito grupos e 32 clubes distintos', () => {
  const edited = run(lobby('groups'), { type: 'edit', format: 'groups', allowedClubIds: ids })
  for (const waiting of [lobby('groups', ids), edited]) {
    const league = start(waiting)
    assert.equal(league.groups!.length, 8)
    assert.equal(league.teams.length, 32)
    assert.equal(league.teams.filter((t) => t.ai).length, 31)
    assert.deepEqual(new Set(league.groups!.flat()), new Set(ids))
    assert.ok(league.rounds.every((r) => r.matches.length === 16))
  }
})

test('em pontos corridos a IA completa somente as vagas liberadas e preserva os humanos', () => {
  const legacy = lobby('points')
  assert.throws(() => start(legacy), GameError)
  const joined = run(legacy, { type: 'join', clubId: away }, away)
  assert.equal(start(joined).teams.length, 2)
  const waiting = run(joined, { type: 'edit', format: 'points', allowedClubIds: four })
  assert.throws(() => run(waiting, { type: 'join', clubId: excluded }, third), GameError)
  const league = start(waiting)
  assert.deepEqual(league.teams.filter(hasManager), joined.teams)
  assert.deepEqual(new Set(league.teams.filter((t) => t.ai).map((t) => t.clubId)), new Set([third, bot]))
  assert.equal(league.rounds.length, 6)
  const pairs = league.rounds.flatMap((r) => r.matches.map((m) => m.home + '/' + m.away))
  assert.equal(pairs.length, 12)
  assert.deepEqual(
    new Set(pairs),
    new Set(four.flatMap((a) => four.filter((b) => b !== a).map((b) => a + '/' + b))),
  )
})

test('o dono pode colocar um participante no lugar da IA e voltar à IA sem mudar o sorteio ou o caixa', () => {
  const league = start(lobby('points', four))
  const former = team(league, bot)
  const add = { type: 'addParticipant', manager: user(away), clubId: bot } as const
  assert.throws(() => run(league, { ...add, clubId: excluded }), GameError)
  const filled = run(league, add)
  const human = team(filled, bot)
  assert.equal(human.manager.id, away)
  assert.ok(!human.ai)
  assert.deepEqual(human.players, former.players)
  assert.deepEqual(human.lineup, former.lineup)
  assert.equal(human.cash, former.cash)
  assert.throws(() => run(filled, { ...add, manager: user(third) }), GameError)
  const removed = run(filled, { type: 'removeParticipant', userId: away })
  assert.deepEqual(team(removed, bot), former)
  assert.deepEqual(removed.rounds, league.rounds)
})

test('times de IA aceitam partidas contra a máquina, mas não recebem convites de pessoa para pessoa', () => {
  const league = start(lobby('groups', four))
  assert.throws(() => run(league, { type: 'challenge', clubId: bot }), GameError)
  const game = run(league, { type: 'playAI', clubId: bot })
  const duel = game.duels![0]
  assert.equal(duel.ai, true)
  assert.equal(duel.status, 'playing')
  assert.deepEqual(game.duelRooms![duel.id].game.teams, [home, bot])
  const filled = run(league, { type: 'addParticipant', manager: user(away), clubId: bot })
  assert.equal(run(filled, { type: 'challenge', clubId: bot }).duels![0].status, 'pending')
})

test('a projeção pública nunca revela salas, entradas de controle ou o relógio privado dos desafios', () => {
  const league = start(run(lobby('groups', four), { type: 'join', clubId: away }, away))
  const invite = run(league, { type: 'challenge', clubId: away })
  const duelId = invite.duels![0].id
  const playing = run(invite, { type: 'acceptChallenge', duelId }, away)
  const room = playing.duelRooms![duelId]
  room.controls[0] = { device: 'private-device', until: 20, pad: { x: 1, y: 0, sprint: false } }
  playing.plays = { [home]: room }
  playing.playRevision = 3
  assert.ok(playing.duelDueAt)
  for (const viewer of [null, user(home), user(away), user(excluded)]) {
    const safe = visibleLeague(playing, viewer, at)
    assert.equal(safe.duelRooms, undefined)
    assert.equal(safe.duelDueAt, undefined)
    assert.equal(safe.plays, undefined)
    assert.equal(safe.playRevision, undefined)
    assert.deepEqual(
      safe.duels?.map((d) => d.id) ?? [],
      viewer && [home, away].includes(viewer.id) ? [duelId] : [],
    )
    assert.doesNotMatch(JSON.stringify(safe), /private-device|"controls"|"participated"|"bench"|"seed"/)
  }
  assert.equal(playing.duelRooms![duelId].controls[0]!.device, 'private-device')
})
