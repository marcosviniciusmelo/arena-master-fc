import test from 'node:test'
import assert from 'node:assert/strict'
import data from '../data/clubs.json'
import { applyAction, createLeague, tick } from '../lib/engine'
import { validTactics } from '../lib/tactics'
import type { Action, Club, League, User } from '../lib/types'

const clubs = data as Club[]
const base = 1_800_000_000_000
const minute = 60_000
const owner: User = { id: 'm1', name: 'Ana', email: 'ana@example.com', admin: false, canCreate: true }
const rival: User = { ...owner, id: 'm2', name: 'Rui', email: 'rui@example.com' }
const [real, barca, city, reds] = clubs
const run = (league: League, action: Action, user = owner, at = base) =>
  applyAction(league, action, user, clubs, at, () => 0.4)

function open() {
  const league = createLeague(
    'copa',
    {
      type: 'create',
      name: 'Copa',
      format: 'groups',
      budget: 500e6,
      windowHours: 1,
      bidMinutes: 1,
      clubId: barca.id,
      allowedClubIds: [real.id, barca.id, city.id, reds.id],
    },
    owner,
    clubs,
    base,
  )
  return run(run(league, { type: 'join', clubId: city.id }, rival), { type: 'start' })
}
const team = (league: League, club: Club) => league.teams.find((t) => t.clubId === club.id)!

test('os clubes não escolhidos entram com IA, titulares válidos e o mesmo caixa', () => {
  const l = open()
  assert.equal(l.teams.length, 4)
  for (const c of [real, reds]) {
    const t = team(l, c)
    assert.equal(t.ai, true)
    assert.equal(t.cash, team(l, barca).cash)
    assert.equal(t.manager.id, '')
    assert.ok(
      validTactics(
        t.lineup.map((id) => c.players.find((p) => p.id === id)!),
        t.formation!,
      ),
    )
  }
  assert.ok(!team(l, barca).ai)
  assert.ok(!team(l, city).ai)
  assert.equal(l.groups?.[0].length, 4)
})

test('a IA espera a cobertura final, só fecha a oferta líder e credita a venda uma vez', () => {
  const l = open()
  const player = real.players.find((p) => p.position === 'ATA' && !team(l, real).lineup.includes(p.id))!
  const action: Action = { type: 'offer', to: real.id, give: [], want: [player.id], money: player.value }
  const first = run(l, action)
  const price = player.value + 1e6
  const second = run(first, { ...action, money: price, bidId: first.offers[0].id }, rival, base + 1000)
  const due = base + minute + 1000
  assert.equal(tick(second, clubs, due - 1), second)
  const sold = tick(second, clubs, due)
  assert.deepEqual(
    sold.offers.map((o) => o.status),
    ['outbid', 'accepted'],
  )
  assert.equal(sold.offers[1].updatedAt, due)
  assert.ok(team(sold, city).players.includes(player.id))
  assert.ok(!team(sold, real).players.includes(player.id))
  assert.equal(team(sold, real).cash, l.budget + price)
  assert.equal(team(sold, city).cash, l.budget - price)
  assert.equal(team(sold, barca).cash, l.budget)
  assert.ok(sold.offers[1].notifyClubs?.includes(barca.id))
  assert.equal(tick(sold, clubs, due + 101), sold)
})

test('a IA protege o valor dos titulares e a reserva do gol, e respeita o fechamento antecipado', () => {
  const l = open()
  const starter = real.players.find((p) => p.position === 'ATA' && team(l, real).lineup.includes(p.id))!
  const keeper = real.players.find((p) => p.position === 'GOL' && !team(l, real).lineup.includes(p.id))!
  const low = run(l, { type: 'offer', to: real.id, give: [], want: [starter.id], money: 1e6 })
  const pair = run(low, { type: 'offer', to: real.id, give: [], want: [keeper.id], money: 400e6 })
  const rejected = tick(pair, clubs, base + minute)
  assert.deepEqual(
    rejected.offers.map((o) => o.status),
    ['declined', 'declined'],
  )
  assert.deepEqual(rejected.teams, l.teams)
  const closed = run(pair, { type: 'closeMarket' }, owner, base + minute - 1)
  assert.equal(tick(closed, clubs, base + minute), closed)
  assert.deepEqual(
    closed.offers.map((o) => o.status),
    ['expired', 'expired'],
  )
})

test('a IA reescala o reforço ao comprar e uma proposta a humano continua manual', () => {
  const l = open()
  const star = barca.players.find((p) => p.position === 'ATA')!
  const price = star.value
  const sale = run(l, { type: 'offer', to: reds.id, give: [star.id], want: [], money: -price })
  const done = tick(sale, clubs, base + minute)
  assert.equal(done.offers[0].status, 'accepted')
  assert.equal(team(done, reds).cash, l.budget - price)
  assert.ok(team(done, reds).lineup.includes(star.id))
  assert.ok(!team(done, barca).lineup.includes(star.id))
  const human = run(l, { type: 'offer', to: city.id, give: [star.id], want: [], money: -price })
  assert.equal(tick(human, clubs, base + minute), human)
})
