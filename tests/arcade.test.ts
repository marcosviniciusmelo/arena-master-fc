import assert from 'node:assert/strict'
import { test } from 'node:test'
import { startArcade, stepArcade, type Arcade, type Pad } from '../lib/arcade'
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
  run(a, 6000 - 1307)
  run(b, 6000)
  assert.equal(a.tick, 6000)
  assert.deepEqual(a, b)
  assert.ok(a.events.some((e) => e.type === 'shot' || e.type === 'longshot'))
  assert.deepEqual(
    a.score,
    a.teams.map((team) => a.events.filter((e) => e.team === team && e.type === 'goal').length),
  )
  assert.ok(a.events.every((e) => e.minute >= 1 && e.minute <= 90 && catalog.has(e.player)))
  assert.ok(a.players.every((p) => p.x >= 0 && p.x <= 105 && p.y >= 0 && p.y <= 68))
})
