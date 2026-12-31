import test from 'node:test'
import assert from 'node:assert/strict'
import { bidDeadline, DEFAULT_BID_MINUTES, lotOf } from '../lib/auction'
import { applyAction, createLeague, GameError, tick } from '../lib/engine'
import type { Action, Club, League, Offer, Position, User } from '../lib/types'

const time = 1_800_000_000_000
const positions: Position[] = [
  'GOL',
  'DEF',
  'DEF',
  'DEF',
  'DEF',
  'DEF',
  'MEI',
  'MEI',
  'MEI',
  'MEI',
  'MEI',
  'ATA',
  'ATA',
  'ATA',
]
const clubs: Club[] = ['a', 'b', 'c', 'd'].map((id) => ({
  id,
  code: id,
  name: id,
  country: 'PT',
  logo: '',
  players: positions.map((position, i) => ({
    id: id + i,
    name: id + i,
    shortName: id + i,
    position,
    rating: 80 + i,
    number: i + 1,
    photo: '',
    value: 25_000_000,
  })),
}))
const manager = (id: string): User => ({
  id,
  name: id,
  email: id + '@example.com',
  admin: false,
  canCreate: id === 'a',
})
const run = (league: League, id: string, a: Action, at = time + league.version) =>
  applyAction(league, a, manager(id), clubs, at, () => 0.5)
const settle = (league: League, id: string, offerId: string) =>
  run(
    league,
    id,
    { type: 'accept', offerId },
    bidDeadline(
      league,
      league.offers.find((o) => o.id === offerId)!,
    ),
  )
function open(bidMinutes?: number) {
  let l = createLeague(
    'league',
    { type: 'create', name: 'Liga', budget: 100e6, clubId: 'a', windowHours: 1, bidMinutes },
    manager('a'),
    clubs,
    time,
  )
  for (const clubId of ['b', 'c', 'd']) l = run(l, clubId, { type: 'join', clubId })
  return run(l, 'a', { type: 'start' })
}
type Quote = Extract<Action, { type: 'offer' }>
const order: Quote = { type: 'offer', to: 'a', give: [], want: ['a12', 'a13'], money: 40e6 }
const higher: Quote = { ...order, bidId: 'o1', money: 41e6 }
const quote = (o: Offer) => lotOf(o, () => 25e6)
const sent = () => run(open(), 'b', order)

test('a liga aceita prazos inteiros de 1 a 15 minutos e usa 2 por padrão, inclusive em ligas antigas', () => {
  assert.equal(DEFAULT_BID_MINUTES, 2)
  assert.equal(open().bidMinutes, 2)
  for (const value of [1, 15]) assert.equal(open(value).bidMinutes, value)
  for (const value of [0, 16, -1, 1.5, NaN, '2', null])
    assert.throws(() => open(value as number), /1 a 15 minutos/)
  const legacy = sent()
  delete legacy.bidMinutes
  const at = legacy.offers[0].createdAt + 120_000
  assert.equal(bidDeadline(legacy, legacy.offers[0]), at)
  assert.throws(() => run(legacy, 'a', { type: 'accept', offerId: 'o1' }, at - 1), /fim do prazo/)
  assert.equal(settle(legacy, 'a', 'o1').offers[0].status, 'accepted')
})

test('no instante do fim do prazo pode aceitar, mas não cobrir nem concluir automaticamente', () => {
  const t = time + 10
  const first = run(open(3), 'b', order, t)
  const at = t + 180_000
  const accept: Action = { type: 'accept', offerId: 'o1' }
  assert.equal(tick(first, clubs, at), first)
  assert.equal(first.offers[0].status, 'pending')
  assert.throws(() => run(first, 'a', accept, at - 1), /fim do prazo/)
  assert.equal(run(first, 'a', accept, at).offers[0].status, 'accepted')
  for (const bid of [higher, { ...order, money: 45e6 }]) {
    for (const when of [at, at + 1]) assert.throws(() => run(first, 'c', bid, when), /prazo de lances/)
    const covered = run(first, 'c', bid, at - 1)
    assert.equal(covered.offers[0].outbidBy, 'o2')
    const next = at - 1 + 180_000
    assert.equal(bidDeadline(covered, covered.offers[1]), next)
    for (const when of [at, next - 1])
      assert.throws(() => run(covered, 'a', { type: 'accept', offerId: 'o2' }, when), /fim do prazo/)
    assert.equal(run(covered, 'a', { type: 'accept', offerId: 'o2' }, next).offers[1].status, 'accepted')
  }
})

test('recusa, retirada e contraproposta permanecem disponíveis dos dois lados do prazo', () => {
  const first = sent()
  const at = bidDeadline(first, first.offers[0])
  for (const when of [at - 1, at + 1]) {
    const cancelled = run(first, 'b', { type: 'cancel', offerId: 'o1' }, when)
    assert.equal(cancelled.offers[0].status, 'cancelled')
    assert.equal(run(cancelled, 'c', order, when + 1).offers[1].bidId, undefined)
    assert.equal(run(first, 'a', { type: 'decline', offerId: 'o1' }, when).offers[0].status, 'declined')
    const counter = run(
      first,
      'a',
      { ...order, parentId: 'o1', to: 'b', give: order.want, want: [], money: -50e6 },
      when,
    )
    assert.equal(counter.offers[0].status, 'countered')
    assert.equal(bidDeadline(counter, counter.offers[1]), when + 120_000)
    assert.throws(() => run(counter, 'b', { type: 'accept', offerId: 'o2' }, when + 119_999), /fim do prazo/)
    assert.equal(settle(counter, 'b', 'o2').offers[1].status, 'accepted')
  }
})

test('o mercado precisa ficar aberto após o fim do prazo de cada oferta, cobertura e contraproposta', () => {
  const league = open(1)
  const cutoff = league.deadline! - 60_000
  const first = run(league, 'b', order, cutoff - 1)
  const response: Quote = { ...order, parentId: 'o1', to: 'b', give: order.want, want: [], money: -50e6 }
  for (const when of [cutoff, cutoff + 1]) {
    assert.throws(() => run(league, 'b', order, when), /mercado fecha/)
    assert.throws(() => run(first, 'c', higher, when), /mercado fecha/)
    assert.throws(() => run(first, 'a', response, when), /mercado fecha/)
  }
  assert.equal(settle(first, 'a', 'o1').offers[0].updatedAt, league.deadline! - 1)
})

test('cobertura por um terceiro preserva os dois elencos e caixas até o aceite do vendedor', () => {
  const first = sent()
  const covered = run(first, 'c', { ...higher, want: ['a13', 'a12'] })
  assert.equal(first.offers[0].status, 'pending')
  assert.deepEqual(
    covered.offers.map((o) => o.status),
    ['outbid', 'pending'],
  )
  assert.equal(covered.offers[1].bidId, 'o1')
  assert.equal(covered.offers[0].outbidBy, 'o2')
  assert.equal(quote(covered.offers[1]).key, quote(first.offers[0]).key)
  assert.deepEqual(covered.offers[1].want, ['a13', 'a12'])
  assert.deepEqual(covered.teams, first.teams)
  assert.equal(covered.version, first.version + 1)
  for (const actor of ['b', 'c', 'd']) assert.throws(() => settle(covered, actor, 'o2'), GameError)
  for (const actor of ['b', 'd']) {
    assert.throws(() => run(covered, actor, { type: 'decline', offerId: 'o2' }), GameError)
    assert.throws(() => run(covered, actor, { type: 'cancel', offerId: 'o2' }), GameError)
    assert.throws(() => run(covered, actor, { ...order, parentId: 'o2' }), GameError)
  }
  const done = settle(covered, 'a', 'o2')
  assert.deepEqual(
    done.teams.map((t) => t.cash),
    [141e6, 100e6, 59e6, 100e6],
  )
  assert.ok(
    order.want.every((id) => done.teams[2].players.includes(id) && !done.teams[0].players.includes(id)),
  )
  assert.ok(done.teams.every((t) => t.lineup.length === 11 && t.lineup.every((id) => t.players.includes(id))))
  assert.throws(() => settle(done, 'a', 'o2'), GameError)
})

test('pacote, vendedor, liderança, saldo, propriedade, escalação e prazo são verificados no servidor', () => {
  const first = sent()
  const invalid: Partial<Quote>[] = [
    { money: 40e6 },
    { money: 40e6 - 1 },
    { money: 101e6 },
    { money: 40e6 + 0.01 },
    { money: -1, give: ['c5', 'c8'] },
    { give: ['b13'] },
    { give: ['c0'] },
    { to: 'b', want: ['b12', 'b13'] },
    { want: ['a13'] },
    { want: ['a11', 'a12'] },
    { want: ['a13', 'a13'] },
    { want: [], give: ['c11'], money: -50e6 },
    { bidId: 'missing' },
    { parentId: 'o1' },
  ]
  for (const patch of invalid) assert.throws(() => run(first, 'c', { ...higher, ...patch }), GameError)
  assert.throws(() => run(first, 'a', { ...higher, to: 'c', want: ['c1'] }), GameError)
  assert.throws(() => run(first, 'b', higher), GameError)
  assert.throws(() => run(first, 'b', { ...order, money: 50e6 }), GameError)
  assert.throws(() => run(first, 'e', higher), GameError)
  assert.throws(() => applyAction(first, higher, manager('c'), clubs, first.deadline!), GameError)
  const closed = tick(first, clubs, first.deadline!, () => 0.5)
  assert.equal(closed.offers[0].status, 'expired')
  assert.throws(() => applyAction(closed, higher, manager('c'), clubs, first.deadline! + 1), GameError)
  assert.deepEqual(
    first.offers.map((o) => o.status),
    ['pending'],
  )
})

test('jogadores oferecidos somam valor ao lance, e uma troca pura também pode vencer', () => {
  const first = sent()
  assert.throws(() => run(first, 'c', { ...higher, give: ['c11'], money: 15e6 }), /€ 40 mi/)
  const mixed = run(first, 'c', { ...higher, give: ['c11'], money: 15e6 + 1 })
  assert.equal(quote(mixed.offers[1]).value, 40e6 + 1)
  const swap = run(mixed, 'b', { ...higher, bidId: 'o2', give: ['b7', 'b8'], money: 0 })
  assert.deepEqual(
    swap.offers.map((o) => o.status),
    ['outbid', 'outbid', 'pending'],
  )
  assert.equal(quote(swap.offers[2]).value, 50e6)
  assert.deepEqual(
    swap.offers.map((o) => o.outbidBy),
    ['o2', 'o3', undefined],
  )
  const done = settle(swap, 'a', 'o3')
  assert.ok(done.teams.every((t) => t.cash === 100e6))
  assert.ok(done.teams[0].players.includes('b7') && done.teams[1].players.includes('a12'))
  assert.ok(done.teams[2].players.includes('c11'))
})

test('a compra manual do mesmo lote exige o maior preço e não interfere em pacotes diferentes', () => {
  const first = sent()
  const separate = run(first, 'b', { ...order, want: ['a12'] })
  assert.throws(() => run(separate, 'c', { ...order, want: ['a13', 'a12'] }), /€ 40 mi/)
  const next = run(separate, 'c', { ...order, want: ['a13', 'a12'], money: 40e6 + 1 })
  assert.equal(next.offers[2].bidId, 'o1')
  assert.deepEqual(
    next.offers.map((o) => o.status),
    ['outbid', 'pending', 'pending'],
  )
  assert.deepEqual(
    next.offers.map((o) => o.outbidBy),
    ['o3', undefined, undefined],
  )
  const done = settle(next, 'a', 'o3')
  assert.deepEqual(
    done.offers.map((o) => o.status),
    ['outbid', 'expired', 'accepted'],
  )
})

test('um clube pode oferecer o mesmo pacote a vários compradores e um terceiro deve cobrir o maior valor', () => {
  const sale: Quote = { type: 'offer', to: 'b', give: order.want, want: [], money: -40e6 }
  const first = run(open(), 'a', sale)
  const second = run(first, 'a', { ...sale, to: 'c', money: -45e6 })
  assert.ok(second.offers.every((o) => o.status === 'pending'))
  assert.equal(quote(second.offers[0]).seller, 'a')
  assert.equal(quote(second.offers[0]).buyer, 'b')
  assert.throws(() => run(second, 'd', higher), /€ 45 mi/)
  assert.throws(() => run(second, 'c', { ...higher, money: 50e6 }), GameError)
  const firstDeadline = bidDeadline(second, second.offers[0])
  assert.ok(firstDeadline < bidDeadline(second, second.offers[1]))
  assert.throws(
    () => run(second, 'd', { ...higher, bidId: 'o2', money: 50e6 }, firstDeadline),
    /prazo de lances/,
  )
  assert.equal(settle(second, 'b', 'o1').offers[0].status, 'accepted')
  const next = run(second, 'd', { ...higher, money: 50e6 })
  assert.deepEqual(
    next.offers.map((o) => o.status),
    ['outbid', 'outbid', 'pending'],
  )
  assert.equal(next.offers[2].to, 'a')
  assert.deepEqual(
    next.offers.map((o) => o.outbidBy),
    ['o3', 'o3', undefined],
  )
  assert.equal(quote(next.offers[2]).buyer, 'd')
})

test('contraproposta mantém a orientação da troca e desconta o dinheiro pago pelo vendedor', () => {
  const first = sent()
  const response: Quote = {
    type: 'offer',
    parentId: 'o1',
    to: 'b',
    give: ['a13', 'a12'],
    want: ['b9'],
    money: 6e6,
  }
  const counter = run(first, 'a', response)
  const original = quote(first.offers[0])
  const lot = quote(counter.offers[1])
  assert.equal(lot.key, original.key)
  assert.equal(lot.seller, 'a')
  assert.equal(lot.buyer, 'b')
  assert.equal(lot.value, 19e6)
  assert.throws(() => run(counter, 'c', { ...higher, bidId: 'o2', money: 19e6 }), /€ 19 mi/)
  const best = run(counter, 'c', { ...higher, bidId: 'o2', money: 20e6 })
  assert.deepEqual(
    best.offers.map((o) => o.status),
    ['countered', 'outbid', 'pending'],
  )
  assert.throws(() => run(best, 'b', { type: 'accept', offerId: 'o2' }), GameError)
  const negotiated = run(best, 'a', { ...response, parentId: 'o3', to: 'c', want: ['c9'], money: -5e6 })
  assert.equal(quote(negotiated.offers[3]).value, 30e6)
  assert.equal(quote(negotiated.offers[3]).key, original.key)
  const accepted = settle(negotiated, 'c', 'o4')
  assert.ok(accepted.teams[0].players.includes('c9'))
  assert.equal(accepted.teams[0].cash, 105e6)
})

test('oferta coberta não volta a valer com cancelamento, recusa ou nova tentativa baseada em ID antigo', () => {
  const covered = run(sent(), 'c', higher)
  for (const actor of ['b', 'd'])
    assert.throws(() => run(covered, actor, { ...higher, money: 60e6 }), /já foi coberto/)
  for (const type of ['accept', 'decline', 'cancel'] as const) {
    assert.throws(
      () => run(covered, type === 'cancel' ? 'b' : 'a', { type, offerId: 'o1' }),
      /já foi coberto/,
    )
  }
  assert.throws(
    () => run(covered, 'a', { ...order, parentId: 'o1', to: 'b', give: order.want, want: [], money: -45e6 }),
    /já foi coberto/,
  )
  for (const type of ['cancel', 'decline'] as const) {
    const ended = run(covered, type === 'cancel' ? 'c' : 'a', { type, offerId: 'o2' })
    assert.equal(ended.offers[0].status, 'outbid')
    assert.equal(ended.offers[1].status, type === 'cancel' ? 'cancelled' : 'declined')
    assert.deepEqual(ended.teams, covered.teams)
    assert.throws(() => run(ended, 'd', { ...higher, bidId: 'o2', money: 60e6 }), GameError)
    assert.equal(run(ended, 'd', order).offers[2].bidId, undefined)
  }
})
