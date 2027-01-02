import assert from 'node:assert/strict'
import test from 'node:test'
import { createPlayInput, stickAxes } from '../lib/play-input'
import { advance, control, type PlayRoom } from '../lib/play-room'
import { startArcade, stepArcade, type Pad } from '../lib/arcade'
import { createArcadeMotion } from '../lib/arcade-motion'
import type { MatchSide } from '../lib/types'

const idle: Pad = { x: 0, y: 0, sprint: false }
const side = (id: string): MatchSide => ({
  lineup: Array.from({ length: 11 }, (_, i) => id + i),
  formation: '4-3-3',
  style: 'balanced',
})
function room(): PlayRoom {
  const game = startArcade({ home: 'A', away: 'B', homeXI: side('m'), awayXI: side('v') }, new Map(), 517)
  return { game, revision: 0, controls: [null, null] }
}

test('o analógico tem zona neutra, caminhada precisa e diagonais sem ganho de velocidade', () => {
  assert.deepEqual(stickAxes(0.04, -0.05), { x: 0, y: 0 })
  assert.ok(stickAxes(0.12, 0).x > 0 && stickAxes(0.12, 0).x < 0.06)
  const v = stickAxes(1, -1)
  assert.ok(Math.abs(Math.hypot(v.x, v.y) - 1) < 1e-8)
  assert.equal(v.x, -v.y)
})

test('o gesto conserva a mira ao soltar dois dedos em qualquer ordem, inclusive como visitante', () => {
  for (const side of [0, 1] as const) {
    for (const stickFirst of [false, true]) {
      const input = createPlayInput(side)
      input.move(0.6, -0.8)
      if (stickFirst) input.lift(82)
      input.fire('shoot', 0.44, 100)
      input.lift(105)
      input.move(-1, 0)
      const shot = input.step(1, false, 120)
      const d = side ? -1 : 1
      assert.deepEqual(shot, { x: 0.6 * d, y: -0.8 * d, action: 'shoot', sprint: false, power: 0.44 })
      assert.equal(input.step(2, false, 140).x, -d)
      assert.equal(input.step(3, false, 190).action, undefined)
    }
  }
})

test('a mira por arrasto é independente da corrida e um gesto abandonado não volta', () => {
  const input = createPlayInput(0)
  input.move(1, 0)
  input.axes.sprint = true
  input.fire('pass', 0.32, 100, { x: 0, y: -1 })
  assert.deepEqual(input.step(1, false, 120), { x: 0, y: -1, sprint: true, power: 0.32, action: 'pass' })
  assert.deepEqual(input.axes, { x: 1, y: 0, sprint: true })
  input.lift(125)
  input.fire('shoot', 0.5, 250)
  assert.equal(input.step(2, false, 260).x, 0)
  input.move(0, -1)
  input.lift(300, true)
  input.fire('pass', 0.5, 310)
  assert.equal(input.step(3, false, 333).y, 0)
  input.fire('lob', 0.4, 360)
  assert.equal(input.pending(800), undefined)
  input.fire('shoot', 0.4, 900)
  input.clear()
  assert.deepEqual(input.step(5, true, 930), idle)
})

test('passe e chute antes da resposta são previstos na ordem e reconciliados uma vez por passo', () => {
  const input = createPlayInput(0)
  let wakes = 0
  input.listen(() => wakes++)
  input.fire('pass', 0.3, 50)
  const pass = input.pending(50)!
  pass.sent = true
  input.fire('shoot', 0.8, 99)
  assert.equal(wakes, 2)
  assert.equal(input.step(3, true, 110).action, 'pass')
  assert.equal(input.step(4, true, 160).action, 'shoot')
  input.confirm(4, pass)
  const shot = input.pending(201)!
  shot.sent = true
  input.confirm(4, shot)
  assert.equal(input.step(5, true, 215).action, 'pass')
  assert.equal(input.step(6, true, 265).action, 'shoot')
  assert.equal(input.step(7, true, 310).action, undefined)
  input.confirm(5)
  assert.equal(input.step(6, true, 315).action, 'shoot')
  input.confirm(6)
  assert.equal(input.step(7, true, 330).action, undefined)
  assert.equal(input.pending(350), undefined)
})

test('o servidor preserva as duas ações e a corrida ao receber três mensagens no mesmo passo', () => {
  const r = room()
  const first: Pad = Object.freeze({ ...idle, y: -1, action: 'pass', power: 0.25 })
  const second: Pad = Object.freeze({ ...idle, y: 1, action: 'shoot', power: 0.55 })
  const held = Object.freeze({ ...idle, x: 1 })
  control(r, 0, 'a', first)
  control(r, 0, 'a', second, held)
  control(r, 0, 'a', held)
  const after = structuredClone(r)
  advance(r, 1)
  assert.ok(r.game.ball.vy < 0)
  assert.equal(r.game.flight, 1)
  assert.deepEqual(r.controls[0]?.actions, [second])
  assert.equal(r.controls[0]?.pad.x, 1)
  assert.equal(r.controls[0]?.pad.action, undefined)
  advance(r, 2)
  assert.deepEqual(r.game.firstTouch?.pad, second)
  advance(r, 3)
  assert.equal(r.game.firstTouch?.until, 8)
  advance(after, 3)
  assert.deepEqual(after, r)
  control(r, 0, 'a', first)
  control(r, 0, 'b', idle)
  assert.equal(r.controls[0]?.actions, undefined)
  control(r, 0, 'b', null)
  assert.equal(r.controls[0], null)
})

test('um corte de corpo traz a bola perto da chuteira, depois libera a passada sem salto na trajetória', () => {
  for (const dir of [-1, 1]) {
    const g = room().game,
      owner = g.owner,
      p = g.players[owner]
    p.x = 33
    const render = createArcadeMotion()
    for (let i = 0; i < 12; i++) stepArcade(g, [{ ...idle, x: 1 }, idle])
    render(g, 0, 0.05)
    const pad = { ...idle, y: dir }
    const vx = p.vx
    stepArcade(g, [pad, idle])
    assert.equal(g.cut?.side, -dir)
    assert.ok(p.vx < vx && p.vx > 0 && p.vy * dir > 0)
    const saved = structuredClone(g)
    let peak = 0
    for (let j = 0; j < 10; j++) {
      const last = { ...g.ball }
      stepArcade(g, [pad, idle])
      stepArcade(saved, [pad, idle])
      const { frame } = render(g, 0, 0.05)
      peak = Math.max(peak, Math.abs(frame.actors[owner].cut ?? 0))
      if (!j) assert.ok(Math.hypot(g.ball.x - p.x, g.ball.y - p.y) < 0.53)
      assert.ok(Math.hypot(g.ball.x - last.x, g.ball.y - last.y) < 0.62)
    }
    assert.ok(peak > 0.8)
    assert.equal(g.cut, undefined)
    assert.deepEqual(g, saved)
    assert.ok(p.vy * dir > 5)
  }
})

test('a troca de direção não atrasa o passe nem deixa o toque lateral no próximo dono', () => {
  const g = room().game
  g.players[g.owner].x = 30
  for (let j = 0; j < 9; j++) stepArcade(g, [{ ...idle, x: 1 }, idle])
  stepArcade(g, [{ ...idle, y: 1 }, idle])
  assert.ok(g.cut)
  stepArcade(g, [{ ...idle, action: 'pass', y: -1 }, idle])
  assert.equal(g.cut, undefined)
  assert.equal(g.flight, 1)
  assert.ok(g.ball.vy < 0)
})

test('o alvo realçado coincide com o receptor e não consome aleatoriedade da partida', () => {
  const g = room().game
  const input = createPlayInput(0)
  assert.equal(input.receiver(g, 40), -1)
  input.move(0, 1)
  input.showPass((now) => input.command('pass', 0.27, now))
  const before = structuredClone(g)
  const receiver = input.receiver(g, 100)
  assert.ok(receiver > 0 && receiver !== g.owner)
  for (let n = 0; n < 120; n++) assert.equal(input.receiver(g, 101 + n), receiver)
  assert.deepEqual(g, before)
  input.fire('pass', 0.27, 230)
  stepArcade(g, [input.step(1, false, 235), idle])
  assert.equal(g.receiver, receiver)
  assert.equal(input.receiver(g, 239), -1)
  input.showPass()
  assert.equal(input.receiver(before, 250), -1)
})
