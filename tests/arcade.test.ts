import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  startArcade,
  stepArcade,
  substituteRunner,
  DT_MS,
  HALF_TICKS,
  MATCH_TICKS,
  type Arcade,
  type Pad,
} from '../lib/arcade'
import type { Match, MatchSide, Player } from '../lib/types'

const catalog = new Map<string, Player>()
function lineup(team: string): MatchSide {
  const players = Array.from({ length: 11 }, (_, number) => {
    const id = team + number
    catalog.set(id, {
      id,
      number,
      name: id,
      shortName: id,
      photo: '',
      value: 1e6,
      rating: 90,
      position: number === 0 ? 'GOL' : number <= 4 ? 'DEF' : number <= 7 ? 'MEI' : 'ATA',
    })
    return id
  })
  return { lineup: players, formation: '4-3-3', style: 'balanced' }
}
const match: Match = { home: 'lar', away: 'fora', homeXI: lineup('lar'), awayXI: lineup('fora') }
const idle: Pad = { x: 0, y: 0, sprint: false }
const move: Pad = { ...idle, x: 1 }
const run = (g: Arcade, n: number, home: Pad | null = null, away: Pad | null = null) => {
  for (let i = 0; i < n; i++) stepArcade(g, [home, away])
}

test('jogo manual conserva o placar publicado ao assumir sem importar a previsão final', () => {
  const goal = { team: 'lar', player: 'lar8', minute: 31 }
  const g = startArcade({ ...match, hg: 5, ag: 3, goals: [goal] }, catalog, 15, 3000)
  assert.equal(g.tick, 3000)
  assert.equal(g.players.length, 22)
  assert.deepEqual(g.score, [1, 0])
  assert.equal(g.possession, 1)
  assert.deepEqual(g.events, [{ ...goal, type: 'goal' }])
  const assist = { ...goal, type: 'goal' as const, assist: 'lar6' }
  const withAssist = startArcade({ ...match, goals: [goal], events: [assist] }, catalog, 15, 3000)
  assert.deepEqual(withAssist.events, [assist])
  assert.throws(() => startArcade({ ...match, awayXI: undefined }, catalog, 0))
})

test('a corrida acelera com gasto de vigor e o passe transfere a seleção para quem recebe', () => {
  const walk = startArcade(match, catalog, 1)
  const sprint = startArcade(match, catalog, 1)
  const i = walk.owner
  run(walk, 14, move)
  run(sprint, 14, { ...move, sprint: true })
  assert.ok(sprint.players[i].x > walk.players[i].x)
  assert.ok(sprint.players[i].stamina < walk.players[i].stamina)
  const pass = startArcade(match, catalog, 1)
  stepArcade(pass, [{ ...idle, y: 1, action: 'pass' }, null])
  assert.equal(pass.owner, -1)
  const receiver = pass.receiver
  assert.equal(pass.selected[0], receiver)
  assert.ok(pass.players[receiver].y > 34)
  for (let n = 0; n < 40 && pass.owner < 0; n++) stepArcade(pass, [idle, null])
  assert.equal(pass.owner, receiver)
  assert.equal(pass.receiver, -1)
})

test('troca de marcador e desarme dão ao adversário o controle da bola', () => {
  const g = startArcade(match, catalog, 2)
  const old = g.selected[1]
  stepArcade(g, [idle, { ...idle, action: 'switch' }])
  const i = g.selected[1]
  assert.notEqual(i, old)
  run(g, 5, idle, idle)
  assert.equal(g.selected[1], i)
  const marker = g.players[i]
  marker.x = g.ball.x + 1.65
  marker.y = g.ball.y
  stepArcade(g, [idle, { ...idle, action: 'tackle' }])
  assert.equal(g.owner, i)
  assert.equal(g.possession, 1)
  assert.equal(g.events.at(-1)?.type, 'tackle')
})

test('potência do chute altera a trajetória, gol é único e a saída é do outro time', () => {
  function shot(power: number) {
    const g = startArcade(match, catalog, 1)
    g.players[g.owner].x = 96
    g.players[11].y = 31
    stepArcade(g, [{ ...move, y: 1, action: 'shoot', power }, null])
    return g
  }
  const g = shot(0.75)
  assert.ok(g.ball.vx > shot(0.33).ball.vx)
  assert.ok(g.ball.z > 0)
  for (let n = 0; n < 25 && !g.restart; n++) stepArcade(g, [null, null])
  assert.ok(g.restart > 0)
  assert.deepEqual(g.score, [1, 0])
  assert.equal(g.events.at(-1)?.type, 'goal')
  run(g, g.restart)
  assert.equal(g.possession, 1)
  assert.equal(g.selected[1], g.owner)
  assert.ok(Math.abs(g.ball.x - 52.5) < 0.1)
  assert.equal(g.events.filter((e) => e.type === 'goal').length, 1)
})

test('a CPU continua a partida de um estado JSON até o apito, com eventos e placar idênticos', () => {
  const a = startArcade(match, catalog, 116)
  run(a, 1307)
  const b: Arcade = JSON.parse(JSON.stringify(a))
  run(a, MATCH_TICKS - 1307)
  run(b, MATCH_TICKS)
  assert.equal(a.tick, MATCH_TICKS)
  assert.deepEqual(a, b)
  assert.ok(a.events.some((e) => e.type === 'shot' || e.type === 'longshot'))
  assert.deepEqual(
    a.score,
    a.teams.map((team) => a.events.filter((e) => e.team === team && e.type === 'goal').length),
  )
  assert.ok(a.events.every((e) => e.minute >= 1 && e.minute <= 90 && catalog.has(e.player)))
  assert.ok(a.players.every((p) => p.x >= 0 && p.x <= 105 && p.y >= 0 && p.y <= 68))
})

test('dois tempos de 300 s, nova saída dos visitantes e fim exato aos 600 s', () => {
  assert.equal(DT_MS, 50)
  assert.equal(HALF_TICKS * DT_MS, 300_000)
  assert.equal(MATCH_TICKS * DT_MS, 600_000)
  const g = startArcade(match, catalog, 42, HALF_TICKS - 1)
  assert.equal(g.possession, 0)
  g.players[3].stamina = 0.2
  g.restart = 15
  g.score = [1, 2]
  stepArcade(g, [
    { ...idle, action: 'shoot' },
    { ...idle, action: 'tackle' },
  ])
  assert.equal(g.tick, HALF_TICKS)
  assert.deepEqual(g.score, [1, 2])
  assert.equal(g.possession, 1)
  assert.equal(g.restart, 0)
  assert.equal(g.owner, g.selected[1])
  assert.ok(Math.abs(g.ball.x - 52.5) < 0.1)
  assert.equal(g.ball.y, 34)
  assert.equal(g.ball.z, 0)
  assert.ok(g.players.every((p) => p.vx === 0 && p.vy === 0))
  assert.ok(g.players[3].stamina > 0.2 && g.players[3].stamina < 1)
  assert.equal(startArcade(match, catalog, 42, HALF_TICKS).possession, 1)
  const last = startArcade(match, catalog, 3, MATCH_TICKS - 1)
  run(last, 1)
  const stopped = structuredClone(last)
  run(last, 12, move, idle)
  assert.equal(last.tick, MATCH_TICKS)
  assert.deepEqual(last, stopped)
})

test('substituição mantém slot, posição e posse e atualiza fôlego e nota da função', () => {
  const g = startArcade(match, catalog, 9)
  const i = g.owner
  run(g, 9, { ...move, sprint: true })
  const out = { ...g.players[i] }
  const incoming: Player = { ...catalog.get(out.id)!, id: 'reserva', position: 'DEF', rating: 90 }
  substituteRunner(g, 0, out.id, incoming, '4-3-3')
  assert.equal(g.owner, i)
  assert.equal(g.selected[0], i)
  const p = g.players[i]
  assert.equal(p.id, incoming.id)
  assert.equal(p.stamina, 1)
  assert.equal(p.x, out.x)
  assert.equal(p.y, out.y)
  assert.equal(p.lane, out.lane)
  assert.equal(p.depth, out.depth)
  assert.equal(p.skill, (90 - 13 - 58) / 38)
  assert.throws(() => substituteRunner(g, 1, p.id, { ...incoming, id: 'terceiro' }, '4-3-3'))
  assert.throws(() => substituteRunner(g, 0, g.players[0].id, { ...incoming, id: 'outra' }, '4-3-3'))
  assert.throws(() => substituteRunner(g, 0, g.players[1].id, incoming, '4-3-3'))
})

test('a força do passe distingue o toque rasteiro do lançamento na direção do analógico', () => {
  const play = (power: number) => {
    const g = startArcade(match, catalog, 5)
    stepArcade(g, [{ ...idle, x: -0.4, action: 'pass', power }, null])
    return g
  }
  const short = play(0.25)
  const long = play(1)
  assert.equal(short.ball.z, 0)
  assert.ok(long.ball.z > 0)
  assert.ok(long.players[long.receiver].x < short.players[short.receiver].x)
  for (const g of [short, long]) {
    const target = g.receiver
    for (let i = 0; i < 40 && g.owner < 0; i++) stepArcade(g, [idle, null])
    assert.equal(g.owner, target)
  }
})

test('toque de primeira aceita um comando recente uma única vez e descarta um antigo', () => {
  const begin = () => {
    const g = startArcade(match, catalog, 6)
    stepArcade(g, [{ ...idle, y: 1, action: 'pass' }, null])
    return g
  }
  const g = begin()
  const target = g.receiver
  run(g, 10, idle)
  assert.equal(g.owner, -1)
  const shot: Pad = { ...idle, action: 'shoot', power: 0.8 }
  stepArcade(g, [shot, null])
  run(g, 6, idle)
  assert.equal(g.kicker, target)
  assert.equal(g.shooting, true)
  assert.equal(g.firstTouch, undefined)
  assert.equal(g.events.filter((e) => e.type === 'longshot').length, 1)
  const early = begin()
  stepArcade(early, [shot, null])
  run(early, 15, idle)
  assert.equal(early.firstTouch, undefined)
  assert.equal(early.owner, target)
  assert.equal(early.shooting, false)
})

test('gol de chute em andamento continua atribuído a quem finalizou, mesmo após substituição', () => {
  const g = startArcade(match, catalog, 1)
  const scorer = g.players[g.owner]
  const id = scorer.id
  scorer.x = 96
  g.players[11].y = 31
  stepArcade(g, [{ ...move, y: 1, action: 'shoot', power: 0.75 }, null])
  substituteRunner(g, 0, id, { ...catalog.get(id)!, id: 'reserva' }, '4-3-3')
  for (let i = 0; i < 25 && !g.restart; i++) stepArcade(g, [null, null])
  assert.equal(g.events.at(-1)?.type, 'goal')
  assert.equal(g.events.at(-1)?.player, id)
})

test('gol é avaliado no instante em que a bola cruza a linha', () => {
  const g = startArcade(match, catalog, 2)
  g.kicker = g.owner
  g.owner = -1
  g.shooting = true
  g.ball = { x: 104.95, y: 37.55, z: 1, vx: 28, vy: 7, vz: 0 }
  stepArcade(g, [null, null])
  assert.deepEqual(g.score, [1, 0])
  assert.ok(g.ball.y < 37.66)
})
