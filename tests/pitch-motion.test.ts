import assert from 'node:assert/strict'
import test from 'node:test'
import { makePitch } from '../lib/pitch-motion'
import { goalTime, matchTime } from '../lib/playback'
import type { Match, MatchSide, Player, Club } from '../lib/types'

function squad(id: string): Club {
  const players = Array.from({ length: 12 }, (_, i): Player => ({
    id: id + i,
    name: id + i,
    shortName: id + i,
    number: i + 1,
    value: 20,
    rating: 82,
    photo: '',
    position: i === 0 ? 'GOL' : i <= 4 ? 'DEF' : i <= 7 ? 'MEI' : 'ATA',
  }))
  return { id, name: id, country: 'BR', code: id, logo: '', players }
}
const clubs = { h: squad('h'), a: squad('a') }
const catalogue = new Map([...clubs.h.players, ...clubs.a.players].map((p) => [p.id, p]))
const xi = (club: Club): MatchSide => ({
  formation: '4-3-3',
  style: 'press',
  lineup: club.players.slice(0, 11).map((p) => p.id),
})
const match: Match = {
  home: 'h',
  away: 'a',
  homeXI: xi(clubs.h),
  awayXI: xi(clubs.a),
  events: [
    { minute: 1, type: 'through', team: 'h', player: 'h6', target: 'h9' },
    { minute: 2, type: 'longshot', team: 'h', player: 'h9' },
    { minute: 3, type: 'goal', team: 'h', player: 'h9', assist: 'h6' },
    { minute: 5, type: 'corner', team: 'a', player: 'a8' },
    { minute: 6, type: 'cross', team: 'a', player: 'a8', target: 'a10' },
    { minute: 7, type: 'shot', team: 'a', player: 'a10' },
    { minute: 8, type: 'save', team: 'h', player: 'h0' },
    { minute: 10, type: 'chance', team: 'h', player: 'h9' },
    { minute: 11, type: 'tackle', team: 'a', player: 'a3' },
    { minute: 12, type: 'miss', team: 'a', player: 'a10' },
  ],
}
const load = (game: Match = match) => makePitch(game, undefined, undefined, catalogue, clubs)
test('a transmissão parcial e o replay mostram o mesmo lance sem depender do próximo evento', () => {
  const replay = load()
  const live = load({ ...match, events: match.events?.slice(0, 2) })
  const shot = live(2.8)
  assert.deepEqual(replay(2.8), shot)
  replay(91)
  assert.deepEqual(replay(2.8), shot)
  assert.deepEqual(replay(0).ball, { x: 52.5, y: 34, z: 0 })
  assert.equal(replay(1.98).active, 9)
  assert.equal(replay(1.98).source, 6)
  assert.equal(replay(1.98).target, 9)
  const reception = 1 + replay(1.2).impact
  assert.equal(replay(reception - 0.001).active, 6)
  assert.equal(replay(reception + 0.001).active, 9)
  const { actors, ball } = replay(reception)
  assert.ok(Math.hypot(actors[9].x - ball.x, actors[9].y - ball.y) < 1.2)
})
test('os 22 atletas e a bola atravessam mudanças de minuto sem saltos, inclusive no intervalo', () => {
  const replay = load()
  for (let m = 1; m <= 90; m++) {
    const a = replay(m - 0.000001),
      b = replay(m)
    const p = a.ball,
      q = b.ball
    assert.ok(Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z) < 0.002, `bola aos ${m}`)
    assert.equal(b.actors.length, 22)
    b.actors.forEach((next, i) => {
      const prev = a.actors[i]
      assert.ok(
        Math.hypot(next.x - prev.x, next.y - prev.y, next.stride - prev.stride) < 0.002,
        `atleta ${i} aos ${m}`,
      )
      assert.ok(next.x >= 0 && next.x <= 105 && next.y >= 0 && next.y <= 68)
      assert.ok(Number.isFinite(next.vx + next.vy + next.kick + next.dive))
    })
  }
})
test('chute, gol no instante do placar, cruzamento alto, defesa e recuperação', () => {
  const replay = load()
  assert.ok(replay(2.54).actors[9].kick > 0.99)
  const t = matchTime(goalTime(match, 3))
  assert.ok(replay(t - 0.02).ball.x < 105)
  assert.ok(Math.abs(replay(t).ball.x - 105) < 1e-6)
  assert.ok(replay(t + 0.02).ball.x > 105)
  assert.ok(Math.max(...Array.from({ length: 19 }, (_, i) => replay(6 + i / 20).ball.z)) > 5)
  const save = replay(8.26)
  const keeper = save.actors[0]
  assert.ok(Math.abs(keeper.dive) > 0.99)
  assert.ok(Math.hypot(save.ball.x - keeper.x, save.ball.y - keeper.y) < 1)
  assert.equal(replay(8.5).active, 0)
  assert.equal(replay(11.35).active, 9)
  assert.equal(replay(11.75).active, 14)
  assert.ok(Math.abs(replay(12.78).ball.y - 34) > 3.66)
})
test('a postura tática e a escalação registradas modulam a movimentação sem mudar o evento', () => {
  const lineup = [...match.homeXI!.lineup]
  lineup[10] = 'h11'
  const attack = load({ ...match, homeXI: { lineup, formation: '4-3-3', style: 'attack' } })(1.7)
  const defense = load({ ...match, homeXI: { lineup, formation: '4-3-3', style: 'defense' } })(1.7)
  assert.equal(attack.actors[10].id, 'h11')
  assert.ok(attack.actors[2].x > defense.actors[2].x)
  assert.deepEqual(attack.event, defense.event)
})
test('um jogo antigo com apenas gols preserva autor e horário até o último minuto', () => {
  const game: Match = { home: 'h', away: 'a', goals: [{ minute: 90, team: 'a', player: 'a11' }] }
  const pitch = load(game)
  const frame = pitch(matchTime(goalTime(game, 90)))
  assert.equal(frame.illustration, false)
  assert.equal(frame.actors[frame.source].id, 'a11')
  assert.ok(Math.abs(frame.ball.x) < 1e-6)
  assert.equal(pitch(89.8).illustration, true)
})
