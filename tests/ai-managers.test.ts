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

test('a compra de titular da IA é imediata, pública, pelo preço exato e sem leilão', () => {
  const original = open()
  const star = real.players.find((p) => p.position === 'ATA' && team(original, real).lineup.includes(p.id))!
  const action: Action = {
    type: 'offer',
    direct: true,
    to: real.id,
    want: [star.id],
    give: [],
    money: star.value,
  }
  const sold = run(original, action)
  const deal = sold.offers[0]
  assert.equal(deal.status, 'accepted')
  assert.equal(deal.updatedAt, base)
  assert.deepEqual(deal.notifyClubs, [city.id])
  assert.equal(team(sold, barca).cash, original.budget - star.value)
  assert.equal(team(sold, real).cash, original.budget + star.value)
  assert.ok(team(sold, barca).players.includes(star.id))
  assert.ok(!team(sold, real).players.includes(star.id))
  assert.ok(!team(sold, real).lineup.includes(star.id))
  assert.equal(team(sold, real).lineup.length, 11)
  assert.ok(team(sold, real).lineup.every((id) => team(sold, real).players.includes(id)))
  assert.deepEqual(team(sold, barca).lineup, team(original, barca).lineup)
  assert.throws(() => run(sold, action, rival), /mudou de clube/)
  assert.throws(() => run(sold, { ...action, bidId: deal.id }, rival), /pendente/)
  assert.equal(tick(sold, clubs, base + minute), sold)
})

test('a IA recusa desconto, ágio, troca, saldo insuficiente e compra do último goleiro', () => {
  const l = open()
  const keepers = real.players.filter((p) => p.position === 'GOL')
  const first = keepers[0]
  const action: Action = { type: 'offer', to: real.id, give: [], want: [first.id], money: first.value }
  for (const money of [first.value - 1, first.value + 1]) {
    assert.throws(() => run(l, { ...action, money }), /valor de mercado/)
  }
  assert.throws(() => run(l, { ...action, give: [barca.players[0].id] }), /sem troca/)
  const poor = structuredClone(l)
  team(poor, barca).cash = first.value - 1
  assert.throws(() => run(poor, action), /Saldo insuficiente/)
  let current = l
  for (const [i, p] of keepers.entries()) {
    const buy = { ...action, want: [p.id], money: p.value }
    if (i === keepers.length - 1) assert.throws(() => run(current, buy), /escalação|titulares/)
    else current = run(current, buy)
  }
  assert.deepEqual(l, open())
})

test('a compra soma os valores de mercado até fechar a janela e não contorna o leilão de um humano', () => {
  const l = open()
  const choices = real.players.filter((p) => p.position !== 'GOL').slice(0, 2)
  const sum = choices.reduce((total, p) => total + p.value, 0)
  const action: Action = {
    type: 'offer',
    direct: true,
    to: real.id,
    want: choices.map((p) => p.id),
    give: [],
    money: sum,
  }
  assert.throws(() => run(l, { ...action, money: sum + 1 }), /valor de mercado/)
  const late = run(l, action, owner, l.deadline! - 1)
  assert.equal(late.offers[0].money, sum)
  assert.equal(late.offers[0].status, 'accepted')
  assert.throws(() => run(l, action, owner, l.deadline!), /prazo/)
  assert.throws(() => run(run(l, { type: 'closeMarket' }), action), /fechado/)
  assert.throws(() => run(l, { ...action, direct: false }), /treinador/)
  assert.throws(() => run(l, { ...action, to: city.id, want: [city.players[0].id] }), /treinador/)
})

test('uma antiga oferta de compra da IA expira sem débito, mesmo no preço de mercado', () => {
  const l = open()
  const p = real.players[0]
  l.offers.push({
    id: 'o1',
    from: barca.id,
    to: real.id,
    money: p.value,
    want: [p.id],
    give: [],
    createdAt: base,
    status: 'pending',
  })
  const latest = tick(l, clubs, base + 1)
  assert.equal(latest.offers[0].status, 'expired')
  assert.deepEqual(latest.teams, l.teams)
  assert.equal(tick(latest, clubs, base + minute), latest)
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
