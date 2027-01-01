import test from 'node:test'
import assert from 'node:assert/strict'
import { footballIds, footballService, type FootballCache } from '../lib/football'
import clubs from '../data/clubs.json'
import { GET } from '../app/api/football/route'

function fixture() {
  let time = 100000
  const rows = new Map<string, NonNullable<Awaited<ReturnType<FootballCache['read']>>>>()
  const cache: FootballCache = {
    async read(id) {
      return rows.get(id) || null
    },
    async acquire(id, lease, now) {
      if ((rows.get(id)?.until ?? 0) > now) return false
      rows.set(id, { ...rows.get(id), _id: id, until: now + 30000, lease })
      return true
    },
    async finish(id, lease, until, snapshot) {
      const row = rows.get(id)
      if (row?.lease === lease) rows.set(id, { _id: id, until, snapshot: snapshot || row.snapshot })
    },
    async pause(until) {
      rows.set('quota', { _id: 'quota', until })
    },
  }
  return {
    service: (request: typeof fetch) =>
      footballService(
        async () => cache,
        request,
        () => time,
      ),
    advance(ms: number) {
      time += ms
    },
  }
}

const fakeKey = 'private-key-placeholder'
const squad = {
  team: { id: 541, logo: 'https://unknown.example/club.png' },
  players: ['Goalkeeper', 'Defender', 'Midfielder', 'Attacker'].map((position, index) => ({
    id: index + 1,
    position,
    name: 'Jogador ' + index,
    number: index || null,
    age: 25,
    photo: 'https://unknown.example/player.png',
  })),
}

test('Sem credenciais, os 32 clubes usam o catálogo local e IDs externos são recusados', async () => {
  process.env.API_FOOTBALL_KEY = ''
  assert.equal(new Set(Object.values(footballIds)).size, clubs.length)
  assert.deepEqual(Object.keys(footballIds).sort(), clubs.map((c) => c.id).sort())
  const query = (id: string) => GET(new Request('http://localhost/api/football?clubId=' + id))
  for (const c of clubs) {
    const body = await (await query(c.id)).json()
    assert.equal(body.source, 'local')
    assert.equal(body.configured, false)
    assert.equal(body.logo, c.logo)
    assert.equal(body.players.length, c.players.length)
    assert.equal(body.players[0].photo, c.players[0].photo)
    assert.equal(body.players[0].value, undefined)
  }
  assert.equal((await query('__proto__')).status, 404)
  assert.equal((await query('541')).status, 404)
})

test('Apenas uma chamada por clube em 24 h, URLs restritas e cache anterior em caso de falha', async () => {
  process.env.API_FOOTBALL_KEY = fakeKey
  const f = fixture()
  let count = 0
  const read = f.service(async (url, opts) => {
    count++
    assert.equal(url, 'https://v3.football.api-sports.io/players/squads?team=541')
    assert.equal(new Headers(opts?.headers).get('x-apisports-key'), fakeKey)
    if (count > 1) throw new Error(fakeKey)
    return Response.json({ errors: [], response: [squad] })
  })
  const [first, other] = await Promise.all([read('real-madrid'), read('real-madrid')])
  assert.deepEqual(first, other)
  assert.equal(first?.source, 'api-football')
  assert.deepEqual(
    first.players.map((p) => p.position),
    ['GOL', 'DEF', 'MEI', 'ATA'],
  )
  assert.equal(first.players[0].number, null)
  assert.equal(first.players[0].photo, 'https://media.api-sports.io/football/players/1.png')
  assert.equal(first.logo, 'https://media.api-sports.io/football/teams/541.png')
  f.advance(86_399_999)
  assert.deepEqual(await read('real-madrid'), first)
  assert.equal(count, 1)
  f.advance(2)
  const stale = await read('real-madrid')
  assert.equal(stale?.stale, true)
  assert.equal(stale.fetchedAt, first.fetchedAt)
  assert.equal(JSON.stringify(stale).includes(fakeKey), false)
  await read('real-madrid')
  assert.equal(count, 2)
})

test('Respostas inválidas e falhas do banco preservam o catálogo sem expor erros internos', async () => {
  process.env.API_FOOTBALL_KEY = fakeKey
  for (const row of [
    { ...squad, team: { id: 42 } },
    { ...squad, players: [] },
    { ...squad, players: [null] },
  ]) {
    const read = fixture().service(async () => Response.json({ response: [row] }))
    assert.equal((await read('real-madrid'))?.source, 'local')
  }
  const read = footballService(
    async () => {
      throw new Error(fakeKey)
    },
    async () => assert.fail(),
  )
  const body = await read('arsenal')
  assert.equal(body?.stale, true)
  assert.equal(JSON.stringify(body).includes(fakeKey), false)
})

test('Limites no HTTP e em errors suspendem chamadas também para outros clubes', async () => {
  process.env.API_FOOTBALL_KEY = fakeKey
  for (const status of [200, 429]) {
    const f = fixture()
    let calls = 0
    const read = f.service(async () => {
      calls++
      return Response.json({ errors: status === 200 ? { rateLimit: fakeKey } : [] }, { status })
    })
    const result = await read('real-madrid')
    assert.equal(result?.source, 'local')
    assert.equal(result.stale, true)
    assert.equal(JSON.stringify(result).includes(fakeKey), false)
    await read('inter')
    assert.equal(calls, 1)
    f.advance(3_600_001)
    await read('inter')
    assert.equal(calls, 2)
  }
})
