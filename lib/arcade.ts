import type { Match, MatchEvent, MatchSide, Player, Style } from './types'
import { effectiveRating, formations } from './tactics'

export type Side = 0 | 1
export type Pad = {
  x: number
  y: number
  sprint: boolean
  action?: 'pass' | 'shoot' | 'switch' | 'tackle'
  power?: number
}

type Point = { x: number; y: number }
type Body = Point & { vx: number; vy: number }
type Runner = Body & {
  id: string
  side: Side
  depth: number
  lane: number
  skill: number
  stamina: number
  heading: number
  stride: number
  kick: number
  dive: number
  recovery: number
}
export type Arcade = {
  tick: number
  seed: number
  teams: [string, string]
  styles: [Style, Style]
  players: Runner[]
  ball: Body & { z: number; vz: number }
  selected: [number, number]
  switchLock: [number, number]
  possession: Side
  owner: number
  receiver: number
  kicker: number
  flight: number
  shooting: boolean
  anticipation: number
  held: number
  restart: number
  score: [number, number]
  events: MatchEvent[]
  // A one-touch request is valid for the intended receiver only.
  firstTouch?: { receiver: number; until: number; pad: Pad }
  lastTouchId?: string
}

// Metres, seconds and a shared 20 Hz clock. No ambient time or random source.
export const DT_MS = 50
export const HALF_TICKS = (5 * 60 * 1000) / DT_MS
export const MATCH_TICKS = 2 * HALF_TICKS
const dt = DT_MS / 1000
const clamp = (n: number, lo = 0, hi = 1) => Math.max(lo, Math.min(n, hi))
const sign = (s: Side) => (s ? -1 : 1)
const other = (s: Side): Side => (s ? 0 : 1)
const goal = (s: Side) => (s ? 0 : 105)
const length2D = (x: number, y: number) => Math.sqrt(x * x + y * y)
const distance = (p: Point, q: Point) => length2D(p.x - q.x, p.y - q.y)
const minute = (g: Arcade) => Math.max(1, Math.floor((90 * g.tick) / MATCH_TICKS))

function random(g: Arcade) {
  g.seed = (Math.imul(1664525, g.seed) + 1013904223) >>> 0
  return g.seed / 4294967296
}

function skillAt(player: Player | undefined, formation: string, slot: number) {
  const role = formations[formation][slot]
  return clamp(((player ? effectiveRating(player, role) : 70) - 58) / 38)
}

// A substitution changes the athlete in a tactical slot. Ball ownership, markers
// and camera tracking are keyed by the slot and therefore survive the change.
export function substituteRunner(
  game: Arcade,
  side: Side,
  outId: string,
  incoming: Player,
  formation: MatchSide['formation'],
): void {
  const i = game.players.findIndex((p) => p.side === side && p.id === outId)
  if (
    i === -1 ||
    game.players.some((p) => p.id === incoming.id) ||
    !Object.hasOwn(formations, formation) ||
    (incoming.position === 'GOL') !== (i % 11 === 0)
  )
    throw Error('Substituição inválida.')
  const p = game.players[i]
  p.id = incoming.id
  p.skill = skillAt(incoming, formation, i % 11)
  p.stamina = 1
  p.vx = p.vy = p.kick = p.dive = p.recovery = 0
  if (game.owner === i) carry(game, p)
  delete game.firstTouch
}

function squad(xi: MatchSide, side: Side, catalog: Map<string, Player>): Runner[] {
  const shape = Object.hasOwn(formations, xi.formation) ? xi.formation : '4-3-3'
  const rows = [1, ...shape.split('-').map(Number)]
  let slot = 0
  return rows.flatMap((count, row) =>
    Array.from({ length: count }, (_, col) => {
      const id = xi.lineup[slot]
      const player = catalog.get(id)
      return {
        id,
        side,
        skill: skillAt(player, shape, slot),
        lane: sign(side) * (col - (count - 1) / 2) * Math.min(18, 48 / Math.max(1, count - 1)) || 0,
        depth: row ? (row - 1) / (rows.length - 2) : -1,
        x: 0,
        y: 0,
        vx: 0,
        vy: 0,
        stamina: 1,
        heading: (sign(side) * Math.PI) / 2,
        stride: slot++ * 1.37,
        kick: 0,
        dive: 0,
        recovery: 0,
      }
    }),
  )
}

export function startArcade(
  match: Match,
  catalog: Map<string, Player>,
  seed: number,
  elapsedTicks = 0,
): Arcade {
  if (match.homeXI?.lineup.length !== 11 || match.awayXI?.lineup.length !== 11)
    throw Error('As duas escalações precisam de 11 jogadores.')
  const events = (match.events ?? []).map((e) => ({ ...e }))
  const goals = match.goals ?? events.filter((e) => e.type === 'goal')
  if (match.goals) {
    // The public score, not a hidden simulator result, is authoritative on takeover.
    const missing = [...goals]
    for (let i = events.length - 1; i >= 0; i--) {
      const event = events[i]
      if (event.type !== 'goal') continue
      const at = missing.findIndex(
        (g) => g.team === event.team && g.player === event.player && g.minute === event.minute,
      )
      if (at < 0) events.splice(i, 1)
      else missing.splice(at, 1) // Keep the original play, including the assist.
    }
    for (const goal of missing) events.push({ ...goal, type: 'goal' })
    if (missing.length) events.sort((a, b) => a.minute - b.minute)
  }
  const game: Arcade = {
    tick: clamp(Math.floor(elapsedTicks), 0, MATCH_TICKS),
    seed: seed >>> 0,
    teams: [match.home, match.away],
    styles: [match.homeXI.style, match.awayXI.style],
    players: [...squad(match.homeXI, 0, catalog), ...squad(match.awayXI, 1, catalog)],
    ball: { x: 52.5, y: 34, z: 0, vx: 0, vy: 0, vz: 0 },
    selected: [9, 20],
    switchLock: [0, 0],
    possession: 0,
    owner: -1,
    receiver: -1,
    kicker: -1,
    flight: 0,
    shooting: false,
    anticipation: 0,
    held: 0,
    restart: 0,
    score: [0, 0],
    events,
  }
  for (const e of goals) game.score[e.team === match.home ? 0 : 1]++
  const last = goals.at(-1)
  const afterBreak = game.tick >= HALF_TICKS && (!last || last.minute <= 45)
  kickOff(game, afterBreak || last?.team === match.home ? 1 : 0)
  return game
}

function nearest(g: Arcade, side: Side, target: Point, omit = -1) {
  let best = -1,
    cost = Infinity
  for (let i = side * 11 + 1; i < side * 11 + 11; i++) {
    if (i === omit) continue
    const p = g.players[i]
    const d = (p.x - target.x) ** 2 + (p.y - target.y) ** 2
    if (d < cost) {
      best = i
      cost = d
    }
  }
  return best
}

function record(g: Arcade, i: number, type: MatchEvent['type'], target?: number) {
  // Keep the highlight feed bounded, even under a flood of shots. Goals are never dropped.
  if (type !== 'goal' && g.events.length >= 144) return
  const p = g.players[i]
  const e: MatchEvent = { type, team: g.teams[p.side], player: p.id, minute: minute(g) }
  if ((type === 'goal' || type === 'miss') && g.lastTouchId) e.player = g.lastTouchId
  if (target !== undefined) e.target = g.players[target].id
  g.events.push(e)
}

function take(g: Arcade, i: number) {
  const p = g.players[i]
  if (g.possession !== p.side) g.switchLock[g.possession] = 0
  g.possession = p.side
  g.owner = i
  g.selected[p.side] = i
  g.switchLock[p.side] = 0
  delete g.lastTouchId
  if (g.firstTouch && g.firstTouch.receiver !== i) delete g.firstTouch
  g.receiver = g.kicker = -1
  g.held = g.flight = 0
  g.shooting = false
  carry(g, p)
}

function carry(g: Arcade, p: Runner) {
  // Faster dribbles expose the ball on the forward stride, close touches protect it.
  const pace = clamp(length2D(p.vx, p.vy) / 8)
  const d = 0.57 + 0.13 * pace + (0.065 + 0.13 * pace) * Math.cos(p.stride)
  const b = g.ball
  b.x = clamp(p.x + d * Math.sin(p.heading), 0.08, 104.92)
  b.y = clamp(p.y + d * Math.cos(p.heading), 0.08, 67.92)
  b.z = b.vz = 0
  b.vx = p.vx
  b.vy = p.vy
}

function kickOff(g: Arcade, side: Side) {
  delete g.firstTouch
  g.restart = 0
  g.anticipation = 0
  for (const p of g.players) {
    const dx = p.depth < 0 ? 3 : 16 + p.depth * (p.side === side ? 29 : 26)
    p.x = p.side ? 105 - dx : dx
    p.y = 34 + p.lane
    p.vx = p.vy = p.recovery = p.kick = p.dive = 0
    p.heading = (sign(p.side) * Math.PI) / 2
  }
  g.switchLock = [0, 0]
  const i = nearest(g, side, { x: 52.5, y: 34 })
  const p = g.players[i]
  p.x = 52.5 - sign(side) * 0.57
  p.y = 34
  take(g, i)
  g.selected[other(side)] = nearest(g, other(side), g.ball)
}

function advance(p: Runner, dx: number, dy: number, speed: number, sprint = false) {
  const length = Math.max(1, length2D(dx, dy))
  const fast = sprint && length2D(dx, dy) > 0.35
  const v = speed * (0.93 + p.skill * 0.12) * (fast ? 1 + 0.44 * p.stamina : 1)
  const ax = (dx / length) * v - p.vx,
    ay = (dy / length) * v - p.vy
  const braking = p.vx * ax + p.vy * ay < 0
  const rate = Math.min(1, (dt * (braking ? 24 : 16 + 4 * p.skill)) / Math.max(0.01, length2D(ax, ay)))
  p.vx += ax * rate
  p.vy += ay * rate
  p.x = clamp(p.x + p.vx * dt, 0.55, 104.45)
  p.y = clamp(p.y + p.vy * dt, 0.55, 67.45)
  const pace = length2D(p.vx, p.vy)
  if (pace > 0.2) {
    const delta = Math.atan2(p.vx, p.vy) - p.heading
    p.heading += clamp(delta - 2 * Math.PI * Math.round(delta / (2 * Math.PI)), -0.44, 0.44)
    p.stride += pace * dt * 2.18
  }
  p.stamina = clamp(p.stamina + (fast && pace > 4 ? -0.004 : pace > 5.5 ? 0.0004 : 0.0026))
}

// Shift the block towards the play. Front runners give width and midfielders
// offer a return pass, while defenders cover the space behind the pressing line.
function support(g: Arcade, p: Runner) {
  const s = p.side,
    b = g.ball
  const own = g.possession === s,
    style = g.styles[s]
  const progress = (s ? 105 - b.x : b.x) / 105
  const push =
    style === 'attack'
      ? 5
      : style === 'defense'
        ? -5
        : style === 'counter'
          ? own
            ? 5
            : -3
          : style === 'press'
            ? 3
            : 0
  const drift = Math.sin(g.tick * 0.014 + p.lane + p.depth) * 2
  const target = (own ? 11 + progress * 54 : 6 + progress * 50) + p.depth * 36 + push + drift
  const x = clamp(target, 7, 96)
  // Wingers cut in near the penalty area. The last line closes lanes to goal.
  const width = own
    ? 1 - 0.39 * p.depth * clamp((progress - 0.6) / 0.32)
    : 0.76 - 0.33 * (1 - p.depth) * clamp((0.5 - progress) / 0.38)
  const y = clamp(34 + p.lane * width + (b.y - 34) * 0.24 + drift, 3, 65)
  advance(p, (s ? 105 - x : x) - p.x, y - p.y, own && style === 'counter' ? 6.55 : 5.25)
}

function keeper(g: Arcade, p: Runner) {
  const b = g.ball
  const depth = Math.abs(b.x - goal(other(p.side)))
  const coming = g.shooting && g.possession !== p.side
  let y = clamp(34 + (b.y - 34) * 0.26, 31.45, 36.55)
  const x = goal(other(p.side)) + sign(p.side) * clamp(depth * 0.135, 1.35, 5.4)
  if (coming && b.vx) {
    // Blend the reaction instead of rounding ability to whole ticks.
    const reaction = clamp((g.flight - (3.4 - 1.05 * p.skill)) * 0.8)
    const intercept = clamp(b.y + ((p.x - b.x) / b.vx) * b.vy + g.anticipation, 30.5, 37.5)
    y += (intercept - y) * reaction
    if (depth < 8) p.dive = clamp(y - p.y, -1, 1)
  }
  advance(p, x - p.x, y - p.y, coming ? 4.9 : 4)
  p.heading = (sign(p.side) * Math.PI) / 2
}

// Find a teammate in the stick's cone. The computer also discounts passes
// through occupied channels and looks for a player facing the goal.
function passTarget(g: Arcade, p: Runner, pad: Pad | null) {
  const side = p.side
  const strength = pad ? length2D(pad.x, pad.y) : 0
  const aim = pad && strength > 0.18
  const ax = aim ? pad.x / strength : sign(side),
    ay = aim ? pad.y / strength : 0
  const power = clamp(pad?.power ?? 0.42)
  const preferred = pad ? 6 + 36 * power * power : 14
  let best = -1,
    bestScore = -Infinity
  for (let i = side * 11 + 1; i < side * 11 + 11; i++) {
    if (i === g.owner) continue
    const q = g.players[i]
    const dx = q.x - p.x,
      dy = q.y - p.y,
      d = Math.max(0.1, length2D(dx, dy))
    const progress = dx * sign(side)
    const alignment = (dx * ax + dy * ay) / d
    let score =
      alignment * (aim ? 44 : 9) +
      progress * (aim ? 0.04 : 0.48) -
      Math.abs(d - preferred) * (pad ? 0.95 : 0.53)
    if (d < 5) score -= 16
    if (!aim) score -= Math.max(0, d - Math.max(29, preferred)) * 1.4 + Math.abs(q.y - 34) * 0.17
    score += Math.min(distance(q, g.players[nearest(g, other(side), q)]), 10)
    for (let j = other(side) * 11 + 1; j < other(side) * 11 + 11; j++) {
      const r = g.players[j]
      const rx = r.x - p.x,
        ry = r.y - p.y
      const along = (rx * dx + ry * dy) / d
      if (along > 0 && along < d && Math.abs(rx * dy - ry * dx) / d < 1.8)
        score -= pad && power >= 0.75 && d > 16 ? 4 : aim ? 9 : 16
    }
    if (!pad) score += random(g) * 8
    if (score > bestScore) {
      best = i
      bestScore = score
    }
  }
  return best
}

function launch(g: Arcade, p: Runner, x: number, y: number, speed: number, vz: number) {
  const b = g.ball
  const angle = Math.atan2(x - p.x, y - p.y)
  p.heading = angle
  p.kick = 1
  carry(g, p)
  b.vx = Math.sin(angle) * speed
  b.vy = Math.cos(angle) * speed
  b.vz = vz
  g.lastTouchId = p.id
  g.kicker = g.owner
  g.owner = -1
  g.flight = 0
}

function pass(g: Arcade, p: Runner, pad: Pad | null) {
  const i = passTarget(g, p, pad)
  const q = g.players[i]
  const d = distance(p, q)
  const power = clamp(pad?.power ?? 0.42)
  const speed = clamp(14 + power * 5 + d * 0.3, 17, 30)
  const lead = Math.min(d / speed, 0.65 + power * 0.42)
  const x = clamp(q.x + q.vx * lead, 1, 104)
  const y = clamp(q.y + q.vy * lead, 1, 67)
  if ((g.events.at(-1)?.minute ?? -10) + 4 <= minute(g)) record(g, g.owner, d > 24 ? 'through' : 'pass', i)
  g.receiver = g.selected[p.side] = i
  const loft = d > 25 || (power >= 0.75 && d > 16)
  launch(g, p, x, y, speed, loft ? (length2D(x - p.x, y - p.y) / speed) * 4.4 : 0)
}

function shoot(g: Arcade, p: Runner, pad: Pad | null) {
  const s = p.side,
    x = goal(s),
    keeper = g.players[other(s) * 11]
  const range = distance(p, { x, y: 34 })
  const power = clamp(pad?.power ?? (pad ? 0.65 : 0.48 + random(g) * 0.43))
  const side =
    pad && Math.abs(pad.y) > 0.23
      ? clamp(pad.y * 1.5, -1, 1)
      : Math.abs(keeper.y - 34) < 0.4
        ? random(g) < 0.5
          ? -1
          : 1
        : Math.sign(34 - keeper.y)
  const angleError = Math.abs(p.y - 34) / Math.max(5, Math.abs(p.x - x))
  const spread = (0.052 + (1 - p.skill) * 0.079 + Math.abs(power - 0.66) * 0.068) * range + angleError * 1.1
  // The CPU has a range of shot placement, rather than always painting a corner.
  const placement = pad ? 2.35 : 1.16 + random(g) * 1.12
  const y = 34 + side * (placement + power * 0.58) + (random(g) * 2 - 1) * spread
  const speed = 17 + 13 * power + 3 * p.skill
  const travel = Math.max(0.1, (length2D(x - p.x, y - p.y) - 0.58) / speed)
  const height = 0.12 + power * (random(g) * 1.9 + Math.max(0, range - 17) * 0.068)
  record(g, g.owner, range > 21 ? 'longshot' : 'shot')
  g.shooting = true
  g.anticipation =
    (random(g) * 2 - 1) * (0.68 + 1.19 * power - 0.44 * keeper.skill) * clamp((34 - range) / 10, 0.12, 1)
  launch(g, p, x, y, speed, Math.min(11, travel * 4.9 + height / travel))
}

function dribble(g: Arcade, p: Runner, pad: Pad | null) {
  if (pad?.action === 'pass') return pass(g, p, pad)
  if (pad?.action === 'shoot' && p.depth >= 0) return shoot(g, p, pad)
  if (p.depth < 0) {
    if (pad?.action === 'shoot') return pass(g, p, { ...pad, power: 1 })
    if (g.held > (pad ? 45 : 15)) return pass(g, p, null)
    return advance(p, 0, 0, 0)
  }
  if (pad) {
    // Ease a partial stick into a controlled run. A full stick keeps maximum precision.
    const length = Math.min(1, length2D(pad.x, pad.y))
    const gain = 1 + 0.46 * (1 - length)
    return advance(p, pad.x * gain, pad.y * gain, 5.95, pad.sprint)
  }
  const s = p.side,
    dir = sign(s)
  const marker = g.players[nearest(g, other(s), p)]
  const gap = distance(p, marker)
  const dx = Math.abs(goal(s) - p.x),
    dy = 34 - p.y
  const range = length2D(dx, dy)
  if (
    g.held > 6 &&
    range < 21 &&
    Math.abs(dy) < dx * 0.95 + 3 &&
    (range < 12 || gap < 3.9 || random(g) < 0.045)
  )
    return shoot(g, p, null)
  if (
    g.held > 9 &&
    (dx < 3 || (gap < 4.3 && random(g) < 0.28) || g.held > 68 || (g.held > 33 && random(g) < 0.05))
  )
    return pass(g, p, null)
  const evade = Math.sign(p.y - marker.y) * clamp((8 - gap) / 5)
  advance(p, dir, (dy / Math.max(10, dx)) * 1.55 + evade, 5.9, range < 34)
}

function goalKick(g: Arcade, side: Side) {
  const i = side * 11
  const p = g.players[i]
  p.x = side ? 100 : 5
  p.y = 34
  p.vx = p.vy = 0
  take(g, i)
}

function travel(g: Arcade) {
  const b = g.ball
  const s = g.possession,
    defender = other(s)
  g.flight++
  // Stop the trajectory at the first boundary crossed. Checking a whole frame
  // beyond the goal line otherwise turns angled shots into false goals/misses.
  const end = b.vx === 0 ? Infinity : ((b.vx > 0 ? 105 : 0) - b.x) / b.vx
  const touch = b.vy === 0 ? Infinity : ((b.vy > 0 ? 68 : 0) - b.y) / b.vy
  const t = Math.min(dt, end, touch)
  b.x += b.vx * t
  b.y += b.vy * t
  b.z = Math.max(0, b.z + b.vz * t - 4.9 * t * t)
  b.vz = b.z > 0 ? b.vz - 9.8 * t : 0
  if (!g.shooting && !b.z) {
    const speed = Math.max(0.1, length2D(b.vx, b.vy))
    const slow = Math.max(0, 1 - 0.34 / speed)
    b.vx *= slow
    b.vy *= slow
  }
  if (end <= dt && end <= touch) {
    const conceded: Side = b.x < 52.5 ? 0 : 1
    if (conceded !== s && Math.abs(b.y - 34) < 3.66 && b.z < 2.44) {
      g.score[s]++
      record(g, g.kicker, 'goal')
      g.restart = 34
      b.x = goal(s)
      b.vx = b.vy = b.vz = 0
      g.receiver = -1
    } else {
      if (g.shooting) record(g, g.kicker, 'miss')
      if (conceded !== s) goalKick(g, conceded)
      else restartWide(g, defender, b.x < 52.5 ? 1 : 104, b.y < 34 ? 1 : 67, true)
    }
    return
  }
  if (touch <= dt) {
    if (g.shooting) record(g, g.kicker, 'miss')
    restartWide(g, defender, b.x, b.y < 34 ? 1 : 67, false)
    return
  }
  const keeperIndex = defender * 11
  const k = g.players[keeperIndex]
  if (
    Math.abs(k.x - b.x) < 1.18 &&
    Math.abs(b.y - k.y) < 1.43 + 0.29 * k.skill &&
    b.z < 2.37 + 0.6 * k.skill
  ) {
    if (g.shooting) record(g, keeperIndex, 'save')
    take(g, keeperIndex)
    return
  }
  if (b.z > 1.1) return
  let closest = -1,
    best = Infinity
  for (let i = 0; i < 22; i++) {
    if ((i === g.kicker && g.flight < 8) || (g.shooting && g.players[i].side === s)) continue
    const p = g.players[i]
    const radius = g.shooting ? 0.74 : i === g.receiver ? 1.65 : 1.1
    const d = (p.x - b.x) ** 2 + (p.y - b.y) ** 2
    if (d < radius * radius && d < best) {
      closest = i
      best = d
    }
  }
  if (closest !== -1) {
    if (g.shooting) record(g, closest, closest % 11 === 0 ? 'save' : 'tackle')
    take(g, closest)
  }
}

function restartWide(g: Arcade, side: Side, x: number, y: number, corner: boolean) {
  const i = nearest(g, side, { x, y })
  const p = g.players[i]
  p.x = clamp(x, 1, 104)
  p.y = y
  p.vx = p.vy = 0
  if (corner) record(g, i, 'corner')
  take(g, i)
}

function chooseDefender(g: Arcade, s: Side, pad: Pad | null, close: number) {
  const current = g.selected[s]
  if (pad?.action === 'switch') {
    g.selected[s] = current === close ? nearest(g, s, g.ball, current) : close
    g.switchLock[s] = 30
  } else if (g.switchLock[s] > 0) g.switchLock[s]--
  else if (
    current % 11 === 0 ||
    distance(g.players[current], g.ball) > distance(g.players[close], g.ball) + 3
  )
    g.selected[s] = close
}

// A short lunge on button-down. A missed challenge costs time before the
// defender can try again. Automatic challenges need actual shoulder contact.
function challenge(g: Arcade, pad: Pad | null) {
  const s = other(g.possession)
  const i = g.selected[s],
    p = g.players[i]
  if (pad?.action === 'tackle' && p.recovery <= 0) {
    const d = distance(p, g.ball)
    p.recovery = 14
    p.kick = 0.73
    if (d < 2.75 && g.owner >= 0 && g.held >= 3 && g.players[g.owner].depth >= 0) {
      record(g, i, 'tackle')
      return take(g, i)
    }
    p.vx = (7 * (g.ball.x - p.x)) / Math.max(1, d)
    p.vy = (7 * (g.ball.y - p.y)) / Math.max(1, d)
  }
  if (g.owner < 0 || g.held < 9 || g.players[g.owner].depth < 0) return
  const owner = g.players[g.owner]
  for (let j = s * 11; j < s * 11 + 11; j++) {
    const q = g.players[j]
    if (q.recovery > 0) continue
    const radius = j % 11 === 0 ? 1.7 : 1.16 + 0.28 * q.skill + 0.65 * clamp((g.held - 40) / 10)
    if (Math.abs(q.x - g.ball.x) > radius || distance(q, g.ball) > radius) continue
    if (random(g) < 0.46 + 0.36 * (q.skill - owner.skill)) {
      if ((g.events.at(-1)?.minute ?? -10) + 3 <= minute(g)) record(g, j, 'tackle')
      take(g, j)
      return
    }
    q.recovery = 8
  }
}

function separate(players: Runner[]) {
  for (let i = 0; i < players.length; i++) {
    const p = players[i]
    for (let j = i + 1; j < players.length; j++) {
      const q = players[j]
      const dx = p.x - q.x,
        dy = p.y - q.y
      if (Math.abs(dx) > 0.98 || Math.abs(dy) > 0.98) continue
      const d = length2D(dx, dy)
      if (d >= 0.98) continue
      const adjustment = ((0.98 - d) * 0.5) / Math.max(0.001, d)
      const ax = d ? dx * adjustment : 0.49
      const ay = dy * adjustment
      p.x = clamp(p.x + ax, 0.5, 104.5)
      p.y = clamp(p.y + ay, 0.5, 67.5)
      q.x = clamp(q.x - ax, 0.5, 104.5)
      q.y = clamp(q.y - ay, 0.5, 67.5)
    }
  }
}

/** A null pad delegates the entire side to the CPU. Button actions last one step. */
export function stepArcade(g: Arcade, inputs: [Pad | null, Pad | null]): void {
  if (g.tick >= MATCH_TICKS) return
  g.tick++
  if (g.tick === HALF_TICKS) {
    for (const p of g.players) p.stamina = Math.min(1, p.stamina + 0.45)
    kickOff(g, 1)
    return
  }
  if (g.restart > 0) {
    g.ball.z = Math.max(0, g.ball.z - 0.16)
    g.restart--
    if (!g.restart) kickOff(g, other(g.possession))
    return
  }
  const s = g.possession,
    def = other(s)
  const b = g.ball
  const attack = inputs[s]
  if (g.firstTouch && (!attack || g.tick > g.firstTouch.until)) delete g.firstTouch
  if (g.receiver >= 0 && attack && (attack.action === 'pass' || attack.action === 'shoot'))
    g.firstTouch = { receiver: g.receiver, until: g.tick + 6, pad: { ...attack } }
  const close = nearest(g, def, b)
  chooseDefender(g, def, inputs[def], close)
  // Do not pull a second defender out of shape when the selected player is
  // already covering the ball. High pressing deliberately takes that risk.
  const press =
    inputs[def] && g.selected[def] === close
      ? g.styles[def] === 'press' || distance(g.players[close], b) > 4
        ? nearest(g, def, b, close)
        : -1
      : close
  const runner = g.flight > 31 && !g.shooting ? nearest(g, s, b) : g.receiver
  for (let i = 0; i < 22; i++) {
    const p = g.players[i]
    p.kick = Math.max(0, p.kick - 0.12)
    p.dive *= 0.83
    p.recovery = Math.max(0, p.recovery - 1)
    if (g.owner === i) continue
    const pad = inputs[p.side]
    if (p.depth < 0) keeper(g, p)
    else if (p.side === def && g.selected[def] === i && pad) {
      if (pad.x || pad.y || pad.action === 'switch' || g.switchLock[def] > 0)
        advance(p, pad.x, pad.y, 6.2, pad.sprint)
      else {
        const lead = Math.min(0.32, distance(p, b) / 22)
        advance(p, b.x + b.vx * lead - p.x - sign(p.side) * 0.65, b.y + b.vy * lead - p.y, 6.2)
      }
    } else if (i === runner || (i === press && (g.owner < 0 || g.players[g.owner].depth >= 0))) {
      const lead = Math.min(0.36, distance(p, b) / 22)
      const speed = i === runner ? 7.3 : g.styles[def] === 'press' ? 7.25 : 6.45
      advance(p, b.x + b.vx * lead - p.x, b.y + b.vy * lead - p.y, speed)
    } else support(g, p)
  }
  if (g.owner >= 0) {
    g.held++
    const pad = !attack?.action && g.firstTouch?.receiver === g.owner ? g.firstTouch.pad : attack
    delete g.firstTouch
    dribble(g, g.players[g.owner], pad)
  }
  separate(g.players)
  if (g.owner >= 0) carry(g, g.players[g.owner])
  else travel(g)
  if (!g.restart && g.possession === s) challenge(g, inputs[def])
}
