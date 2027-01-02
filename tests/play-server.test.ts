import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'
import { NextRequest } from 'next/server'
import type { League } from '../lib/types'
import { fixtureClock, GAME_MS, SIMULATION_MS, takeoverEndsAt } from '../lib/fixture-clock'

test('assumir uma partida mantém o minuto e joga o restante sem acelerar', () => {
  const kickoff = 4000
  assert.equal(GAME_MS, 600_000)
  assert.equal(SIMULATION_MS, 300_000)
  assert.equal(takeoverEndsAt(kickoff, kickoff), kickoff + 600_000)
  for (const elapsed of [0, 3_334, 15_013, 60_000, 150_000, 289_000, 299_999]) {
    const start = kickoff + elapsed
    const end = takeoverEndsAt(kickoff, start)
    const before = fixtureClock(kickoff, start)
    const after = fixtureClock(kickoff, start, end)
    assert.equal(before.playhead, after.playhead)
    assert.equal(after.remaining, before.remaining * 2)
    assert.equal(fixtureClock(kickoff, end - 1, end).finished, false)
    assert.equal(fixtureClock(kickoff, end, end).finished, true)
  }
  assert.equal(fixtureClock(kickoff, kickoff + 300_000).finished, true)
  const first = fixtureClock(kickoff, kickoff + 300_000, kickoff + GAME_MS)
  assert.equal(first.playhead, 45)
  assert.equal(first.remaining, 300_000)
})

const uri = process.env.ARENA_TEST_MONGODB_URI
const origin = 'http://localhost:3000'

function request(path: string, manager: string, body: object) {
  return new NextRequest(origin + path, {
    method: 'POST',
    headers: {
      host: 'localhost:3000',
      origin,
      cookie: 'arena_demo=' + manager,
      'content-type': 'application/json',
    },
    body: JSON.stringify(body),
  })
}

test(
  'MongoDB • dois técnicos jogam a mesma partida e só o servidor publica o resultado',
  {
    skip: !uri,
  },
  async (t) => {
    const dbName = 'arena_test_' + randomUUID().replaceAll('-', '')
    Object.assign(process.env, {
      MONGODB_URI: uri,
      MONGODB_DB: dbName,
      APP_URL: origin,
      DEMO_MODE: 'true',
      SMTP_HOST: '',
      SMTP_USER: '',
      SMTP_PASS: '',
      SMTP_PORT: '',
      SMTP_FROM: '',
    })
    const { database, storeFor, disconnect } = await import('../lib/db')
    const { game, refresh, showcase, visibleLeague } = await import('../lib/server')
    const { play } = await import('../lib/play-server')
    const { advance, LAST_TICK, report } = await import('../lib/play-room')
    const db = await database()
    assert.equal(db.databaseName, dbName)
    t.after(async () => {
      try {
        if (db.databaseName === dbName && /^arena_test_[a-f0-9]{32}$/.test(dbName)) await db.dropDatabase()
      } finally {
        await disconnect()
      }
    })

    const store = await storeFor(true)
    const league = showcase()
    const leagueId = league.id
    assert.ok(await store.add(league))
    const closed = await game(request('/api/game', 'demo-marco', { leagueId, type: 'close' }))
    assert.equal(closed.status, 200)
    const original = await refresh(store, leagueId)
    const { round, startsAt, endsAt } = original.live!
    const games = (l: League) => l.rounds.find((r) => r.number === round)!.matches
    const [match, simulated, later] = games(original)
    const { home, away } = match
    const manager = (id: string) => league.teams.find((team) => team.clubId === id)!.manager.id
    const host = manager(home)
    const visitor = manager(away)
    const outsider = manager(simulated.home)
    const fixture = { leagueId, home, round, startsAt }
    const input = { x: 1, y: 1, sprint: true }
    const drive = { command: 'drive', device: 'phone-home', input }
    const post = (id: string, body: object) => play(request('/api/play', id, { ...fixture, ...body }))
    const read = async (id: string, body: object) => {
      const response = await post(id, body)
      assert.equal(response.status, 200)
      const data = await response.json()
      assert.doesNotMatch(JSON.stringify(data), /phone-home|phone-away|"controls"|"device"|"playRevision"/)
      return data
    }

    // Fix time so concurrent requests and slower CI machines share the same 20 Hz tick.
    let now = startsAt + 60_000
    t.mock.method(Date, 'now', () => now)
    assert.equal((await read('guest', { command: 'watch' })).game, null)
    assert.equal((await post('guest', drive)).status, 401)
    assert.equal((await post(outsider, { ...drive, clubId: home })).status, 403)
    assert.equal((await post(host, { ...drive, startsAt: startsAt - 1 })).status, 409)
    assert.equal((await post(host, { ...drive, round: round - 1 })).status, 409)
    for (const invalid of [{ x: 2 }, { sprint: 1 }, { power: 1.1 }, { action: 'goal' }]) {
      assert.equal((await post(host, { ...drive, input: { ...input, ...invalid } })).status, 400)
    }
    assert.equal((await store.get(leagueId))?.plays, undefined)

    // Only the 18 minutes that have already been broadcast survive the takeover.
    const past = match.goals!.filter((goal) => goal.minute <= 18)
    const score = [home, away].map((clubId) => past.filter((goal) => goal.team === clubId).length)
    const first = await read(host, {
      ...drive,
      side: 1,
      score: [99, 0],
      tick: LAST_TICK,
      input: { ...input, score: [99, 0], events: [{ type: 'goal' }] },
    })
    assert.deepEqual(first.human, [true, false])
    assert.equal(first.game.tick, 2400)
    assert.deepEqual(first.game.score, score)
    assert.deepEqual(
      first.game.events,
      match.events!.filter((event) => event.minute <= 18),
    )
    const snapshot = (await store.get(leagueId))!
    const room = snapshot.plays![home]
    const pad = room.controls[0]!.pad
    assert.ok(Math.abs(Math.hypot(pad.x, pad.y) - 1) < 1e-9)
    assert.deepEqual(Object.keys(pad).sort(), ['sprint', 'x', 'y'])
    assert.equal(snapshot.version, original.version + 1)
    const playedEnd = startsAt + 540_000
    assert.equal(snapshot.deadline, playedEnd)
    assert.equal(snapshot.live!.endsAt, playedEnd)
    assert.equal(room.playEndsAt, playedEnd)
    assert.equal(snapshot.live!.startsAt, startsAt)
    assert.equal(await store.replace(original.version, original), false)

    // Racing updates cannot erase the other side or resurrect an older control state.
    await Promise.all([
      read(host, drive),
      read(visitor, { ...drive, device: 'phone-away', input: { ...input, x: -1 } }),
    ])
    assert.equal(await store.savePlay(leagueId, snapshot.version, round, home, room), false)
    const combined = (await store.get(leagueId))!
    assert.equal(combined.version, snapshot.version)
    assert.ok(combined.playRevision! > snapshot.playRevision!)
    assert.deepEqual(
      combined.plays![home].controls.map((c) => c?.device),
      ['phone-home', 'phone-away'],
    )
    now += 250
    const watched = await read('guest', { command: 'watch' })
    assert.deepEqual(watched.human, [true, true])
    assert.equal(watched.game.tick, 2405)
    const compact = await read('guest', { command: 'watch', compact: true })
    assert.deepEqual(compact.human, watched.human)
    assert.deepEqual(
      compact.motion,
      combined.plays![home].controls.map((c) => [c!.pad.x, c!.pad.y, 1]),
    )
    assert.equal(compact.game.tick, watched.game.tick)
    assert.equal((await store.get(leagueId))!.playRevision, combined.playRevision)
    const view = visibleLeague(combined, null, now)
    assert.equal(view.plays, undefined)
    assert.equal(view.playRevision, undefined)
    assert.equal(games(view)[0].interactive, true)
    assert.equal(games(view)[0].playEndsAt, playedEnd)
    assert.equal(games(view)[1].playEndsAt, undefined)
    assert.equal(games(view)[0].hg, undefined)
    assert.deepEqual(games(view)[0].events, watched.game.events)

    const release = (device: string) => read(host, { command: 'release', device })
    assert.deepEqual((await release('old-phone')).human, [true, true])
    assert.deepEqual((await release('phone-home')).human, [false, true])
    now += 1500
    assert.deepEqual((await read('guest', { command: 'watch' })).human, [false, false])
    assert.deepEqual((await read('guest', { command: 'watch', compact: true })).motion, [null, null])

    // A later takeover cannot shorten this round, nor can the extra time on
    // another pitch extend a pure simulation or put its result back in play.
    now = startsAt + 150_000
    const other = await read(manager(later.home), { ...drive, home: later.home })
    assert.equal(other.game.tick, 6000)
    const laterEnd = startsAt + 450_000
    const both = (await store.get(leagueId))!
    assert.equal(both.plays![later.home].playEndsAt, laterEnd)
    assert.equal(both.deadline, playedEnd)
    now = endsAt
    const half = await refresh(store, leagueId, now)
    assert.equal(half.live!.round, round)
    assert.equal(half.plays![home].game.tick, 7200)
    assert.equal(half.plays![later.home].game.tick, 9000)
    assert.deepEqual(games(visibleLeague(half, null, now))[1].goals, simulated.goals)
    assert.equal((await post(outsider, { ...drive, home: simulated.home })).status, 409)
    now = laterEnd
    assert.equal((await post(manager(later.home), { ...drive, home: later.home })).status, 409)
    const frozen = await read('guest', { command: 'watch', home: later.home })
    assert.equal(frozen.game.tick, LAST_TICK)
    const active = await read(host, drive)
    assert.equal(active.game.tick, 10_200)
    const latest = (await store.get(leagueId))!
    const expected = advance(structuredClone(latest.plays![home]), LAST_TICK)
    now = playedEnd
    assert.equal((await post(host, drive)).status, 409)
    const done = await refresh(store, leagueId, now)
    const [played, untouched] = games(done)
    assert.equal(done.plays, undefined)
    assert.equal(done.live?.round, round + 1)
    assert.equal(done.rounds.find((r) => r.number === round)?.playedAt, playedEnd)
    assert.equal(done.live?.startsAt, playedEnd)
    assert.equal(done.live?.endsAt, playedEnd + SIMULATION_MS)
    assert.deepEqual(games(done)[2].events, frozen.game.events)
    assert.equal(played.interactive, true)
    assert.deepEqual([played.hg, played.ag], expected.score)
    assert.deepEqual(played.goals, report(expected).goals)
    assert.deepEqual(played.events, expected.events)
    assert.deepEqual(untouched, simulated)
    assert.equal(await store.savePlay(leagueId, latest.version, round, home, latest.plays![home]), false)
    assert.deepEqual(games((await store.get(leagueId))!)[0], played)
  },
)
