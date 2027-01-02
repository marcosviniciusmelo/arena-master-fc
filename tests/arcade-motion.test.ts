import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Vector3 } from 'three'
import { startArcade, stepArcade, type Pad } from '../lib/arcade'
import { createArcadeMotion, separatePoses } from '../lib/arcade-motion'
import type { Match, MatchSide, Player } from '../lib/types'
import { createPoseSolver, newPose } from '../ui/athlete-pose'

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

function sampleTouch(g: ReturnType<typeof startArcade>) {
  const { frame, minute } = createArcadeMotion()(g, 0, 1 / 60)
  const actor = frame.actors[g.kicker]
  const pose = createPoseSolver()(newPose(), frame, g.kicker, minute, actor.physique!.seed)
  const ball = new Vector3(frame.ball.x, frame.ball.z + 0.16, frame.ball.y)
  return { actor, pose, ball }
}

test('a testa encontra a bola no ápice do salto e os pés voltam ao solo', () => {
  for (const heightCm of [166, 196]) {
    const g = startArcade(match, catalog, 7)
    g.kicker = g.owner
    g.owner = -1
    g.contact = 'header'
    const p = g.players[g.kicker]
    p.heightCm = heightCm
    p.jumpAt = g.tick = 10
    p.jumpHeight = 0.44
    const { actor, pose, ball } = sampleTouch(g)
    assert.equal(actor.physique?.height, heightCm)
    assert.equal(actor.strike, undefined)
    const gap = new Vector3().applyMatrix4(pose.head).distanceTo(ball)
    assert.ok(gap > 0.17 && gap < 0.29)
    for (const l of pose.limbs) assert.ok(l.ankle.clone().applyMatrix4(pose.body).y > 0.42)
    g.tick += 8
    g.flight = 8
    const landed = sampleTouch(g)
    assert.equal(landed.actor.jump, undefined)
    for (const l of landed.pose.limbs) assert.ok(l.ankle.clone().applyMatrix4(landed.pose.body).y < 0.12)
  }
})

test('o carrinho estende uma perna, apoia a mão e termina em pé', () => {
  const g = startArcade(match, catalog, 7)
  g.kicker = g.owner
  g.owner = -1
  g.contact = 'slide'
  const p = g.players[g.kicker]
  p.slideAt = 0
  for (const tick of [3, 7, 12]) {
    g.tick = tick
    const { actor, pose, ball } = sampleTouch(g)
    assert.equal(actor.strike, undefined)
    assert.ok(new Vector3().applyMatrix4(pose.body).y < 0.24)
    assert.ok(pose.limbs.some((l) => l.wrist.clone().applyMatrix4(pose.body).y < 0.19))
    assert.ok(
      pose.limbs.some((l) => {
        const toe = new Vector3(0, -0.04, 0.21).applyQuaternion(l.boot).add(l.ankle).applyMatrix4(pose.body)
        return toe.distanceTo(ball) < 0.18 && l.hip.distanceTo(l.ankle) > 0.9
      }),
    )
    for (const l of pose.limbs) {
      assert.ok(Math.abs(l.hip.distanceTo(l.knee) - 0.456) < 1e-5)
      assert.ok(Math.abs(l.elbow.distanceTo(l.wrist) - 0.262) < 1e-5)
    }
  }
  g.tick = 22
  g.flight = 10
  const standing = sampleTouch(g)
  assert.equal(standing.actor.slideTime, undefined)
  assert.ok(new Vector3().applyMatrix4(standing.pose.body).y > 0.78)
})

test('o lançamento tem balanço de chute próprio, sem confundir com o cabeceio', () => {
  const g = startArcade(match, catalog, 7)
  stepArcade(g, [{ ...move, action: 'lob' }, idle])
  const lofted = sampleTouch(g)
  assert.ok(lofted.actor.strike?.lofted)
  delete g.contact
  assert.notDeepEqual(lofted.pose.torso, sampleTouch(g).pose.torso)
})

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

test('o pé de apoio fica no mesmo lugar ao cruzar em corrida e solta ao retomar a passada', () => {
  for (const y of [-1, 1]) {
    const g = startArcade(match, catalog, 80)
    for (const p of g.players) if (p.side === 1) p.x = 100
    const render = createArcadeMotion()
    const solve = createPoseSolver()
    const out = newPose()
    const i = g.owner
    for (let n = 0; n < 13; n++) {
      stepArcade(g, [{ ...move, sprint: true }, idle])
      for (let frame = 0; frame < 3; frame++) render(g, 0, 1 / 60)
    }
    assert.ok(g.players[i].vx > 7)
    stepArcade(g, [{ ...idle, y, action: 'pass' }, idle])
    let plant: Vector3 | undefined
    let contacts = 0
    for (let n = 0; n < 23; n++) {
      if (n > 0 && n % 3 === 0) stepArcade(g, [idle, idle])
      const { frame, minute } = render(g, 0, 1 / 60)
      const a = frame.actors[i]
      const strike = a.strike
      const pose = solve(out, frame, i, minute, a.physique!.seed)
      if (n === 0) assert.ok(strike && strike.time < -0.13)
      if (strike && strike.time >= -0.05 && strike.time <= 0.06) {
        const l = pose.limbs.find((l) => l.side !== strike.foot)!
        const boot = new Vector3(0, -0.04, 0.21).applyQuaternion(l.boot).add(l.ankle).applyMatrix4(pose.body)
        plant ??= boot
        assert.ok(boot.distanceTo(plant) < 0.035)
        assert.ok(boot.y < 0.08)
        contacts++
      }
      if (n === 22) {
        assert.equal(a.strike, undefined)
        assert.ok(Math.hypot(a.vx, a.vy) > 1)
      }
    }
    assert.ok(contacts >= 5)
  }
})

test('o receptor se prepara só para o passe que vem na direção dele', () => {
  const simulate = (velocity: number) => {
    const g = startArcade(match, catalog, 33)
    const render = createArcadeMotion()
    const receiver = 10
    const p = g.players[receiver]
    g.kicker = g.owner
    g.owner = -1
    g.receiver = receiver
    g.flight = 8
    g.tick = 8
    Object.assign(p, { x: 61, y: 27, vx: -1.5, vy: 0, heading: -Math.PI / 2 })
    Object.assign(g.ball, { x: 58.45, y: 27, z: 0, vx: velocity, vy: 0 })
    render(g, 0, 1 / 60)
    const before = structuredClone(g)
    const a = render(g, 0, 1 / 60).frame.actors[receiver]
    assert.deepEqual(g, before)
    return a
  }
  const incoming = simulate(19)
  const away = simulate(-19)
  assert.ok(incoming.control > 0.45)
  assert.equal(away.control, 0)
  assert.ok(incoming.acceleration! < away.acceleration!)
  assert.ok(Math.abs(incoming.heading - away.heading) > 0.012)
})

test('um mesmo quadro atrasado não dispara um segundo chute', () => {
  const g = startArcade(match, catalog, 3)
  const render = createArcadeMotion()
  const i = g.owner
  render(g, 0, 1 / 60)
  stepArcade(g, [{ ...move, action: 'shoot' }, idle])
  let previous = -Infinity
  for (let n = 0; n < 50; n++) {
    const a = render(g, 0, 1 / 60).frame.actors[i]
    assert.ok(a.strike && a.strike.time >= previous)
    previous = a.strike.time
    if (n > 18) assert.equal(a.kick, 0)
  }
})

function incomingShot(z: number, dir: -1 | 1) {
  const g = startArcade(match, catalog, 37)
  g.tick = 12
  g.flight = 8
  g.kicker = g.owner
  g.owner = -1
  g.shooting = true
  for (const p of g.players) p.y = 4
  const blocker = 15
  Object.assign(g.players[blocker], { x: 40, y: 34, heightCm: 180 })
  Object.assign(g.ball, { x: 40 - 0.85 * dir, y: 34, z, vx: 30 * dir, vy: 0, vz: 0 })
  return { g, blocker }
}

test('um quadro atrasado não antecipa a bola através do marcador nem prende o lançamento alto', () => {
  for (const fps of [30, 60, 120])
    for (const dir of [-1, 1] as const) {
      for (const z of [0, 1.1, 2.2]) {
        const { g } = incomingShot(z, dir)
        const render = createArcadeMotion()
        const frozen = structuredClone(g)
        let b = render(g, 0, 1 / fps).frame.ball
        for (let n = 0; n < 10; n++) {
          b = render(g, 0, 1 / fps).frame.ball
          if (z < 2) assert.ok((40 - b.x) * dir >= (z ? 0.369 : 0.429))
        }
        if (z > 2) assert.ok((b.x - 40) * dir > 0.4)
        assert.deepEqual(g, frozen)
      }
    }
})

test('no ricochete a bola sai do ponto de impacto sem atravessar o corpo ou disparar chute do defensor', () => {
  for (const dir of [-1, 1] as const) {
    const { g, blocker } = incomingShot(1.1, dir)
    const render = createArcadeMotion()
    render(g, 0, 1 / 60)
    g.tick++
    g.shooting = false
    g.kicker = blocker
    g.contact = 'block'
    g.flight = 0
    const x = 40 - 0.37 * dir
    Object.assign(g.ball, { x, vx: -13 * dir })
    for (let tick = 0; tick <= 4; tick++) {
      if (tick) {
        g.tick++
        g.flight++
        g.ball.x += g.ball.vx / 20
      }
      for (let i = 0; i < 3; i++) {
        const { frame } = render(g, 0, 1 / 60)
        assert.equal(frame.actors[blocker].strike, undefined)
        assert.ok((frame.ball.x - x) * dir <= 1e-6)
      }
    }
  }
})

test('a recepção por trás gira em volta das pernas antes de levar a bola à frente', () => {
  const g = startArcade(match, catalog, 41)
  const render = createArcadeMotion()
  const runner = g.players[g.owner]
  runner.heading = Math.PI / 2
  g.trapAngle = -Math.PI / 2
  let x = 0
  for (let held = 0; held <= 5; held++) {
    g.tick = 20 + held
    g.held = held
    for (let i = 0; i < 3; i++) {
      const { ball } = render(g, 0, 1 / 60).frame
      x = ball.x - runner.x
      assert.ok(Math.hypot(x, ball.y - runner.y) > 0.42)
      if (!held) assert.ok(x < 0)
    }
  }
  assert.ok(x > 0.45)
})

test('a extrapolação não mistura dois atletas de frente e encurta a passada no impacto', () => {
  for (const fps of [30, 60, 120]) {
    const g = startArcade(match, catalog, 31)
    g.tick = 60
    Object.assign(g.players[4], { x: 40, y: 28, vx: 8, vy: 1 })
    Object.assign(g.players[12], { x: 41.18, y: 28, vx: -8, vy: 1 })
    const original = structuredClone(g)
    const render = createArcadeMotion()
    let previous = render(g, 0, 1 / fps).frame
    for (let n = 0; n < 8; n++) {
      const { frame } = render(g, 0, 1 / fps)
      const a = frame.actors[4],
        b = frame.actors[12],
        before = previous.actors[4]
      assert.ok(b.x - a.x >= 0.979, `${fps} fps`)
      assert.ok(a.y > 28 && Math.abs(a.y - b.y) < 1e-6)
      const moved = Math.hypot(a.x - before.x, a.y - before.y)
      assert.ok(Math.abs((a.stride - before.stride) * a.metresPerRadian! - moved) < 1e-6)
      previous = frame
    }
    assert.deepEqual(g, original)
  }
})

test('na correção de rede os jogadores contornam o contato em vez de trocar de lado pelo centro', () => {
  const g = startArcade(match, catalog, 24)
  const poses = [
    { x: 41, y: 20 },
    { x: 40, y: 20 },
  ]
  const previous = [
    { x: 40, y: 20 },
    { x: 41, y: 20 },
  ]
  const a = poses[0],
    b = poses[1]
  Object.assign(g.players[0], a)
  Object.assign(g.players[1], b)
  separatePoses(g, poses, previous, 0.12)
  assert.ok(a.x < b.x)
  for (let i = 0; i < 36; i++) {
    assert.ok(Math.hypot(a.x - b.x, a.y - b.y) >= 0.979)
    for (let j = 0; j < 2; j++) {
      Object.assign(previous[j], poses[j])
      poses[j].x += (g.players[j].x - poses[j].x) * 0.15
      poses[j].y += (g.players[j].y - poses[j].y) * 0.15
    }
    separatePoses(g, poses, previous, 1 / 60)
  }
  assert.ok(a.x > b.x)
})

test('a disputa de ombro deixa o condutor e a bola no mesmo lugar em ambas as câmeras', () => {
  const g = startArcade(match, catalog, 17)
  g.tick = 30
  const carrier = g.players[g.owner]
  Object.assign(carrier, { x: 50, y: 27, vx: 5, vy: 0 })
  Object.assign(g.players[16], { x: 50, y: 28.02, vx: 5, vy: -7 })
  const alone = structuredClone(g)
  alone.players[16].y = 40
  const normal = createArcadeMotion(),
    home = createArcadeMotion(),
    away = createArcadeMotion()
  for (let n = 0; n < 5; n++) {
    const base = normal(alone, 0, 1 / 60).frame
    const a = home(g, 0, 1 / 60).frame
    const b = away(g, 1, 1 / 60).frame
    assert.deepEqual(a.ball, base.ball)
    assert.deepEqual(a.actors[g.owner], base.actors[g.owner])
    assert.deepEqual(a.actors, b.actors)
    assert.ok(a.actors[16].y - a.actors[g.owner].y >= 0.979)
  }
})

test('a linha lateral mantém a distância de contato sem deslocar o portador para fora', () => {
  for (const owner of [0, 1, 2]) {
    const g = startArcade(match, catalog, 13)
    g.owner = owner
    const pair = [
      { x: 0.5, y: 0.5 },
      { x: 0.5, y: 1.18 },
    ]
    const copy = structuredClone(pair)
    separatePoses(
      g,
      pair,
      [
        { x: 0.5, y: 0.5 },
        { x: 0.5, y: 1.51 },
      ],
      1 / 60,
    )
    const [a, b] = pair
    assert.ok(Math.hypot(a.x - b.x, a.y - b.y) > 0.979)
    assert.ok(pair.every((p) => p.x >= 0.5 && p.y >= 0.5))
    if (owner < 2) assert.deepEqual(pair[owner], copy[owner])
  }
})
