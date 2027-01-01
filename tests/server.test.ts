import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash, randomUUID } from 'node:crypto'
import { NextRequest } from 'next/server'
import { bidDeadline } from '../lib/auction'
import type { State } from '../lib/types'

const uri = process.env.ARENA_TEST_MONGODB_URI
const dbName = 'arena_test_' + randomUUID().replaceAll('-', '')
process.env.MONGODB_URI = uri || ''
process.env.MONGODB_DB = dbName
for (const k of ['SMTP_HOST', 'SMTP_USER', 'SMTP_PASS', 'SMTP_FROM', 'SMTP_PORT']) process.env[k] = ''
process.env.APP_URL = 'http://localhost:3000'
process.env.DEMO_MODE = 'true'
process.env.CRON_SECRET = randomUUID()

function req(body?: object, cookie = '', origin = 'http://localhost:3000') {
  return new NextRequest('http://localhost:3000/api/game', {
    method: body ? 'POST' : 'GET',
    headers: { 'Content-Type': 'application/json', host: 'localhost:3000', origin, cookie },
    body: body ? JSON.stringify(body) : undefined,
  })
}

test('Exibição local, acesso externo somente leitura e proteção de origem', async () => {
  const { game, showcase } = await import('../lib/server')
  const { mode } = await import('../lib/auth')
  const league = showcase()
  assert.equal(league.teams.length, 8)
  assert.equal(league.rounds.filter((r) => r.playedAt).length, 2)
  assert.equal(league.offers[0].status, 'pending')
  assert.equal(league.offers[0].to, 'real-madrid')
  assert.equal(mode(req()).demo, true)
  const remote = new NextRequest('https://arena.example.org/api/game')
  const state: State = await (await game(remote)).json()
  assert.equal(state.demo, false)
  assert.ok(typeof state.serverNow === 'number' && state.serverNow <= Date.now())
  assert.equal(state.user, null)
  assert.equal(state.league?.offers.length, 1)
  assert.equal(state.league?.offers[0].status, 'pending')
  assert.equal(state.league?.offers[0].from, league.offers[0].from)
  assert.deepEqual(state.league?.offers[0].want, league.offers[0].want)
  assert.ok(!JSON.stringify(state).includes('@demo.local'))
  const forged = await game(req({ type: 'logout' }, '', 'https://arena.example.org'))
  assert.equal(forged.status, 403)
})

test('espectadores e terceiros veem o histórico de propostas sem os dados de conta dos treinadores', async () => {
  const { showcase, visibleLeague } = await import('../lib/server')
  const { demoProfile } = await import('../lib/auth')
  const league = showcase()
  const original = league.offers[0]
  original.status = 'outbid'
  league.offers.push({
    ...original,
    id: 'o2',
    from: league.teams[1].clubId,
    money: original.money + 1,
    bidId: original.id,
    status: 'pending',
  })
  // Older documents may carry properties no longer declared on Manager.
  Object.assign(league.teams[0].manager, {
    email: 'private@example.com',
    picture: 'private-photo',
    admin: true,
  })
  for (const viewer of [null, demoProfile('demo-livia'), demoProfile('demo-marco')]) {
    const visible = visibleLeague(league, viewer)
    assert.deepEqual(visible.offers, league.offers)
    assert.deepEqual(Object.keys(visible.teams[0].manager).sort(), ['id', 'name'])
    assert.ok(!JSON.stringify(visible).includes('private'))
  }
})

test('SMTP desabilita perfis fictícios, mesmo durante a configuração parcial', async () => {
  const { mode } = await import('../lib/auth')
  process.env.SMTP_HOST = 'mail.example.test'
  try {
    assert.equal(mode(req()).demo, false)
    assert.equal(mode(req()).emailAuth, false)
    Object.assign(process.env, {
      SMTP_USER: 'test',
      SMTP_PASS: 'test',
      SMTP_PORT: '587',
      SMTP_FROM: 'arena@example.test',
    })
    assert.equal(mode(req()).emailAuth, true)
    assert.equal(mode(req()).demo, false)
  } finally {
    for (const k of ['SMTP_HOST', 'SMTP_USER', 'SMTP_PASS', 'SMTP_FROM', 'SMTP_PORT']) process.env[k] = ''
  }
})

test(
  'MongoDB • permissões, privacidade, concorrência e fechamento por agendador',
  { skip: !uri },
  async (t) => {
    const { game, cron } = await import('../lib/server')
    const { database, disconnect } = await import('../lib/db')
    const db = await database()
    assert.equal(db.databaseName, dbName)
    t.after(async () => {
      try {
        if (db.databaseName === dbName && /^arena_test_[a-f0-9]{32}$/.test(dbName)) await db.dropDatabase()
      } finally {
        await disconnect()
      }
    })
    const post = (body: object, cookie = '') => game(req(body, cookie))
    const state: State = await (await game(req())).json()
    assert.equal(state.user?.admin, true)
    assert.equal(state.league?.offers.length, 1)
    const leagueId = state.league!.id
    const switched = await post({ type: 'demo', userId: 'demo-ana' })
    const ana = switched.headers.get('set-cookie')!.split(';')[0]
    const peer: State = await switched.json()
    assert.deepEqual(peer.league?.offers, state.league!.offers)
    assert.equal(peer.creators, undefined)
    assert.ok(!JSON.stringify(peer.league).includes('@demo.local'))
    const grant = { type: 'grant', email: 'ana@demo.local' }
    assert.equal((await post(grant, ana)).status, 403)
    const create = {
      type: 'create',
      name: 'Liga de teste',
      budget: 30_000_000,
      windowHours: 3,
      bidMinutes: 5,
      clubId: 'inter',
    }
    assert.equal((await post(create, ana)).status, 403)
    assert.equal((await post(grant)).status, 200)
    const created: State = await (await post(create, ana)).json()
    assert.equal(created.league?.teams[0].cash, create.budget)
    assert.equal(created.league?.bidMinutes, create.bidMinutes)
    assert.equal((await post({ type: 'join', leagueId: created.league!.id, clubId: 'inter' })).status, 409)
    await post({ ...grant, type: 'revoke' })
    assert.equal((await post(create, ana)).status, 403)
    const collection = db.collection('demo_leagues')
    // Advance one bid in the isolated test database without sleeping or changing the market deadline.
    const elapse = async (id: string) => {
      const duration = bidDeadline(state.league!, { createdAt: 0 })
      const aged = await collection.updateOne(
        { id: leagueId, 'offers.id': id },
        { $set: { 'offers.$.createdAt': Date.now() - duration - 1000 } },
      )
      assert.equal(aged.modifiedCount, 1)
    }
    const accept = { type: 'accept', leagueId, offerId: state.league!.offers[0].id }
    assert.equal((await post(accept, ana)).status, 403)
    assert.equal((await post(accept)).status, 409)
    await elapse(accept.offerId)
    const replies = await Promise.all([post(accept), post(accept)])
    assert.deepEqual(replies.map((res) => res.status).sort(), [200, 409])
    const saved: State = await replies.find((res) => res.ok)!.json()
    assert.equal(
      saved.league!.teams.reduce((sum, team) => sum + team.cash, 0),
      1_200_000_000,
    )
    const read = async () => {
      const start = Date.now()
      const result: State = await (
        await game(new NextRequest('http://localhost:3000/api/game?leagueId=' + leagueId))
      ).json()
      assert.ok(result.serverNow! >= start && result.serverNow! <= Date.now())
      return result.league!
    }
    // Both bidders saw the same leader. Whichever request loses the version race must
    // explicitly review the new offer instead of silently bidding on a different ID.
    const seller = saved.league!.teams.find((team) => team.manager.id === state.user!.id)!
    const reserve = seller.players.find((id) => !seller.lineup.includes(id))!
    assert.ok(reserve)
    const offer = { type: 'offer', leagueId, to: seller.clubId, want: [reserve], give: [], money: 10e6 }
    const original = await post(offer, ana)
    assert.equal(original.status, 200)
    const opening: State = await original.json()
    const bidId = opening.league!.offers.at(-1)!.id
    const bidders = await Promise.all(
      ['demo-livia', 'demo-bruno'].map(async (userId) => {
        const login = await post({ type: 'demo', leagueId, userId })
        assert.equal(login.status, 200)
        const profile: State = await login.json()
        assert.equal(profile.user?.id, userId)
        assert.equal(profile.league!.offers.at(-1)!.id, bidId)
        return {
          cookie: login.headers.get('set-cookie')!.split(';')[0],
          clubId: profile.league!.teams.find((team) => team.manager.id === userId)!.clubId,
        }
      }),
    )
    const bids = await Promise.all(
      bidders.map(({ cookie }, i) => post({ ...offer, bidId, money: (11 + i) * 1e6 }, cookie)),
    )
    assert.deepEqual(bids.map((r) => r.status).sort(), [200, 409])
    const winner = bids.findIndex((r) => r.ok)
    const afterBid = await read()
    assert.equal(afterBid.version, opening.league!.version + 1)
    assert.equal(afterBid.offers.find((o) => o.id === bidId)?.status, 'outbid')
    const replacements = afterBid.offers.filter((o) => o.bidId === bidId)
    assert.equal(replacements.length, 1)
    assert.equal(afterBid.offers.find((o) => o.id === bidId)?.outbidBy, replacements[0].id)
    assert.equal(replacements[0].status, 'pending')
    assert.equal(replacements[0].from, bidders[winner].clubId)
    assert.equal(replacements[0].money, (11 + winner) * 1e6)
    assert.deepEqual(afterBid.teams, saved.league!.teams)
    const retry = await post({ ...offer, bidId, money: 15e6 }, bidders[1 - winner].cookie)
    assert.equal(retry.status, 409)
    assert.equal((await read()).version, afterBid.version)
    const finalAccept = { ...accept, offerId: replacements[0].id }
    assert.equal((await post(finalAccept)).status, 409)
    await elapse(finalAccept.offerId)
    const lateOffer = { ...offer, money: 15e6 }
    const loser = bidders[1 - winner].cookie
    assert.equal((await post({ ...lateOffer, bidId: finalAccept.offerId }, loser)).status, 409)
    assert.equal((await post(lateOffer, loser)).status, 409)
    const matured = await read()
    assert.equal(matured.version, afterBid.version)
    assert.equal(matured.offers.at(-1)!.status, 'pending')
    assert.deepEqual(matured.teams, afterBid.teams)
    assert.equal((await post(finalAccept)).status, 200)
    assert.equal((await read()).offers.at(-1)!.status, 'accepted')
    await collection.updateOne({ id: leagueId }, { $set: { deadline: Date.now() - 100 } })
    assert.equal((await cron(req())).status, 401)
    const job = req()
    job.headers.set('authorization', 'Bearer ' + process.env.CRON_SECRET)
    assert.deepEqual(await (await cron(job)).json(), { processed: 1 })
    const result = await collection.findOne({ id: leagueId })
    assert.equal(result?.status, 'closed')
    assert.equal(result?.rounds.filter((r: { playedAt: number }) => r.playedAt).length, 2)
    assert.equal(result?.live.round, 3)
    assert.ok(result?.rounds[2].matches[0].events.length)
    const live = await read()
    assert.equal(live.live?.remaining, 2)
    assert.equal(live.rounds[2].matches[0].hg, undefined)
    assert.equal(live.rounds[3].matches[0].events, undefined)
    assert.equal((await post({ type: 'reopen', leagueId })).status, 409)
    assert.equal((await post({ type: 'close', leagueId }, ana)).status, 403)
    assert.equal((await post({ type: 'lineup', leagueId, players: live.teams[0].lineup })).status, 409)
    assert.deepEqual(await (await cron(job)).json(), { processed: 0 })
    const expire = async () => {
      const at = Date.now() - 100
      await collection.updateOne(
        { id: leagueId },
        { $set: { deadline: at, 'live.endsAt': at, 'live.startsAt': at - 300_000 } },
      )
    }
    await expire()
    assert.deepEqual(await (await cron(job)).json(), { processed: 1 })
    const second = await read()
    assert.equal(second.live?.round, 4)
    assert.equal(second.rounds[2].matches[0].hg, result?.rounds[2].matches[0].hg)
    assert.equal(second.rounds[3].matches[0].hg, undefined)
    await expire()
    const reopened = await read()
    assert.equal(reopened.status, 'open')
    assert.equal(reopened.live, undefined)
    assert.equal(reopened.rounds.filter((r) => r.playedAt).length, 4)
    const manual: State = await (await post({ type: 'close', leagueId })).json()
    assert.equal(manual.league?.live?.round, 5)
    assert.equal(manual.league?.rounds[4].matches[0].hg, undefined)
    assert.ok(manual.serverNow! >= manual.league!.live!.startsAt)
    const bye = await post({ type: 'logout' })
    assert.equal((await bye.json()).user, null)
    assert.equal((await post(create, bye.headers.get('set-cookie')!.split(';')[0])).status, 401)
  },
)

test(
  'MongoDB • acessos da liga usam apenas contas verificadas no ambiente ativo',
  { skip: !uri },
  async (t) => {
    const { game } = await import('../lib/server')
    const { database, disconnect } = await import('../lib/db')
    const db = await database()
    assert.equal(db.databaseName, dbName)
    const env = {
      SMTP_HOST: 'mail.example.test',
      SMTP_USER: 'test',
      SMTP_PASS: 'test',
      SMTP_PORT: '587',
      SMTP_FROM: 'arena@example.test',
      ADMIN_EMAILS: 'creator@example.test',
    }
    const previous = new Map(Object.keys(env).map((k) => [k, process.env[k]]))
    t.after(async () => {
      for (const [key, value] of previous) {
        if (value === undefined) delete process.env[key]
        else process.env[key] = value
      }
      try {
        if (db.databaseName === dbName && /^arena_test_[a-f0-9]{32}$/.test(dbName)) await db.dropDatabase()
      } finally {
        await disconnect()
      }
    })
    Object.assign(process.env, env)
    const digest = (text: string) => createHash('sha256').update(text).digest('hex')
    const users = db.collection<{ _id: string; id: string; email: string; name: string }>('users')
    const email = 'tecnico@example.test'
    await users.insertMany([
      { _id: 'sandbox:' + digest(email), id: 'wrong', name: 'Conta de teste', email },
      { _id: 'email:' + digest(email), id: 'active', name: 'Treinador', email },
    ])
    const token = randomUUID()
    const session = {
      _id: digest(token),
      profile: { id: 'principal', name: 'Criador', email: env.ADMIN_EMAILS, trusted: true },
      scope: 'email',
      expiresAt: new Date(Date.now() + 60000),
    }
    await db.collection<typeof session>('sessions').insertOne(session)
    const post = (body: object) => game(req(body, 'arena_session=' + token))
    const created: State = await (
      await post({ type: 'create', name: 'Torneio', budget: 30000000, windowHours: 4, clubId: 'inter' })
    ).json()
    const leagueId = created.league!.id
    const forged = { id: 'invalid', name: 'Alterado' }
    assert.equal((await post({ type: 'addOwner', leagueId, manager: forged })).status, 400)
    assert.equal((await post({ type: 'addOwner', leagueId, userId: 'active' })).status, 409)
    const promoted: State = await (
      await post({ type: 'addOwner', leagueId, email: email.toUpperCase(), manager: forged })
    ).json()
    assert.deepEqual(promoted.league?.coOwners, [{ id: 'active', name: 'Treinador' }])
    const { storeFor } = await import('../lib/db')
    assert.equal((await (await storeFor(false)).list('active')).find((l) => l.id === leagueId)?.joined, true)
    const added: State = await (
      await post({ type: 'addParticipant', leagueId, email, clubId: 'barcelona', manager: forged })
    ).json()
    assert.deepEqual(added.league?.teams[1].manager, { id: 'active', name: 'Treinador' })
    const changed: State = await (await post({ type: 'transfer', leagueId, email })).json()
    assert.equal(changed.league?.ownerId, 'active')
    assert.equal(changed.league?.coOwners?.length, 0)
    assert.equal((await post({ type: 'addOwner', leagueId, email: 'unknown@example.test' })).status, 403)
  },
)
