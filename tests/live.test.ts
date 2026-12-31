import test from 'node:test'
import assert from 'node:assert/strict'
import catalog from '../data/clubs.json'
import { demoProfile } from '../lib/auth'
import { applyAction, createLeague, GameError, ROUND_MS, standings, tick } from '../lib/engine'
import { refresh, showcase, visibleLeague } from '../lib/server'
import { arrange } from '../lib/tactics'
import type { Store } from '../lib/db'
import type { Action, Club, League, Match, User } from '../lib/types'

const T = 1_800_000_000_000
const hour = 3_600_000
const clubs = catalog as Club[]
const owner = demoProfile('demo-marco')!
const guest = demoProfile('demo-ana')!
const constant = () => 0.5
const league = () => showcase(T)
const run = (l: League, action: Action, user: User = owner, now = T) =>
  applyAction(l, action, user, clubs, now, constant)
const close = (l: League = league()) => run(l, { type: 'close' })
const played = (l: League) => l.rounds.filter((r) => r.playedAt !== undefined)
const assertHidden = (match: Match) => {
  for (const field of ['hg', 'ag', 'penalties', 'winner']) assert.ok(!Object.hasOwn(match, field), field)
}

test('abertura manual, simultaneidade, travas e limites exatos de cinco minutos por rodada', () => {
  const initial = league()
  assert.equal(initial.status, 'open')
  assert.equal(initial.deadline, T + 40 * hour)
  assert.equal(played(initial).length, 2)
  const live = close(initial)
  assert.equal(ROUND_MS, 300_000)
  assert.deepEqual(live.live, { round: 3, startsAt: T, endsAt: T + 300_000, remaining: 2 })
  assert.equal(live.deadline, live.live.endsAt)
  assert.equal(live.status, 'closed')
  assert.equal(live.offers[0].status, 'expired')
  assert.ok(live.rounds[2].matches.every((m) => m.hg !== undefined && m.ag !== undefined && m.events?.length))
  assert.ok(live.rounds[3].matches.every((m) => m.hg === undefined && m.events === undefined))
  assert.deepEqual(standings(live), standings(initial))
  assert.equal(tick(live, clubs, T + 299_999), live)
  for (const action of [
    { type: 'reopen' },
    { type: 'close' },
    { type: 'start' },
    { type: 'lineup', players: live.teams[0].lineup },
    { type: 'accept', offerId: live.offers[0].id },
  ] as Action[])
    assert.throws(() => run(live, action), GameError)
  const second = tick(live, clubs, T + 300_000, constant)
  assert.deepEqual(second.live, { round: 4, startsAt: T + 300_000, endsAt: T + 600_000, remaining: 1 })
  assert.equal(second.deadline, second.live.endsAt)
  assert.equal(second.rounds[2].playedAt, T + 300_000)
  assert.equal(second.rounds[3].playedAt, undefined)
  assert.ok(standings(second).every((row) => row.played === 3))
  assert.equal(tick(second, clubs, T + 599_999), second)
  const open = tick(second, clubs, T + 600_000, constant)
  assert.equal(open.deadline, T + 600_000 + 48 * hour)
  assert.equal(open.status, 'open')
  assert.equal(open.live, undefined)
  assert.equal(open.rounds[3].playedAt, T + 600_000)
  assert.ok(standings(open).every((row) => row.played === 4))
  assert.equal(played(initial).length, 2)
  assert.equal(initial.offers[0].status, 'pending')
})

test('projeção pública não revela o futuro nem ao administrador, incluindo o instante de cada gol', () => {
  const live = close()
  const first = live.rounds[2].matches[0]
  first.penalties = [3, 4]
  first.winner = first.away
  const goals = first.goals!
  assert.ok(goals.length > 0)
  const goalTime = Math.ceil((goals[0].minute * ROUND_MS) / 90)
  live.rounds[3].matches[0] = structuredClone(first)
  live.rounds.push({ number: 9, stage: 'knockout', label: 'Fase futura', matches: [first] })
  live.champion = first.away
  for (const user of [owner, guest, null]) {
    for (const elapsed of [0, goalTime - 1, goalTime, 149_999, 150_000, 299_999]) {
      const view = visibleLeague(live, user, T + elapsed)
      assert.equal(view.champion, undefined)
      assert.equal(view.rounds.length, 8)
      assert.deepEqual(view.rounds[1], live.rounds[1])
      const minute = Math.floor((elapsed * 90) / ROUND_MS)
      view.rounds[2].matches.forEach((m, i) => {
        const raw = live.rounds[2].matches[i]
        assertHidden(m)
        assert.deepEqual(m.homeXI, raw.homeXI)
        assert.equal(m.awayXI?.lineup.length, 11)
        assert.deepEqual(
          m.events,
          raw.events!.filter((e) => e.minute <= minute),
        )
        assert.deepEqual(
          m.goals,
          raw.goals!.filter((g) => g.minute <= minute),
        )
      })
      assert.deepEqual(view.rounds[3].matches[0], { home: first.home, away: first.away })
    }
  }
  assert.equal(visibleLeague(live, null, T + goalTime - 1).rounds[2].matches[0].goals!.length, 0)
  assert.ok(visibleLeague(live, null, T + goalTime).rounds[2].matches[0].goals!.length > 0)
  assert.equal(first.winner, first.away)
})

test('final única, desempate e campeão só aparecem no apito final', () => {
  let l = createLeague(
    'final',
    { type: 'create', name: 'Final', budget: 1e8, windowHours: 1, clubId: clubs[0].id },
    owner,
    clubs,
    T,
  )
  l = run(l, { type: 'join', clubId: clubs[1].id }, guest)
  l = run(l, { type: 'start' })
  const beforeFinal = tick(l, clubs, T + hour + 2 * ROUND_MS - 1, () => 0)
  assert.equal(beforeFinal.rounds.length, 2)
  const ready = tick(beforeFinal, clubs, T + hour + 2 * ROUND_MS, () => 0)
  assert.equal(ready.status, 'open')
  assert.equal(ready.rounds.at(-1)?.stage, 'final')
  const kick = ready.deadline!
  const live = tick(ready, clubs, kick, () => 0)
  assert.equal(live.live?.remaining, 1)
  assert.equal(live.live?.round, 3)
  assert.ok(live.rounds[2].matches[0].penalties)
  assert.equal(live.champion, undefined)
  const view = visibleLeague(live, owner, kick + ROUND_MS - 1)
  assertHidden(view.rounds[2].matches[0])
  const finished = tick(live, clubs, kick + ROUND_MS, constant)
  assert.equal(finished.status, 'finished')
  assert.equal(finished.live, undefined)
  assert.equal(finished.deadline, null)
  assert.equal(finished.champion, live.rounds[2].matches[0].winner)
  assert.deepEqual(visibleLeague(finished, owner, kick + ROUND_MS).rounds[2].matches, live.rounds[2].matches)
})

test('um único acesso tardio produz o mesmo calendário de acessos a cada prazo', () => {
  const initial = league()
  const final = tick(initial, clubs, T + 1000 * hour, constant)
  let staged = initial
  for (let i = 0; i < 50 && staged.deadline !== null; i++)
    staged = tick(staged, clubs, staged.deadline, constant)
  assert.equal(final.status, 'finished')
  assert.equal(final.version, initial.version + 1)
  assert.deepEqual(final.rounds, staged.rounds)
  assert.equal(final.champion, staged.champion)
})

test('sem live, uma pausa de versão antiga reabre sem simular rodadas novamente', () => {
  const old = league()
  old.status = 'closed'
  old.deadline = T + 5000
  for (const team of old.teams) {
    delete team.formation
    delete team.style
    team.lineup.reverse()
  }
  const reopened = tick(old, clubs, T + 5000)
  assert.equal(reopened.status, 'open')
  assert.deepEqual(reopened.rounds, old.rounds)
  assert.equal(run(old, { type: 'reopen' }).status, 'open')
  const live = run(reopened, { type: 'close' }, owner, T + 5001)
  for (const m of live.rounds[2].matches) {
    assert.equal(m.homeXI?.style, 'balanced')
    assert.equal(clubs.flatMap((c) => c.players).find((p) => p.id === m.homeXI?.lineup[0])?.position, 'GOL')
  }
})

test('táticas persistem após negociação e jogadores fora da posição mantêm sua vaga', () => {
  const l = league()
  const squad = clubs.find((c) => c.id === l.teams[0].clubId)!.players
  const formation = '4-2-3-1'
  const players = arrange(squad, formation)
  const controls: Action = { type: 'lineup', players, formation, style: 'press' }
  for (const invalid of [
    { style: 'constructor' },
    { style: '__proto__' },
    { style: null },
    { formation: '__proto__' },
    { formation: [] },
    { players: players.slice(1) },
    { players: [...players].reverse() },
    { players: l.teams[1].lineup },
  ])
    assert.throws(() => run(l, { ...controls, ...invalid } as Action), GameError)
  ;[players[2], players[9]] = [players[9], players[2]]
  const chosen = run(l, controls)
  assert.deepEqual(chosen.teams[0].lineup, players)
  const offer = run(chosen, {
    type: 'offer',
    give: [players[1]],
    want: [],
    money: -1e6,
    to: l.teams[1].clubId,
  })
  const sold = run(offer, { type: 'accept', offerId: offer.offers.at(-1)!.id }, guest, T + 120_000)
  const team = sold.teams[0]
  assert.equal(team.style, 'press')
  assert.equal(team.formation, formation)
  assert.equal(team.lineup.length, 11)
  assert.ok(!team.lineup.includes(players[1]))
  assert.ok(team.lineup.every((id, i) => team.players.includes(id) && (i === 1 || id === players[i])))
  const match = run(sold, { type: 'close' }, owner, T + 120_001).rounds[2].matches.find((m) =>
    [m.home, m.away].includes(team.clubId),
  )!
  assert.deepEqual(match.home === team.clubId ? match.homeXI : match.awayXI, {
    formation,
    style: 'press',
    lineup: team.lineup,
  })
})

test('leituras concorrentes no prazo compartilham a simulação vencedora e não repetem a rodada', async () => {
  let record = league()
  const deadline = record.deadline!
  let writes = 0
  const store = {
    async get() {
      return structuredClone(record)
    },
    async replace(version: number, next: League) {
      if (version !== record.version) return false
      record = next
      writes++
      return true
    },
  } as unknown as Store
  const values = await Promise.all(Array.from({ length: 8 }, () => refresh(store, record.id, deadline)))
  assert.equal(writes, 1)
  for (const value of values) assert.deepEqual(value, record)
  const after = await refresh(store, record.id, deadline + ROUND_MS)
  assert.equal(writes, 2)
  assert.equal(after.live?.round, 4)
  assert.equal(played(after).length, 3)
})
