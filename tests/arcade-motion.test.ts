import assert from 'node:assert/strict'
import { test } from 'node:test'
import { startArcade, stepArcade, type Pad } from '../lib/arcade'
import { createArcadeMotion } from '../lib/arcade-motion'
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

test('a câmera muda de lado sem espelhar o campo nem editar os dados oficiais', () => {
  const g = startArcade(match, catalog, 7)
  const original = structuredClone(g)
  const home = createArcadeMotion()(g, 0, 1 / 60)
  const away = createArcadeMotion()(g, 1, 1 / 60)
  assert.equal(home.frame.active, g.selected[0])
  assert.equal(away.frame.active, g.selected[1])
  assert.deepEqual(home.frame.actors, away.frame.actors)
  assert.deepEqual(home.frame.ball, away.frame.ball)
  assert.equal(home.frame.actors.length, 22)
  assert.ok(new Set(home.frame.actors.map((p) => p.physique?.height)).size > 8)
  for (const [i, a] of home.frame.actors.entries()) {
    assert.equal(a.id, g.players[i].id)
    assert.equal(a.team, g.teams[g.players[i].side])
    assert.equal(a.x, g.players[i].x)
    assert.equal(a.y, g.players[i].y)
    assert.equal(a.dir, i < 11 ? 1 : -1)
    assert.equal(a.slot, i % 11)
  }
  assert.deepEqual(g, original)
})

test('a passada acompanha a distância entre passos físicos e amortece correções da rede', () => {
  const g = startArcade(match, catalog, 7)
  const render = createArcadeMotion()
  const i = g.owner
  let last = render(g, 0, 1 / 60).frame.actors[i]
  for (let n = 0; n < 10; n++) {
    stepArcade(g, [{ ...move, sprint: true }, idle])
    for (let sample = 0; sample < 3; sample++) {
      const { frame } = render(g, 0, 1 / 60)
      const a = frame.actors[i]
      const dist = Math.hypot(a.x - last.x, a.y - last.y)
      assert.ok(a.x > last.x)
      assert.ok(Math.abs((a.stride - last.stride) * a.metresPerRadian! - dist) < 1e-6)
      assert.ok(Math.hypot(frame.ball.x - a.x, frame.ball.y - a.y) < 0.9)
      last = a
    }
  }
  g.players[i].x -= 2
  const corrected = render(g, 0, 1 / 60).frame.actors[i]
  assert.ok(Math.abs(corrected.x - last.x) < 0.2)
  assert.ok(Math.abs(corrected.heading - last.heading) < 0.25)
})

test('o pé de apoio permanece no solo e o chute encontra a rede antes da nova saída', () => {
  const g = startArcade(match, catalog, 1)
  const i = g.owner
  g.players[i].x = 96
  g.players[11].y = 31
  const render = createArcadeMotion()
  render(g, 0, 1 / 60)
  stepArcade(g, [{ ...move, y: 1, action: 'shoot', power: 0.75 }, null])
  const plant = render(g, 0, 1 / 60).frame.actors[i].strike?.plant
  assert.ok(plant)
  const strike = render(g, 0, 1 / 60).frame.actors[i].strike
  assert.deepEqual(strike?.plant, plant)
  assert.ok(strike && strike.time < 0)
  const next = render(g, 0, 1 / 60)
  stepArcade(g, [null, null])
  const impact = render(g, 0, 0.05)
  assert.ok(impact.frame.actors[i].kick > 0.75)
  assert.ok(impact.frame.ball.x > next.frame.ball.x)
  for (let n = 0; n < 22 && !g.restart; n++) {
    stepArcade(g, [null, null])
    render(g, 0, 0.05)
  }
  assert.ok(g.restart > 0)
  for (let n = 0; n < 4; n++) stepArcade(g, [null, null])
  const goal = render(g, 0, 0.15)
  assert.equal(goal.frame.event.type, 'goal')
  assert.ok(goal.minute > goal.frame.event.minute + goal.frame.impact)
  assert.ok(goal.frame.ball.x > 105 && goal.frame.ball.x < 107)
  while (g.restart) {
    stepArcade(g, [null, null])
    render(g, 0, 0.05)
  }
  const kickoff = render(g, 0, 1 / 60).frame
  assert.ok(Math.abs(kickoff.ball.x - 52.5) < 0.2)
  assert.equal(kickoff.active, g.selected[0])
  assert.notEqual(kickoff.event.type, 'goal')
})

test('o goleiro alcança a bola durante a defesa e volta a apoiá-la no gramado', () => {
  const g = startArcade(match, catalog, 3 * 393351)
  const render = createArcadeMotion()
  g.players[g.owner].x = 86
  let dive = 0
  let held = 0
  for (let n = 0; n < 31; n++) {
    const pad: Pad = n === 0 ? { ...move, action: 'shoot' } : idle
    stepArcade(g, [pad, idle])
    const { frame } = render(g, 0, 0.05)
    dive = Math.max(dive, Math.abs(frame.actors[11].dive))
    if (frame.event.type === 'save') held = Math.max(held, frame.ball.z)
  }
  assert.ok(dive > 0.35)
  assert.ok(held > 0.45)
  assert.equal(g.owner, 11)
  assert.ok(render(g, 0, 0.05).frame.ball.z < 0.001)
})

test('um passo atrasado não interrompe a corrida e a extrapolação visual para após 50 ms', () => {
  for (const fps of [30, 60, 90, 120]) {
    const g = startArcade(match, catalog, 7)
    const slot = g.owner
    const p = g.players[slot]
    p.x = 30
    p.vx = 6
    const render = createArcadeMotion()
    let last = render(g, 0, 1 / fps).frame
    for (let n = 1; n <= fps * 2; n++) {
      const tick = Math.floor((n * 20) / fps)
      g.tick = tick > 0 && tick % 7 === 0 ? tick - 1 : tick
      p.x = 30 + g.tick * 0.3
      const { frame } = render(g, 0, 1 / fps)
      if (tick > 2) {
        const speed = (frame.actors[slot].x - last.actors[slot].x) * fps
        assert.ok(speed > 4.5 && speed < 7.5, `${fps} Hz · ${speed} m/s`)
        assert.ok(frame.ball.x > last.ball.x)
      }
      last = frame
    }
    for (let i = 0; i < fps; i++) last = render(g, 0, 1 / fps).frame
    assert.ok(last.actors[slot].x <= p.x + 0.301)
    assert.ok(Math.abs(last.actors[slot].vx) < 0.01)
  }
})

test('a correção de um passe em voo não faz a bola recuar nem disparar', () => {
  const g = startArcade(match, catalog, 7)
  g.kicker = g.owner
  g.owner = -1
  g.flight = 8
  g.ball.x = 20
  g.ball.vx = 17
  const render = createArcadeMotion()
  let previous = render(g, 0, 1 / 60).frame.ball.x
  for (let tick = 1; tick <= 20; tick++) {
    g.tick = tick
    g.flight++
    g.ball.x = 20 + tick * 0.85 - (tick === 8 ? 0.25 : 0)
    for (let i = 0; i < 3; i++) {
      const { ball } = render(g, 0, 1 / 60).frame
      const speed = (ball.x - previous) * 60
      assert.ok(speed > 12 && speed < 22)
      previous = ball.x
    }
  }
  assert.ok(Math.abs(g.ball.x - previous) < 0.001)
})
