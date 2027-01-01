import assert from 'node:assert/strict'
import { createECDH, createHash, randomBytes, randomUUID } from 'node:crypto'
import { test } from 'node:test'
import { NextRequest } from 'next/server'
import type { PushSubscription, RequestOptions } from 'web-push'

const uri = process.env.ARENA_TEST_MONGODB_URI
const dbName = 'arena_test_' + randomUUID().replaceAll('-', '')
const origin = 'https://arena.example.test'

function request(path: string, body: object, cookie = '') {
  return new NextRequest(origin + path, {
    method: 'POST',
    headers: { origin, cookie, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
}

function device(): PushSubscription {
  return {
    endpoint: 'https://fcm.googleapis.com/fcm/send/' + randomBytes(48).toString('base64url'),
    keys: {
      auth: randomBytes(16).toString('base64url'),
      p256dh: createECDH('prime256v1').generateKeys().toString('base64url'),
    },
  }
}

test(
  'MongoDB • push de ofertas respeita a conta, a sessão e o resultado do envio',
  { skip: !uri },
  async (t) => {
    Object.assign(process.env, {
      MONGODB_URI: uri,
      MONGODB_DB: dbName,
      APP_URL: origin,
      DEMO_MODE: 'false',
      SMTP_HOST: 'mail.example.test',
      SMTP_PORT: '587',
      SMTP_USER: 'test',
      SMTP_PASS: 'test',
      SMTP_FROM: 'arena@example.test',
    })
    const { database, disconnect, storeFor } = await import('../lib/db')
    const { game, showcase } = await import('../lib/server')
    const { pushSettings, sendOfferPush } = await import('../lib/push')
    const db = await database()
    assert.equal(db.databaseName, dbName)
    t.after(async () => {
      try {
        if (db.databaseName === dbName && /^arena_test_[a-f0-9]{32}$/.test(dbName)) await db.dropDatabase()
      } finally {
        await disconnect()
      }
    })

    const league = showcase()
    const store = await storeFor(false)
    assert.ok(await store.add(league))
    const [seller, buyer] = league.teams
    async function login({ id, name }: typeof seller.manager) {
      const token = randomUUID()
      const session = {
        _id: createHash('sha256').update(token).digest('hex'),
        profile: { id, name, email: id + '@example.test', trusted: true },
        scope: 'email',
        expiresAt: new Date(Date.now() + 60_000),
      }
      await db.collection<typeof session>('sessions').insertOne(session)
      return 'arena_session=' + token
    }
    const phone = await login(seller.manager)
    const tablet = await login(seller.manager)
    const other = await login(buyer.manager)
    const first = device()
    const second = device()
    const settings = (cookie: string, type: string, subscription?: PushSubscription) =>
      pushSettings(request('/api/push', { type, subscription, userId: buyer.manager.id }, cookie))
    const check = async (
      cookie: string,
      type: string,
      subscription: PushSubscription | undefined,
      enabled: boolean,
    ) => {
      const response = await settings(cookie, type, subscription)
      assert.equal(response.status, 200)
      const result = await response.json()
      assert.equal(result.enabled, enabled)
      assert.equal(result.privateKey, undefined)
      return result.publicKey as string
    }
    assert.equal((await settings('', 'subscribe', first)).status, 401)
    assert.equal(
      (await settings(phone, 'subscribe', { ...first, endpoint: 'https://push.example.test/id' })).status,
      400,
    )
    const key = await check(phone, 'status', undefined, false)
    assert.equal(Buffer.from(key, 'base64url').length, 65)
    assert.equal(await check(phone, 'subscribe', first, true), key)
    // Switching accounts on the same phone must stop notifications for the previous account.
    assert.equal(await check(other, 'status', first, false), key)
    await check(phone, 'status', first, false)
    assert.equal(await check(phone, 'subscribe', first, true), key)
    assert.equal(await check(phone, 'subscribe', first, true), key)
    assert.equal(await check(tablet, 'subscribe', second, true), key)
    await check(tablet, 'status', second, true)

    const events: {
      notice: Parameters<typeof sendOfferPush>[0]
      auth: Parameters<typeof sendOfferPush>[1]
    }[] = []
    const post = (cookie: string, body: object) =>
      game(request('/api/game', body, cookie), (notice, auth) => {
        events.push({ notice, auth })
      })
    const reserve = seller.players.find(
      (id) => !seller.lineup.includes(id) && !league.offers[0].want.includes(id),
    )
    assert.ok(reserve)
    const offer = {
      type: 'offer',
      leagueId: league.id,
      to: seller.clubId,
      give: [],
      want: [reserve],
      money: 10e6,
    }
    assert.equal((await post(other, { ...offer, money: 0 })).status, 400)
    assert.equal(events.length, 0)
    assert.equal((await post(other, offer)).status, 200)
    assert.equal(events.length, 1)
    const { notice, auth } = events[0]
    const saved = (await store.get(league.id))!.offers.at(-1)!
    assert.equal(saved.status, 'pending')
    assert.equal(notice.userId, seller.manager.id)
    assert.equal(notice.payload.offerId, saved.id)
    assert.equal(notice.payload.leagueId, league.id)
    assert.equal(auth.scope, 'email')
    assert.equal(auth.origin, origin)

    // No real delivery. Record calls outside the stub so swallowed provider errors cannot hide failed assertions.
    const deliver = async (statusCode?: number, scope = auth.scope) => {
      const calls: { subscription: PushSubscription; payload: string; options: RequestOptions }[] = []
      await sendOfferPush(notice, { ...auth, scope }, async (subscription, payload, options) => {
        calls.push({ subscription, payload, options })
        if (statusCode) throw Object.assign(new Error('Provedor de teste'), { statusCode })
      })
      for (const { payload, options } of calls) {
        assert.deepEqual(JSON.parse(payload), notice.payload)
        assert.equal(options.TTL, notice.ttl)
        assert.equal(options.vapidDetails?.publicKey, key)
      }
      return calls.map(({ subscription }) => subscription.endpoint).sort()
    }
    assert.deepEqual(await deliver(undefined, 'sandbox'), [])
    assert.deepEqual(await deliver(), [first.endpoint, second.endpoint].sort())
    assert.equal((await post(phone, { type: 'logout' })).status, 200)
    assert.equal(events.length, 1)
    assert.equal((await settings(phone, 'status', first)).status, 401)
    assert.deepEqual(await deliver(503), [second.endpoint])
    assert.deepEqual(await deliver(), [second.endpoint])
    await check(tablet, 'unsubscribe', second, false)
    assert.deepEqual(await deliver(), [])
    for (const status of [410, 404]) {
      await check(tablet, 'subscribe', second, true)
      assert.deepEqual(await deliver(status), [second.endpoint])
      assert.deepEqual(await deliver(), [])
      await check(tablet, 'status', second, false)
    }
  },
)
