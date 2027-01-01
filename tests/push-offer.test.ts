import assert from 'node:assert/strict'
import test from 'node:test'
import clubs from '../data/clubs.json'
import { offerPush } from '../lib/push-offer'
import type { League, Offer } from '../lib/types'

const now = 1_800_000_000_000
const [a, b, c] = clubs
const [target] = b.players

function market(changes: Partial<Offer> = {}): League {
  return {
    id: 'league-1',
    name: 'Copa Arena',
    ownerId: 'user-2',
    budget: 100_000_000,
    windowHours: 2,
    createdAt: now - 1000,
    status: 'open',
    deadline: now + 7_200_000,
    rounds: [],
    version: 1,
    teams: [a, b, c].map((club, i) => ({
      clubId: club.id,
      manager: { id: `user-${i}`, name: `Privado ${i}` },
      cash: 100_000_000,
      players: club.players.map((p) => p.id),
      lineup: [],
    })),
    offers: [
      {
        id: 'o2',
        from: a.id,
        to: b.id,
        give: [],
        want: [target.id],
        money: 12_500_000,
        createdAt: now,
        status: 'pending',
        ...changes,
      },
    ],
  }
}

test('somente o gestor do clube destinatário recebe a oferta, sem dados de conta no texto', () => {
  assert.deepEqual(offerPush(market(), 'o2', now), {
    userId: 'user-1',
    ttl: 3600,
    payload: {
      title: `Nova oferta para ${b.name}`,
      body: `${a.name} oferece € 12,5 mi por ${target.shortName} · Copa Arena`,
      leagueId: 'league-1',
      offerId: 'o2',
    },
  })
})

test('contraproposta de venda inverte o destinatário e pede o dinheiro em troca do jogador', () => {
  const league = market({
    parentId: 'o1',
    from: b.id,
    to: a.id,
    give: [target.id],
    want: [],
    money: -20_000_000,
  })
  const push = offerPush(league, 'o2', now)
  assert.equal(push?.userId, 'user-0')
  assert.equal(push?.payload.title, `Contraproposta para ${a.name}`)
  assert.equal(push?.payload.body, `${b.name} oferece ${target.shortName} por € 20 mi · Copa Arena`)
})

test('cobertura com troca e dinheiro avisa o vendedor e resume múltiplos jogadores', () => {
  const [first, second] = c.players
  const league = market({ bidId: 'o1', from: c.id, give: [first.id, second.id] })
  const push = offerPush(league, 'o2', now)
  assert.equal(push?.userId, 'user-1')
  assert.equal(push?.payload.title, `Novo lance para ${b.name}`)
  assert.equal(
    push?.payload.body,
    `${c.name} oferece ${first.shortName} e mais 1 + € 12,5 mi por ${target.shortName} · Copa Arena`,
  )
})

test('troca direta omite dinheiro e nunca mostra um identificador de jogador desconhecido', () => {
  const league = market({ give: ['unknown-id'], money: 0 })
  assert.equal(
    offerPush(league, 'o2', now)?.payload.body,
    `${a.name} oferece 1 jogador por ${target.shortName} · Copa Arena`,
  )
})

test('o prazo do push não ultrapassa o fechamento da janela', () => {
  const league = market()
  league.deadline = now + 35_900
  assert.equal(offerPush(league, 'o2', now)?.ttl, 35)
  assert.equal(offerPush(league, 'o2', league.deadline), undefined)
  assert.equal(offerPush({ ...league, deadline: null }, 'o2', now), undefined)
  assert.equal(offerPush({ ...league, status: 'closed' }, 'o2', now), undefined)
})

test('ignora proposta inexistente, resolvida ou envolvendo clube sem participante', () => {
  assert.equal(offerPush(market(), 'o1', now), undefined)
  for (const status of ['declined', 'accepted', 'outbid', 'countered', 'expired', 'cancelled'] as const) {
    assert.equal(offerPush(market({ status }), 'o2', now), undefined)
  }
  for (const i of [0, 1]) {
    const league = market()
    league.teams[i].manager.id = ''
    assert.equal(offerPush(league, 'o2', now), undefined)
  }
})
