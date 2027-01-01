import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { NextRequest } from 'next/server'
import type { Club, League, State } from '../lib/types'
import catalog from '../data/clubs.json'
import { applyAction } from '../lib/engine'
import { dealNotices } from '../lib/deal-notices'
import { bidDeadline } from '../lib/auction'

// Configure a fresh database before loading the server's connection module.
const uri = process.env.ARENA_TEST_MONGODB_URI
const dbName = 'arena_alerts_test_' + randomUUID().replaceAll('-', '')
const origin = 'http://localhost'
Object.assign(process.env, {
  MONGODB_URI: uri || '',
  MONGODB_DB: dbName,
  APP_URL: origin,
  DEMO_MODE: 'true',
  SMTP_HOST: '',
  SMTP_USER: '',
  SMTP_PASS: '',
  SMTP_PORT: '',
  SMTP_FROM: '',
})

const clubs = catalog as Club[]

async function scenario() {
  const { demoProfile } = await import('../lib/auth')
  const { showcase, readAlerts, visibleLeague } = await import('../lib/server')
  const seller = demoProfile('demo-marco')!
  const buyer = demoProfile('demo-rafael')!
  const rival = demoProfile('demo-ana')!
  const other = demoProfile('demo-livia')!
  const now = Date.now()
  const initial = showcase(now)
  const cover = (l: League, user: typeof buyer) => {
    const lead = l.offers.at(-1)!
    return applyAction(
      l,
      {
        type: 'offer',
        to: lead.to,
        want: lead.want,
        give: [],
        bidId: lead.id,
        money: lead.money + 1_000_000,
      },
      user,
      clubs,
      now + l.offers.length,
    )
  }
  const first = cover(initial, rival)
  const second = cover(first, other)
  return { seller, buyer, rival, other, now, initial, first, second, readAlerts, visibleLeague }
}

test('a demonstração abre com dois minutos para cobrir. O lance vencedor é público e a leitura é privada', async () => {
  const { initial, now, first, buyer, seller, rival, other, visibleLeague } = await scenario()
  assert.equal(initial.offers[0].createdAt, now)
  assert.equal(bidDeadline(initial, initial.offers[0]), now + 120_000)
  const alert = first.offers[0]
  assert.equal(alert.status, 'outbid')
  assert.equal(alert.outbidBy, first.offers[1].id)
  alert.seenBy = [alert.from, alert.to]
  const view = (viewer: typeof buyer | null) => visibleLeague(first, viewer).offers[0]
  assert.deepEqual(view(buyer).seenBy, [alert.from])
  assert.deepEqual(view(seller).seenBy, [alert.to])
  for (const viewer of [null, rival, other]) {
    assert.equal(view(viewer).outbidBy, alert.outbidBy)
    assert.ok(!Object.hasOwn(view(viewer), 'seenBy'))
  }
  assert.deepEqual(alert.seenBy, [alert.from, alert.to])
})

test('um lance novo entre leitura e gravação não perde dados nem ganha recibo por engano', async () => {
  const { first, second, seller, readAlerts } = await scenario()
  let record = first
  let attempts = 0
  const store = {
    async get() {
      return record
    },
    async replace(version: number, next: League) {
      if (++attempts === 1) record = second
      if (version !== record.version) return false
      record = next
      return true
    },
  }
  const id = first.offers[0].id
  const saved = await readAlerts(store, first.id, seller, [id, id])
  assert.equal(attempts, 2)
  const expected = structuredClone(second)
  expected.version++
  expected.offers[0].seenBy = [first.offers[0].to]
  assert.deepEqual(saved, expected)
  assert.equal(second.offers[0].seenBy, undefined)
  assert.equal(saved.offers[1].status, 'outbid')
  assert.ok(!Object.hasOwn(saved.offers[1], 'seenBy'))
  assert.equal(await readAlerts(store, first.id, seller, [id]), saved)
  assert.equal(attempts, 2)
})

test('não aceita uma leitura alheia ou parcial, nem marca uma oferta pendente', async () => {
  const { second, buyer, seller, other, readAlerts } = await scenario()
  const store = {
    async get() {
      return second
    },
    async replace() {
      return assert.fail('Nenhuma gravação era esperada')
    },
  }
  const [one, two, active] = second.offers
  for (const ids of [null, [], one.id, [5], [{}], ['']]) {
    await assert.rejects(readAlerts(store, second.id, buyer, ids), { status: 400 })
  }
  await assert.rejects(readAlerts(store, second.id, buyer, [one.id, two.id]), { status: 403 })
  await assert.rejects(readAlerts(store, second.id, other, [one.id]), { status: 403 })
  await assert.rejects(readAlerts(store, second.id, seller, [one.id, active.id]), { status: 409 })
  await assert.rejects(readAlerts(store, second.id, seller, ['missing']), { status: 404 })
  assert.ok(second.offers.every((o) => !o.seenBy))
})

test(
  'MongoDB • leituras concorrentes continuam privadas e persistem depois do fechamento',
  { skip: !uri },
  async (t) => {
    const { second, buyer, seller, rival } = await scenario()
    const { game } = await import('../lib/server')
    const { database, disconnect, storeFor } = await import('../lib/db')
    const db = await database()
    assert.equal(db.databaseName, dbName)
    t.after(async () => {
      try {
        if (db.databaseName === dbName && /^arena_alerts_test_[a-f0-9]{32}$/.test(dbName))
          await db.dropDatabase()
      } finally {
        await disconnect()
      }
    })
    const closed = applyAction(second, { type: 'close' }, seller, clubs)
    const store = await storeFor(true)
    assert.ok(await store.add(closed))
    const [one, two] = closed.offers
    const request = (persona: string, ids?: string[]) =>
      game(
        new NextRequest(origin + '/api/game?leagueId=' + closed.id, {
          method: ids ? 'POST' : 'GET',
          headers: { origin, 'content-type': 'application/json', cookie: 'arena_demo=' + persona },
          body: ids
            ? JSON.stringify({ type: 'readAlerts', offerIds: ids, leagueId: closed.id, clubId: one.from })
            : undefined,
        }),
      )
    const view = async (persona: string): Promise<State> => (await request(persona)).json()
    assert.equal((await request('guest', [one.id])).status, 401)
    assert.equal((await request(rival.id, [one.id])).status, 403)
    const responses = await Promise.all([
      request(buyer.id, [one.id]),
      request(seller.id, [one.id, two.id]),
      request(buyer.id, [one.id]),
    ])
    assert.ok(responses.every((r) => r.ok))
    const stored = (await store.get(closed.id))!
    assert.equal(stored.version, closed.version + 2)
    assert.equal(stored.status, 'closed')
    assert.deepEqual(stored.live, closed.live)
    assert.deepEqual(stored.teams, closed.teams)
    assert.deepEqual(stored.rounds, closed.rounds)
    assert.deepEqual(stored.offers[0].seenBy?.sort(), [one.from, one.to].sort())
    assert.deepEqual(stored.offers[1].seenBy, [two.to])
    assert.deepEqual((await view(seller.id)).league?.offers[0].seenBy, [one.to])
    assert.deepEqual((await view(buyer.id)).league?.offers[0].seenBy, [one.from])
    for (const persona of [rival.id, 'guest']) {
      assert.ok((await view(persona)).league?.offers.every((o) => !Object.hasOwn(o, 'seenBy')))
    }
  },
)

test('o aceite avisa somente os clubes de terceiros e ordena os avisos pela conclusão', async () => {
  const { second, seller, other, visibleLeague } = await scenario()
  const winner = second.offers.at(-1)!
  const at = bidDeadline(second, winner)
  const action = { type: 'accept', offerId: winner.id } as const
  assert.throws(() => applyAction(second, action, seller, clubs, at - 1))
  const settled = applyAction(second, action, seller, clubs, at)
  const deal = settled.offers.at(-1)!
  assert.equal(deal.updatedAt, at)
  assert.equal(deal.status, 'accepted')
  for (const { clubId } of settled.teams) {
    const expected = [deal.from, deal.to].includes(clubId) ? [] : [{ offer: deal, unread: true }]
    assert.deepEqual(dealNotices(second.offers, clubId), [])
    assert.deepEqual(dealNotices(settled.offers, clubId), expected)
  }
  assert.deepEqual(dealNotices(settled.offers, 'outro-campeonato'), [])
  for (const viewer of [null, seller, other]) {
    const publicDeal = visibleLeague(settled, viewer, at).offers.at(-1)!
    assert.equal(publicDeal.status, 'accepted')
    assert.ok(!Object.hasOwn(publicDeal, 'notifyClubs'))
    assert.ok(!Object.hasOwn(publicDeal, 'seenBy'))
  }
  const recipient = deal.notifyClubs![0]
  const legacy = { ...deal, id: 'legacy' }
  delete legacy.notifyClubs
  const latest = { ...deal, id: 'latest', createdAt: deal.createdAt - 1, updatedAt: at + 1 }
  assert.deepEqual(
    dealNotices([latest, legacy, deal], recipient).map((a) => a.offer.id),
    ['latest', deal.id],
  )
  assert.throws(() => applyAction(settled, action, seller, clubs, at + 1))
})

test('leituras de lances e transferências são privadas, atômicas e idempotentes', async () => {
  const { second, seller, other, buyer, rival, readAlerts, visibleLeague } = await scenario()
  const [one, two, winner] = second.offers
  let record = applyAction(
    second,
    { type: 'accept', offerId: winner.id },
    seller,
    clubs,
    bidDeadline(second, winner),
  )
  const store = {
    async get() {
      return record
    },
    async replace(version: number, next: League) {
      assert.equal(version, record.version)
      record = next
      return true
    },
  }
  for (const actor of [seller, other, { ...seller, id: 'outsider' }]) {
    await assert.rejects(readAlerts(store, record.id, actor, [winner.id]), { status: 403 })
  }
  await assert.rejects(readAlerts(store, record.id, buyer, [winner.id, two.id]), { status: 403 })
  assert.ok(record.offers.every((o) => !o.seenBy))
  const marked = await readAlerts(store, record.id, buyer, [winner.id, one.id, winner.id])
  assert.equal(await readAlerts(store, record.id, buyer, [winner.id]), marked)
  const notice = (viewer: typeof buyer, clubId: string) =>
    dealNotices(visibleLeague(record, viewer).offers, clubId)[0]
  assert.equal(notice(buyer, one.from).unread, false)
  assert.equal(notice(rival, two.from).unread, true)
  assert.deepEqual(notice(rival, two.from).offer.notifyClubs, [two.from])
  assert.ok(!Object.hasOwn(notice(rival, two.from).offer, 'seenBy'))
  await readAlerts(store, record.id, rival, [winner.id])
  assert.deepEqual(notice(buyer, one.from).offer.seenBy, [one.from])
  assert.deepEqual(notice(rival, two.from).offer.seenBy, [two.from])
  assert.ok(!Object.hasOwn(visibleLeague(record, seller).offers.at(-1)!, 'seenBy'))
  assert.ok(!Object.hasOwn(visibleLeague(record, null).offers.at(-1)!, 'seenBy'))
  assert.deepEqual(record.offers.at(-1)!.seenBy, [one.from, two.from])
  delete record.offers.at(-1)!.notifyClubs
  await assert.rejects(readAlerts(store, record.id, buyer, [winner.id]), { status: 403 })
})

test('uma vaga ou troca de treinador não entrega alertas antigos ao substituto', async () => {
  const { initial, seller, rival } = await scenario()
  const vacantId = initial.teams.find((t) => t.manager.id === rival.id)!.clubId
  const deal = initial.offers[0]
  const now = bidDeadline(initial, deal)
  const settle = (league: League) =>
    applyAction(league, { type: 'accept', offerId: deal.id }, seller, clubs, now)
  const remove = (league: League) =>
    applyAction(league, { type: 'removeParticipant', userId: rival.id }, seller, clubs, now)
  for (const vacant of [settle(remove(initial)), remove(settle(initial))]) {
    const filled = applyAction(
      vacant,
      { type: 'addParticipant', clubId: vacantId, manager: { id: 'new', name: 'Novo' } },
      seller,
      clubs,
      now,
    )
    assert.deepEqual(dealNotices(filled.offers, vacantId), [])
    assert.equal(filled.offers[0].status, 'accepted')
  }
})
