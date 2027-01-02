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

test('o pé que bate e o ponto de saída da bola coincidem nos passes e nas finalizações', () => {
  const sample = load()
  for (const t of [1.36, 2.54, 6.36, 7.66, 12.43]) {
    const { actors, ball, source } = sample(t)
    const a = actors[source]
    const k = a.strike
    assert.ok(k && Math.abs(k.time) < 1e-6, `contato em ${t}`)
    assert.equal(Math.abs(k.foot), 1)
    const dx = ball.x - a.x,
      dy = ball.y - a.y
    assert.ok(Math.abs(dx * Math.sin(k.yaw) + dy * Math.cos(k.yaw) - 0.62) < 1e-5)
    assert.ok(Math.abs(dx * Math.cos(k.yaw) - dy * Math.sin(k.yaw) - k.foot * 0.15) < 1e-5)
    assert.ok(ball.z < 0.0001)
    assert.ok(sample(t - 0.08).actors[source].strike!.time < 0)
    assert.ok(sample(t + 0.08).actors[source].strike!.time > 0)
  }
})
test('drible com toques próximos, cadência limitada e giro contínuo mesmo na virada de minuto', () => {
  const sample = load()
  let prev = sample(0)
  let shortest = 1,
    longest = 0
  for (let f = 1; f <= 13 * 40; f++) {
    const time = f / 40
    const frame = sample(time)
    for (let i = 0; i < 22; i++) {
      const a = frame.actors[i],
        before = prev.actors[i]
      assert.ok(Math.abs(a.turn) <= 1)
      assert.ok(Math.abs(a.heading - before.heading) <= 0.3)
      assert.ok(a.stride >= before.stride && a.stride - before.stride <= 0.53)
      if (time >= 2.1 && time <= 2.38 && i === frame.source) {
        const distance = Math.hypot(frame.ball.x - a.x, frame.ball.y - a.y)
        assert.ok(a.control > 0.99)
        shortest = Math.min(shortest, distance)
        longest = Math.max(longest, distance)
      }
    }
    prev = frame
  }
  assert.ok(shortest > 0.43 && longest < 0.85 && longest - shortest > 0.06)
})
test('as corridas cruzadas não atravessam adversários e a defesa termina perto da queda', () => {
  const sample = load()
  for (let f = 0; f < 13 * 30; f++) {
    const { actors } = sample(f / 30)
    for (let i = 1; i < 22; i++)
      for (let j = 0; j < i; j++) {
        const a = actors[i],
          b = actors[j]
        assert.ok(Math.hypot(a.x - b.x, a.y - b.y) > 0.62, `${i} e ${j} aos ${f / 30}`)
      }
  }
  const keeper = sample(8.26).actors[0],
    after = sample(8.73).actors[0]
  assert.ok(Math.abs(after.dive) < 0.15)
  assert.ok(Math.abs(keeper.y - after.y) < 1.4)
})

test('a passada acompanha a estatura sem alterar autor, placar ou relógio do lance', () => {
  const variant = (heightCm: number, foot: 'right' | 'left') => {
    const list = new Map(catalogue)
    list.set('h9', { ...list.get('h9')!, heightCm, foot })
    return makePitch(match, undefined, undefined, list, clubs)
  }
  const low = variant(166, 'right'),
    high = variant(199, 'left')
  const small = low(2.54),
    tall = high(2.54)
  assert.equal(small.actors[9].strike?.foot, -1)
  assert.equal(tall.actors[9].strike?.foot, 1)
  assert.equal(tall.actors[9].physique?.height, 199)
  assert.ok(tall.actors[9].stride < small.actors[9].stride)
  for (let step = 0; step < 105; step++) {
    const t = step / 30
    const a = low(t),
      b = high(t)
    assert.deepEqual(a.event, b.event)
    assert.equal(a.active, b.active)
    assert.equal(a.impact, b.impact)
    assert.ok(a.actors.every((p) => Number.isFinite(p.acceleration) && Number.isFinite(p.metresPerRadian)))
  }
})

test('a passada e a cadência não saltam nos apoios nem na troca de minuto', () => {
  const replay = load()
  const dt = 1e-6
  for (let n = 1; n <= 13 * 20; n++) {
    const t = n / 20
    const left = replay(t - dt).actors,
      at = replay(t).actors,
      right = replay(t + dt).actors
    for (let i = 0; i < 22; i++) {
      const approach = (at[i].stride - left[i].stride) / dt
      const exit = (right[i].stride - at[i].stride) / dt
      assert.ok(Math.abs(approach - exit) < 0.002, `ritmo do atleta ${i} em ${t}`)
      assert.ok(
        Math.abs(left[i].metresPerRadian! - right[i].metresPerRadian!) < 0.0001,
        `apoio do atleta ${i} em ${t}`,
      )
    }
  }
})

test('o marcador recua com a bola à vista e faz passos laterais para cobrir a área', () => {
  const replay = load()
  for (const [time, index, forward] of [
    [2.3, 14, -0.8],
    [7.35, 2, 0.2],
  ]) {
    const { actors, ball } = replay(time)
    const p = actors[index]
    const travel = Math.atan2(p.vx, p.vy)
    const watch = Math.atan2(ball.x - p.x, ball.y - p.y)
    assert.ok(Math.hypot(p.vx, p.vy) > 2)
    assert.ok(Math.cos(p.heading - watch) > 0.85)
    const along = Math.cos(p.heading - travel)
    assert.ok(forward < 0 ? along < forward : Math.abs(along) < forward)
    assert.ok(p.metresPerRadian! < 0.3)
  }
})

test('o replay preserva a altura, o lado e o rebote da defesa registrada', () => {
  for (const kind of ['parry', 'catch'] as const) {
    const replay = load({
      ...match,
      events: match.events!.map((e) =>
        e.minute === 8 ? { ...e, save: { kind, height: 1.62, offset: -1.1 } } : e,
      ),
    })
    const instant = replay(8.26)
    const keeper = instant.actors[0]
    assert.equal(keeper.save?.kind, kind)
    assert.equal(keeper.save?.side, -1)
    assert.ok(Math.abs(instant.ball.y - keeper.y + 1.1) < 1e-5)
    assert.ok(Math.abs(instant.ball.z + 0.14 - 1.62) < 1e-5)
    const later = replay(8.91)
    assert.ok(
      kind === 'parry' ? Math.abs(later.ball.x - keeper.x) > 4 : Math.abs(later.ball.x - keeper.x) < 1.5,
    )
    assert.deepEqual(replay(8.26), instant)
  }
})

test('replay evita terceiros no passe, na inversão da posse e no chute sem deslocar os toques', () => {
  for (const [formation, minute, index] of [
    ['4-3-3', 9, 21],
    ['4-3-3', 53, 6],
    ['4-4-2', 12, 14],
    ['4-2-3-1', 2, 15],
    ['5-4-1', 89, 21],
  ] as const) {
    const sample = load({
      ...match,
      homeXI: { ...match.homeXI!, formation },
      awayXI: { ...match.awayXI!, formation },
    })
    let gap = Infinity
    for (let k = 0; k < 180; k++) {
      const { actors, ball } = sample(minute + k / 180)
      const p = actors[index]
      if (ball.z < 1.7) gap = Math.min(gap, Math.hypot(ball.x - p.x, ball.y - p.y))
    }
    assert.ok(gap > 0.34, `${formation}, atleta ${index}, minuto ${minute}, distância ${gap}`)
  }
})

test('a cobertura deixa espaço para o mergulho e a aterrissagem do goleiro', () => {
  const sample = load({
    ...match,
    homeXI: { ...match.homeXI!, style: 'balanced' },
    awayXI: { ...match.awayXI!, formation: '4-1-4-1', style: 'defense' },
    events: [
      { minute: 1, type: 'chance', team: 'h', player: 'h8' },
      { minute: 2, type: 'through', team: 'h', player: 'h6', target: 'h9' },
      { minute: 3, type: 'pass', team: 'h', player: 'h10', target: 'h9' },
      { minute: 4, type: 'tackle', team: 'h', player: 'h3' },
      { minute: 5, type: 'corner', team: 'h', player: 'h7' },
      { minute: 6, type: 'cross', team: 'h', player: 'h7', target: 'h9' },
      { minute: 7, type: 'shot', team: 'h', player: 'h9' },
      { minute: 8, type: 'miss', team: 'h', player: 'h9' },
    ],
  })
  for (let k = 0; k <= 120; k++) {
    const { actors } = sample(8 + k / 120)
    const keeper = actors[11]
    for (const p of actors) {
      if (p === keeper) continue
      assert.ok(Math.hypot(p.x - keeper.x, p.y - keeper.y) > 0.65, `contato de ${p.id} com o goleiro em ${k}`)
    }
  }
})

test('passador e receptor mantêm espaço na transição para a próxima jogada', () => {
  const sample = load({
    ...match,
    homeXI: { ...match.homeXI!, formation: '3-5-2' },
    awayXI: { ...match.awayXI!, formation: '3-5-2' },
  })
  for (let k = -120; k <= 120; k++) {
    const { actors } = sample(15 + k / 120)
    const a = actors[5],
      b = actors[6]
    assert.ok(Math.hypot(a.x - b.x, a.y - b.y) > 0.65, `sobreposição no passe em ${k}`)
  }
})
