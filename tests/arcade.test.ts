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

const lob: Pad = { ...idle, action: 'lob', power: 0.5 }
const header: Pad = { ...idle, action: 'header', y: 1 }
const slide: Pad = { ...idle, action: 'slide' }

function wing(side: 0 | 1 = 0) {
  const g = startArcade(match, catalog, 32, side ? HALF_TICKS : 0)
  const own = g.owner
  const target = side * 11 + 10
  for (const [i, p] of g.players.entries()) {
    if (p.depth < 0) continue
    const x = i === own ? 81 : i === target ? 90 : 20 + i
    p.x = side ? 105 - x : x
    p.y = i === own ? 12 : i === target ? 34 : 56
  }
  stepArcade(g, side ? [idle, lob] : [lob, idle])
  assert.equal(g.receiver, target)
  assert.equal(g.contact, 'lob')
  assert.equal(g.events.at(-1)?.type, 'cross')
  assert.ok(g.aerial)
  return g
}

test('lançamento pela ponta tem arco e permite finalizar de cabeça de ambos os lados', () => {
  for (const side of [0, 1] as const) {
    const g = wing(side)
    const receiver = g.receiver
    const a = g.aerial!
    assert.ok(a.at - g.tick >= 20)
    const vy = g.ball.vy
    stepArcade(g, side ? [idle, header] : [header, idle])
    assert.equal(g.aerial?.bids[side]?.index, receiver)
    assert.equal(g.ball.vy, vy)
    run(g, a.at - g.tick - 4, idle, idle)
    assert.ok(g.ball.z > a.z && g.ball.vz < 0)
    assert.equal(g.players[receiver].jumpAt, a.at)
    const resumed: Arcade = JSON.parse(JSON.stringify(g))
    for (const current of [g, resumed]) {
      run(current, 4, idle, idle)
      assert.equal(current.aerial, undefined)
      assert.equal(current.kicker, receiver)
      assert.equal(current.contact, 'header')
      assert.equal(current.lastTouchId, current.players[receiver].id)
      assert.equal(current.shooting, true)
      assert.ok(Math.abs(current.ball.z - a.z) < 0.001)
      assert.ok(current.ball.vx * (side ? -1 : 1) > 10)
      assert.ok(current.ball.vy > 0)
      assert.equal(current.events.at(-1)?.type, 'shot')
      run(current, 9, idle, idle)
      assert.equal(current.players[receiver].jumpAt, undefined)
    }
    assert.deepEqual(g, resumed)
  }
})

test('um zagueiro em posição disputa o cruzamento e pode afastar de cabeça', () => {
  const g = wing()
  const original = g.receiver
  const a = g.aerial!
  const defender = 15
  Object.assign(g.players[defender], { x: a.x + 0.33, y: a.y, heightCm: 197, skill: 1 })
  Object.assign(g.players[original], { heightCm: 171, skill: 0.5, stamina: 0.25 })
  stepArcade(g, [header, header])
  assert.deepEqual(
    g.aerial!.bids.map((b) => b?.index),
    [original, defender],
  )
  run(g, a.at - g.tick, idle, idle)
  assert.equal(g.contact, 'header')
  assert.equal(g.kicker, defender)
  assert.equal(g.possession, 1)
  assert.equal(g.shooting, false)
  assert.ok(g.ball.vx < 0)
})

test('apertar cabeceio não teletransporta um jogador distante e não vira chute no chão', () => {
  const g = wing()
  const a = g.aerial!
  g.players[g.receiver].x = 36
  stepArcade(g, [header, header])
  run(g, a.at - g.tick, idle, idle)
  assert.equal(g.aerial, undefined)
  assert.notEqual(g.contact, 'header')
  assert.equal(g.shooting, false)
  assert.ok(g.players.every((p) => p.jumpAt === undefined))
  const kickoff = startArcade(match, catalog, 325)
  stepArcade(kickoff, [header, idle])
  assert.ok(kickoff.owner >= 0)
  assert.equal(kickoff.shooting, false)
})

test('a IA cruza para um companheiro livre e cabeceia sem comando humano', () => {
  const g = startArcade(match, catalog, 12)
  const receiver = 10
  g.held = 9
  Object.assign(g.players[g.owner], { x: 87, y: 13 })
  Object.assign(g.players[receiver], { x: 92, y: 34 })
  for (const p of g.players) if (p.side === 1 && p.depth >= 0) p.x = 42
  stepArcade(g, [null, idle])
  assert.equal(g.contact, 'lob')
  assert.equal(g.receiver, receiver)
  run(g, g.aerial!.at - g.tick, null, idle)
  assert.equal(g.contact, 'header')
  assert.equal(g.kicker, receiver)
  assert.ok(g.shooting)
})

function slidePlay() {
  const g = startArcade(match, catalog, 10)
  const p = g.players[g.selected[1]]
  p.x = g.ball.x + 3.5
  p.y = g.ball.y
  g.held = 11
  return { g, p }
}

test('carrinho exige contato, toca a bola para frente e precisa de recuperação', () => {
  const { g, p } = slidePlay()
  const first = g.owner
  stepArcade(g, [idle, slide])
  assert.equal(p.slideAt, 1)
  assert.equal(g.owner, first)
  assert.ok(p.vx < 0 && p.stamina < 1)
  for (let n = 0; n < 12 && g.owner === first; n++) stepArcade(g, [idle, slide])
  assert.equal(g.contact, 'slide')
  assert.equal(g.owner, -1)
  assert.equal(g.possession, 1)
  assert.equal(g.lastTouchId, p.id)
  assert.equal(g.events.at(-1)?.type, 'tackle')
  assert.ok(g.ball.vx < 0)
  assert.equal(p.slideAt, 1)
  run(g, 23 - g.tick, idle, idle)
  assert.equal(p.slideAt, undefined)
  assert.ok(p.recovery > 0)
})

test('carrinho fora da direção não rouba a bola nem muda de rumo durante o deslize', () => {
  const { g, p } = slidePlay()
  const y = p.y
  stepArcade(g, [idle, { ...slide, y: 1 }])
  run(g, 12, idle, { ...slide, x: -1 })
  assert.equal(g.possession, 0)
  assert.equal(g.events.length, 0)
  assert.equal(p.slideAt, 1)
  assert.ok(p.y > y + 2.8)
  assert.equal(p.heading, 0)
})

test('o carrinho intercepta um passe rasteiro e deixa passar uma bola alta', () => {
  for (const high of [false, true]) {
    const { g, p } = slidePlay()
    g.kicker = g.owner
    g.owner = -1
    p.x = g.ball.x + 7.7
    Object.assign(g.ball, { vx: 20, z: high ? 2 : 0, vz: 0 })
    stepArcade(g, [idle, slide])
    run(g, 4, idle, idle)
    assert.equal(g.contact, high ? undefined : 'slide')
    assert.equal(g.possession, high ? 0 : 1)
  }
})

test('a IA domina o lançamento sem pressão no meio e conserva a posse', () => {
  const g = startArcade(match, catalog, 91)
  for (const p of g.players) if (p.side === 1) p.x = 94
  stepArcade(g, [lob, idle])
  const receiver = g.receiver
  assert.ok(g.aerial)
  run(g, g.aerial.at - g.tick, null, idle)
  assert.notEqual(g.contact, 'header')
  assert.equal(g.players[receiver].jumpAt, undefined)
  run(g, 3, null, idle)
  assert.equal(g.owner, receiver)
})

test('a troca cancela o salto agendado e aplica a altura do reserva', () => {
  const g = wing()
  const i = g.receiver
  const at = g.aerial!.at
  stepArcade(g, [header, idle])
  run(g, at - g.tick - 4, idle, idle)
  const p = g.players[i]
  assert.equal(p.jumpAt, at)
  substituteRunner(g, 0, p.id, { ...catalog.get(p.id)!, id: 'reserve', heightCm: 193 }, '4-3-3')
  assert.equal(p.heightCm, 193)
  assert.equal(p.jumpAt, undefined)
  assert.equal(g.aerial!.bids[0], null)
  run(g, 4, idle, idle)
  assert.notEqual(g.contact, 'header')
})

test('a inversão de corrida freia o corpo, gira sem saltos e retoma o controle', () => {
  const g = startArcade(match, catalog, 11)
  const p = g.players[g.owner]
  p.x = 34
  const runFast = { ...move, sprint: true }
  run(g, 14, runFast, idle)
  assert.ok(p.vx > 8)
  const peak = p.x
  let closest = Infinity
  for (let i = 0; i < 20; i++) {
    const before = p.heading
    stepArcade(g, [{ ...runFast, x: -1 }, idle])
    assert.ok(Math.abs(p.heading - before) < 0.6)
    assert.ok(Math.hypot(g.ball.x - p.x, g.ball.y - p.y) < 0.87)
    if (i === 0) assert.ok(p.vx > 0 && p.x > peak)
    closest = Math.min(closest, Math.abs(p.vx))
  }
  assert.ok(closest < 0.75)
  assert.ok(p.x < peak && p.vx < -7.7 && Math.sin(p.heading) < -0.99)
  run(g, 10, idle, idle)
  assert.equal(p.vx, 0)
  const phase = p.stride
  run(g, 4, idle, idle)
  assert.equal(p.stride, phase)
})

test('o marcador recua de frente para a bola e vira para correr quando o usuário acelera', () => {
  const g = startArcade(match, catalog, 51)
  const i = g.selected[1]
  g.switchLock[1] = 60
  const p = g.players[i]
  p.x = g.ball.x + 3.4
  p.y = g.ball.y
  const start = p.x
  run(g, 11, idle, move)
  assert.ok(p.x > start + 1 && p.vx > 3)
  assert.ok(Math.sin(p.heading) < -0.95)
  run(g, 13, idle, { ...move, sprint: true })
  assert.ok(p.vx > 7.8)
  assert.ok(Math.sin(p.heading) > 0.95)
})

test('um jogador mais alto cobre a mesma distância com menos passadas', () => {
  const travel = (heightCm: number) => {
    const g = startArcade(match, catalog, 96)
    const p = g.players[g.owner]
    p.heightCm = heightCm
    const before = p.stride
    run(g, 12, move, idle)
    return { x: p.x, phase: p.stride - before }
  }
  const short = travel(164),
    tall = travel(194)
  assert.equal(tall.x, short.x)
  assert.ok(short.phase > tall.phase * 1.12)
})

test('os dois atacantes sem bola abrem opções distintas para um cruzamento', () => {
  const g = startArcade(match, catalog, 13)
  const carrier = g.players[g.owner]
  carrier.x = 81
  carrier.y = 9
  const near = g.players[8],
    far = g.players[10]
  Object.assign(near, { x: 83, y: 26 })
  Object.assign(far, { x: 83, y: 46 })
  for (const p of g.players) if (p.side === 1 && p.depth >= 0) p.x = 59
  run(g, 16, idle, idle)
  assert.equal(g.players[g.owner], carrier)
  assert.ok(near.x > 85 && far.x > 84)
  assert.ok(near.y > 26 && far.y < 46 && far.y - near.y > 6)
})

function incoming(side: 0 | 1, offset: number, height: number, speed: number, secs = 0.41) {
  const g = startArcade(match, catalog, 81)
  const dir = side === 1 ? -1 : 1
  const keeper = g.players[side * 11]
  keeper.x = side === 1 ? 102.9 : 2.1
  keeper.y = 34
  const x = keeper.x + dir * 0.32
  g.kicker = side === 1 ? 9 : 20
  g.owner = -1
  g.possession = side ? 0 : 1
  g.shooting = true
  g.ball = {
    x: x + dir * speed * secs,
    y: 34 + offset,
    z: 0,
    vx: -dir * speed,
    vy: 0,
    vz: (height - 0.14) / secs + 4.9 * secs,
  }
  return g
}

test('o goleiro encaixa com a bola nas mãos, amortece e respeita o passe pedido durante a queda', () => {
  for (const side of [0, 1] as const) {
    const g = incoming(side, 0.25, 1.19, 23)
    const i = side * 11
    const keeper = g.players[i]
    run(g, 9, idle, idle)
    assert.equal(g.owner, i)
    assert.equal(keeper.save?.kind, 'catch')
    assert.equal(g.events.at(-1)?.save?.kind, 'catch')
    assert.ok(Math.abs(g.ball.z + 0.14 - 1.19) < 0.001)
    const pass: Pad = { ...idle, action: 'pass' }
    stepArcade(g, side ? [idle, pass] : [pass, idle])
    run(g, 10, idle, idle)
    assert.equal(g.owner, i)
    assert.ok(g.ball.z > 0)
    run(g, 4, idle, idle)
    assert.equal(g.kicker, i)
    assert.equal(g.owner, -1)
    assert.equal(g.firstTouch, undefined)
    assert.equal(keeper.save, undefined)
  }
})
test('espalmada lateral solta a bola e os dois lados partem para o rebote, também após retomar o estado salvo', () => {
  for (const side of [0, 1] as const) {
    const g = incoming(side, 2.85, 0.24, 29)
    run(g, 8, idle, idle)
    assert.equal(g.players[side * 11].save?.kind, 'attempt')
    const copy: Arcade = JSON.parse(JSON.stringify(g))
    stepArcade(g, [idle, idle])
    assert.equal(g.owner, -1)
    assert.equal(g.shooting, false)
    assert.equal(g.contact, 'parry')
    assert.equal(g.kicker, side * 11)
    assert.equal(g.events.at(-1)?.save?.kind, 'parry')
    assert.ok(g.ball.vx * (side ? -1 : 1) > 0 && g.ball.vy > 0)
    assert.ok(g.selected.every((i) => i % 11 !== 0))
    assert.ok(g.players[side * 11].recovery > 0)
    run(g, 55, idle, idle)
    run(copy, 56, idle, idle)
    assert.deepEqual(copy, g)
    assert.equal(g.events.filter((e) => e.type === 'save').length, 1)
    assert.equal(g.players[side * 11].save, undefined)
  }
})
test('um desvio por cima do travessão concede escanteio ao ataque', () => {
  const g = incoming(1, -2.85, 2.3, 29)
  run(g, 9, idle, idle)
  assert.equal(g.contact, 'parry')
  assert.ok(g.ball.vz > 0 && g.ball.vx > 0)
  run(g, 6, idle, idle)
  assert.deepEqual(g.score, [0, 0])
  assert.equal(g.possession, 0)
  assert.deepEqual(
    g.events.map((e) => e.type),
    ['save', 'corner'],
  )
})
test('o goleiro não alcança uma finalização fora do salto nem resgata uma bola que já passou', () => {
  const tight = incoming(1, 3.3, 2.3, 29)
  run(tight, 11, idle, idle)
  assert.deepEqual(tight.score, [1, 0])
  assert.equal(tight.players[11].save?.kind, 'miss')
  const past = incoming(0, 0, 0.5, 32)
  past.ball.x = 1.33
  stepArcade(past, [idle, idle])
  assert.deepEqual(past.score, [0, 1])
  assert.equal(past.events.length, 1)
})
test('a defesa usa o instante do contato mesmo se o chute cruzar as luvas e a linha num só passo', () => {
  const g = incoming(1, 0, 0.66, 34, 0.016)
  g.players[11].x = 104.4
  g.ball.x = 104.08 - 34 * 0.016
  stepArcade(g, [idle, idle])
  assert.equal(g.contact, 'parry')
  assert.equal(g.events[0]?.type, 'save')
  assert.deepEqual(g.score, [0, 0])
})
