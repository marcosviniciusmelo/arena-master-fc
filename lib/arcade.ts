import { resolvePlayerContacts } from './player-contact'
import { bodyTime, bootTime, surfaceRadius, trapHeading } from './ball-contact'
import { planAttack, type AttackPlan } from './off-ball'
import type { Match, MatchEvent, MatchSide, Player, Style } from './types'
import { diveAt, intercept, tuckedBall, type KeeperAction } from './goalkeeping'
import { strideLength, touchDistance, cutTouch } from './locomotion'
import { effectiveRating, formations } from './tactics'

export type Side = 0 | 1
export type Pad = {
  x: number
  y: number
  sprint: boolean
  action?: 'pass' | 'shoot' | 'switch' | 'tackle' | 'lob' | 'header' | 'slide'
  power?: number
}

type Point = { x: number; y: number }
type Body = Point & { vx: number; vy: number }
type HeaderBid = Point & { index: number }
type Runner = Body & {
  heightCm?: number
  weightKg?: number
  save?: KeeperAction
  slideAt?: number
  jumpAt?: number
  jumpHeight?: number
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
  attackPlan?: AttackPlan
  giveGo?: { index: number; receiver: number; until: number }
  cut?: { at: number; side: number }
  // A one-touch request is valid for the intended receiver only.
  firstTouch?: { receiver: number; until: number; pad: Pad }
  lastTouchId?: string
  contact?: 'lob' | 'header' | 'slide' | 'parry' | 'block'
  trapAngle?: number
  blockedShot?: { index: number; player: string }
  // Shared, JSON-safe point of contact on the descending arc. One bid per team.
  aerial?: Point & { at: number; z: number; bids: [HeaderBid | null, HeaderBid | null] }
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

export function slotHeight(i: number) {
  const slot = i % 11
  return slot === 0 ? 189 + (i % 7) : 169 + ((i * 13) % 19) + (slot <= 4 ? 5 : 0)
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
  if (game.aerial?.bids[side]?.index === i) game.aerial.bids[side] = null
  resetMotion(p)
  p.id = incoming.id
  if (incoming.weightKg) p.weightKg = incoming.weightKg
  else delete p.weightKg
  p.heightCm = incoming.heightCm ?? slotHeight(i)
  p.skill = skillAt(incoming, formation, i % 11)
  p.stamina = 1
  p.vx = p.vy = p.kick = p.dive = p.recovery = 0
  if (game.owner === i) {
    delete game.trapAngle
    delete game.cut
    carry(game, p)
  }
  delete game.attackPlan
  delete game.giveGo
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
        ...(player?.weightKg ? { weightKg: player.weightKg } : {}),
        heightCm: player?.heightCm ?? slotHeight(side * 11 + slot),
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
  if (type === 'save' && (p.save?.kind === 'catch' || p.save?.kind === 'parry')) {
    e.save = { kind: p.save.kind, height: p.save.z, offset: p.save.y - p.y }
  }
  if (target !== undefined) e.target = g.players[target].id
  g.events.push(e)
}

function take(g: Arcade, i: number, receive = false) {
  if (g.receiver !== i || g.possession !== g.players[i].side) {
    delete g.attackPlan
    delete g.giveGo
  }
  const p = g.players[i]
  if (g.possession !== p.side) g.switchLock[g.possession] = 0
  delete g.trapAngle
  if (receive && p.depth >= 0) {
    const angle = Math.atan2(g.ball.x - p.x, g.ball.y - p.y)
    if (Math.cos(angle - p.heading) < 0.9) g.trapAngle = angle
  }
  g.possession = p.side
  g.owner = i
  delete g.cut
  g.selected[p.side] = i
  g.switchLock[p.side] = 0
  delete g.aerial
  delete g.contact
  delete g.lastTouchId
  delete g.blockedShot
  if (g.firstTouch && g.firstTouch.receiver !== i) delete g.firstTouch
  g.receiver = g.kicker = -1
  g.held = g.flight = 0
  g.shooting = false
  carry(g, p)
}

function carry(g: Arcade, p: Runner) {
  if (p.save?.kind === 'catch' && g.tick - p.save.at < 15) {
    const point = tuckedBall(p.save, (g.tick - p.save.at) * dt, p.x, p.y, sign(p.side))
    Object.assign(g.ball, point, { vx: 0, vy: 0, vz: 0 })
    return
  }
  // Faster dribbles expose the ball on the forward stride, close touches protect it.
  const cut = g.cut ? cutTouch((g.tick - g.cut.at) * dt, g.cut.side) : 0
  const d = touchDistance(length2D(p.vx, p.vy), Math.cos(p.stride + 0.75), cut)
  const b = g.ball
  if (g.trapAngle !== undefined && g.held >= 5) delete g.trapAngle
  const facing = trapHeading(p.heading, g.trapAngle, g.held)
  const fx = Math.sin(facing),
    fy = Math.cos(facing)
  b.x = clamp(p.x + d * fx + cut * 0.225 * fy, 0.08, 104.92)
  b.y = clamp(p.y + d * fy - cut * 0.225 * fx, 0.08, 67.92)
  b.z = b.vz = 0
  b.vx = p.vx
  b.vy = p.vy
}

function resetMotion(p: Runner) {
  delete p.save
  delete p.slideAt
  delete p.jumpAt
  delete p.jumpHeight
}

function kickOff(g: Arcade, side: Side) {
  delete g.attackPlan
  delete g.giveGo
  delete g.firstTouch
  g.restart = 0
  g.anticipation = 0
  for (const p of g.players) {
    resetMotion(p)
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

const shortestTurn = (angle: number) => angle - 2 * Math.PI * Math.round(angle / (2 * Math.PI))

function advance(
  p: Runner,
  dx: number,
  dy: number,
  speed: number,
  sprint = false,
  watch?: Point,
  onBall = false,
) {
  const strength = length2D(dx, dy)
  const input = Math.max(1, strength)
  const fast = sprint && strength > 0.35
  const pace = length2D(p.vx, p.vy)
  const agility = 0.85 + 0.1 * p.skill + 0.05 * p.stamina
  // A cut across the current run first sheds speed. Keep the stick responsive
  // at walking pace and give a full reversal a firm braking step.
  const alignment = (dx * p.vx + dy * p.vy) / Math.max(0.01, strength * pace)
  const cut = clamp((pace - 3) / 4) * clamp(1 - alignment)
  const v = speed * (0.93 + p.skill * 0.12) * (fast ? 1 + 0.44 * p.stamina : 1) * (1 - 0.32 * cut)
  const ax = (dx / input) * v - p.vx,
    ay = (dy / input) * v - p.vy
  const braking = p.vx * ax + p.vy * ay < 0
  const accel = braking ? 25 + 3 * cut : 18.2 - 6.3 * clamp((pace - 2) / 6)
  // More grip on the planted foot. A full reversal still has to decelerate
  // through zero and sprinting still needs room to build up speed.
  const grip = onBall ? 1 + 0.19 * clamp((5 - pace) / 4) + 0.17 * cut * clamp(1 + alignment) : 1
  const rate = Math.min(1, (dt * accel * agility * grip) / Math.max(0.01, length2D(ax, ay)))
  p.vx += ax * rate
  p.vy += ay * rate
  // Stop at the line without continuing to run in place.
  const oldX = p.x,
    oldY = p.y
  p.x = clamp(oldX + p.vx * dt, 0.55, 104.45)
  p.y = clamp(oldY + p.vy * dt, 0.55, 67.45)
  if (p.x <= 0.55 || p.x >= 104.45) p.vx = (p.x - oldX) / dt
  if (p.y <= 0.55 || p.y >= 67.45) p.vy = (p.y - oldY) / dt
  const speedNow = length2D(p.vx, p.vy)

  // Anticipate the next step with the shoulders. Markers can shuffle or
  // backpedal square to the carrier, then turn into a full chase at speed.
  let facing = p.heading
  if (speedNow > 0.14) facing = Math.atan2(p.vx, p.vy)
  if (strength > 0.12 && v > 0) {
    const steer = shortestTurn(Math.atan2(dx, dy) - facing)
    facing += steer * (0.35 + 0.65 * clamp((Math.abs(steer) - 0.45) / 1.9))
  }
  if (watch && speedNow < 5.9 && p.depth >= 0) {
    const rx = watch.x - p.x,
      ry = watch.y - p.y
    const gap = length2D(rx, ry)
    const square = clamp((5.9 - speedNow) / 2.6) * clamp((24 - gap) / 10)
    if (gap > 0.35 && square > 0.04) {
      const look = Math.atan2(rx, ry)
      // Do not flip shoulders when the ball is directly behind the run.
      const offset = shortestTurn(look - facing)
      if (square > 0.68 || Math.abs(offset) < 2.45) facing += offset * (square > 0.68 ? 1 : square)
    }
  }
  const turnRate = dt * (11.7 - Math.min(5, 0.6 * speedNow)) * agility
  const pivot = onBall ? Math.min(0.59, turnRate + 0.115 * cut) : turnRate
  p.heading += clamp(shortestTurn(facing - p.heading), -pivot, pivot)
  const forward = (p.vx * Math.sin(p.heading) + p.vy * Math.cos(p.heading)) / Math.max(0.01, speedNow)
  p.stride += (speedNow * dt) / strideLength(speedNow, p.heightCm ?? 180, forward)
  p.stamina = clamp(p.stamina + (fast && speedNow > 4 ? -0.004 : speedNow > 5.5 ? 0.0004 : 0.0026))
}

function approach(p: Runner, x: number, y: number, speed: number, watch: Point) {
  const dx = x - p.x,
    dy = y - p.y
  const gap = length2D(dx, dy)
  // Ease onto a mark instead of sprinting back and forth over it.
  const reach = clamp((gap - 0.12) / 2.3)
  advance(p, dx, dy, speed * reach, false, watch)
}

// Keep the base formation but open different options as possession develops.
// Coordinates are in the team's direction of play until the last step.
function support(g: Arcade, p: Runner, i: number) {
  const s = p.side,
    dir = sign(s),
    b = g.ball
  const own = g.possession === s,
    style = g.styles[s]
  const progress = (s ? 105 - b.x : b.x) / 105
  const push =
    style === 'attack'
      ? 5
      : style === 'defense'
        ? -5
        : style === 'counter' && own
          ? 5
          : style === 'press'
            ? 3
            : 0
  const drift = Math.sin(g.tick * 0.012 + p.lane * 0.4 + p.depth * 7) * 0.86
  const width = own
    ? 1 - 0.39 * p.depth * clamp((progress - 0.6) / 0.32)
    : 0.76 - 0.33 * (1 - p.depth) * clamp((0.5 - progress) / 0.38)
  let x = (own ? 11 + progress * 54 : 6 + progress * 50) + p.depth * 36 + push + drift
  let y = 34 + p.lane * width + (b.y - 34) * 0.24 + drift
  let speed = own && style === 'counter' ? 6.55 : 5.25
  const owner = g.players[g.owner]
  if (own && g.attackPlan) {
    const plan = g.attackPlan
    let assigned = false
    for (const run of plan.runs) {
      if (run.index !== i) continue
      assigned = true
      x = s ? 105 - run.x : run.x
      y = run.y
      const bursting =
        run.role === 'deep' || run.role === 'return' || run.role === 'near' || run.role === 'far'
      speed = (bursting ? 7.4 : run.role === 'short' ? 6.15 : 6.8) * (0.84 + 0.16 * p.stamina)
      break
    }
    const anchor = g.players[plan.anchor]
    if (!assigned) {
      // Keep width on the weak side. Leave the reserved receiving lanes
      // to the runners rather than crowding the same post or cutback.
      if (p.depth > 0 && Math.abs(p.lane) > 14 && p.lane * (anchor.y - 34) < 0) y = 34 + p.lane * 1.1
      for (const run of plan.runs) {
        const dx = x - (s ? 105 - run.x : run.x),
          dy = y - run.y
        if (Math.abs(dx) > 6 || Math.abs(dy) > 6) continue
        const side = Math.sign(dy) || Math.sign(p.lane) || dir
        y += side * (6 - Math.abs(dy)) * (1 - Math.abs(dx) / 6)
      }
    }
    const gap = distance(p, anchor)
    if (gap < 5 && !assigned) {
      const drift = clamp((5 - gap) / 3)
      x += dir * (p.x - anchor.x) * drift
      y += (p.y - anchor.y + Math.sign(p.lane || dir) * 2) * drift
    }
  } else if (!own && p.depth < 0.55) {
    // Cover goal-side of the most dangerous runner in this lane. Predict a
    // short stretch of the run, not the final location of a long ball.
    const danger = clamp((0.64 - progress) / 0.36)
    if (danger > 0) {
      let best = 121
      let mark: Runner | undefined
      for (let j = g.possession * 11 + 1; j < g.possession * 11 + 11; j++) {
        const q = g.players[j]
        if (q === owner) continue
        const dx = (s ? 105 - q.x : q.x) - x,
          dy = q.y - y
        const score = 0.62 * dx * dx + dy * dy
        if (score < best) {
          mark = q
          best = score
        }
      }
      if (mark) {
        const cover = danger * clamp(1 - best / 121)
        const tx = (s ? 105 - mark.x : mark.x) + dir * mark.vx * 0.3 - 1.65
        x += (tx - x) * cover
        y += (mark.y + mark.vy * 0.3 + (34 - mark.y) * 0.075 - y) * cover
        speed += cover * 1.4
      }
    }
  }
  // Give a teammate on a crossing run room before the two bodies touch.
  let tx = s ? 105 - clamp(x, 7, 97) : clamp(x, 7, 97)
  let ty = clamp(y, 3, 65)
  for (let i = s * 11 + 1; i < s * 11 + 11; i++) {
    const q = g.players[i]
    if (q === p || Math.abs(p.x - q.x) > 4 || Math.abs(p.y - q.y) > 4) continue
    const dx = p.x - q.x + (p.vx - q.vx) * 0.18,
      dy = p.y - q.y + (p.vy - q.vy) * 0.18
    const d2 = dx * dx + dy * dy
    if (d2 > 5.76) continue
    const avoid = 1 - d2 / 5.76
    tx += dx * avoid
    ty += (dy + (p.lane < q.lane ? -1 : 1)) * avoid
  }
  approach(p, tx, ty, speed, b)
}

function keeper(g: Arcade, p: Runner) {
  const b = g.ball
  const dir = sign(p.side)
  const line = goal(other(p.side))
  const depth = Math.abs(b.x - line)
  const coming = g.shooting && g.possession !== p.side && b.vx * dir < 0
  if (p.save && p.save.kind !== 'attempt' && p.recovery > 0) {
    // Land on the same side, slowing the slide before getting back up.
    p.vy *= 0.64
    p.y = clamp(p.y + p.vy * dt, 29.7, 38.3)
    p.vx = 0
    return
  }
  const closing = !coming && g.owner >= 0 && g.possession !== p.side && depth < 17 && Math.abs(b.y - 34) < 10
  // Close the angle on a breakaway. Once the shot is struck, plant rather
  // than retreating towards the goal line throughout the flight.
  const hold = clamp(depth * 0.135, 1.35, 5.4)
  const stand = closing ? Math.max(hold, Math.min(4.4, depth * 0.39)) : hold
  const x = coming ? p.x : line + dir * stand
  let y = clamp(34 + (b.y - 34) * (closing ? 0.37 : 0.26), 31.45, 36.55)
  if (coming) {
    const reaction = clamp((g.flight - (3.5 - 1.34 * p.skill)) * 0.75)
    const plane = (p.x + dir * 0.32 - b.x) / b.vx
    const predicted = b.y + Math.max(0, plane) * b.vy
    const target = clamp(predicted + g.anticipation * 0.76, 30.45, 37.55)
    y += (target - y) * reaction
  }
  advance(p, x - p.x, y - p.y, coming ? 4.65 + 0.78 * p.skill : closing ? 4.55 : 4)
  p.heading = (dir * Math.PI) / 2
  if (coming) {
    const shot = intercept(p, b, dir, g.flight * dt, g.anticipation)
    if (shot && g.flight >= 2) {
      const at = g.tick + Math.max(0, Math.ceil(shot.t / dt) - 1)
      p.save = { ...shot.target, at, kind: 'attempt' }
      p.dive = diveAt(p.save, (g.tick - at) * dt)
      return
    }
  }
  if (p.save?.kind === 'attempt') delete p.save
}

// Test the entire trajectory to the gloves BEFORE accepting a goal or an
// out-of-play event. This also covers headers from inside the six-yard box.
function stopShot(g: Arcade, limit: number) {
  const side = other(g.possession)
  const index = side * 11
  const p = g.players[index]
  if (p.recovery > 0) return false
  const b = g.ball
  const dir = sign(side)
  const impact = intercept(p, b, dir, (g.flight - 1) * dt, g.anticipation)
  if (!impact || impact.t > limit) return false
  const { target, secure, reachable, speed } = impact
  const kind = !reachable ? 'miss' : secure ? 'catch' : 'parry'
  p.save = { ...target, at: g.tick, kind }
  p.dive = diveAt(p.save, 0)
  p.recovery = kind === 'catch' ? 15 : Math.round(5 + 8 * Math.abs(p.dive))
  p.vx = 0
  p.vy *= 0.55
  if (!reachable) return false
  record(g, index, 'save')
  if (kind === 'catch') {
    take(g, index)
    return true
  }
  // Push difficult shots away from the middle. At full stretch a high
  // ball goes over the bar for a corner, otherwise both teams race for it.
  const lateral = target.side || Math.sign(b.vy) || (p.y < 34 ? -1 : 1)
  const high = target.z > 2.14 && target.reach > 0.5 && Math.abs(p.x - goal(other(side))) < 4.8
  const pace = clamp(0.37 * speed, 6.6, 14.2)
  b.x = target.x
  b.y = target.y
  b.z = Math.max(0, target.z - 0.14)
  b.vx = dir * pace * (high ? -0.84 : 0.63)
  b.vy = lateral * pace * (high ? 0.38 : 0.78)
  b.vz = high ? 5.6 : 1.38 + 0.68 * target.z
  g.owner = g.receiver = -1
  g.kicker = index
  g.contact = 'parry'
  g.shooting = false
  g.possession = side
  g.lastTouchId = p.id
  g.held = g.flight = 0
  g.switchLock = [0, 0]
  delete g.aerial
  delete g.firstTouch
  const chase = { x: b.x + b.vx * 0.45, y: b.y + b.vy * 0.45 }
  g.selected[0] = nearest(g, 0, chase)
  g.selected[1] = nearest(g, 1, chase)
  return true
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
  const lob = pad?.action === 'lob'
  const cross = lob && !aim && Math.abs(p.y - 34) > 10 && Math.abs(p.x - goal(side)) < 33
  const preferred = lob ? 15 + 29 * power * power : pad ? 6 + 36 * power * power : 14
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
    if (q.slideAt !== undefined || q.jumpAt !== undefined) score -= 80
    if (lob) {
      score -= Math.max(0, 13 - d) * 5 + Math.max(0, d - 52) * 4
      if (cross) score -= 2.2 * distance(q, { x: goal(side) - sign(side) * 9, y: 34 })
    }
    // A small change of thumb angle should not switch a short layoff to a
    // distant, unmarked runner on the other wing. Keep distance significant
    // for two teammates in the same lane, especially on a charged pass.
    if (pad && !lob) {
      if (aim) score -= 37 * Math.max(0, 0.985 - alignment)
      score -= 8 * Math.max(0, 2.6 - d)
    } else if (d < 5) score -= 16
    if (!aim) score -= Math.max(0, d - Math.max(29, preferred)) * 1.4 + Math.abs(q.y - 34) * 0.17
    score += Math.min(distance(q, g.players[nearest(g, other(side), q)]), 10)
    for (let j = other(side) * 11 + 1; j < other(side) * 11 + 11; j++) {
      const r = g.players[j]
      const rx = r.x - p.x,
        ry = r.y - p.y
      const along = (rx * dx + ry * dy) / d
      if (along > 0 && along < d && Math.abs(rx * dy - ry * dx) / d < 1.8)
        score -= lob ? 1 : pad && power >= 0.75 && d > 16 ? 4 : aim ? 9 : 16
    }
    if (!pad) score += random(g) * 8
    if (score > bestScore) {
      best = i
      bestScore = score
    }
  }
  return best
}

// Use the human branch only. A preview must never mutate the game RNG.
export function intendedReceiver(g: Arcade, side: Side, pad: Pad) {
  if (g.owner < 0 || g.possession !== side || g.restart || (pad.action !== 'pass' && pad.action !== 'lob'))
    return -1
  return passTarget(g, g.players[g.owner], pad)
}

function launch(g: Arcade, p: Runner, x: number, y: number, speed: number, vz: number) {
  delete g.giveGo
  delete g.attackPlan
  const b = g.ball
  const angle = Math.atan2(x - p.x, y - p.y)
  p.heading = angle
  delete g.trapAngle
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

// Ground drag is 0.34 m/s per 50 ms tick in travel(). Use the reduced
// closing speed to anticipate a run across the ball's path.
function groundTime(distance: number, speed: number) {
  return (2 * distance) / (speed + Math.sqrt(Math.max(0, speed * speed - 2 * (0.34 / dt) * distance)))
}

function meetGroundPass(p: Runner, b: Arcade['ball']) {
  if (b.z || b.vz || p.vx * p.vx + p.vy * p.vy < 2.25) return false
  const speed = length2D(b.vx, b.vy)
  if (speed < 6) return false
  const ux = b.vx / speed,
    uy = b.vy / speed
  const dx = p.x - b.x,
    dy = p.y - b.y
  const along = dx * ux + dy * uy
  const run = p.vx * ux + p.vy * uy
  // On a pass to feet from behind, keep running. On a diagonal ball,
  // adjust only the component across its path rather than turning back.
  if (along <= 0 || speed - run < 3) return false
  const time = groundTime(along, speed - run)
  const across = (dx * uy - dy * ux) / Math.max(0.14, time)
  const vx = run * ux - across * uy
  const vy = run * uy + across * ux
  if (p.vx * vx + p.vy * vy <= 0) return false
  const pace = Math.min(7.3, length2D(vx, vy) / (0.93 + p.skill * 0.12))
  advance(p, vx, vy, pace, false, b)
  return true
}

function pass(g: Arcade, p: Runner, pad: Pad | null) {
  const i = passTarget(g, p, pad)
  const q = g.players[i]
  const d = distance(p, q)
  const power = clamp(pad?.power ?? 0.42)
  const speed = clamp(14 + power * 5 + d * 0.3, 17, 30)
  g.receiver = g.selected[p.side] = i
  const lob = pad?.action === 'lob'
  if (lob || d > 25 || (power >= 0.75 && d > 16)) {
    // Lead the runner into space. Solve the vertical trajectory for a reachable
    // forehead height on descent, quantised to the server step (including this one).
    const lead = Math.min(d / speed, 0.85)
    const forward = lob ? Math.min(1.6 + 2.8 * power, Math.max(0, Math.abs(q.x - goal(p.side)) - 7)) : 0
    const x = clamp(q.x + q.vx * lead + sign(p.side) * forward, 2, 103)
    const y = clamp(q.y + q.vy * lead, 2, 66)
    const range = length2D(x - p.x, y - p.y)
    const ticks = Math.ceil(Math.max(range / 30, (lob ? 0.94 : 0.68) + range / 41) / dt)
    const t = ticks * dt
    const z = clamp(standingHead(q) + 0.34, 1.84, 2.06)
    if (lob || (g.events.at(-1)?.minute ?? -10) + 4 <= minute(g))
      record(g, g.owner, Math.abs(p.y - 34) > 10 && Math.abs(goal(p.side) - x) < 23 ? 'cross' : 'through', i)
    launch(g, p, x, y, 0, z / t + 4.9 * t)
    g.ball.vx = (x - g.ball.x) / t
    g.ball.vy = (y - g.ball.y) / t
    g.contact = 'lob'
    g.aerial = { x, y, z, at: g.tick + ticks - 1, bids: [null, null] }
    return
  }
  // Cushion a tap to a close teammate and drive longer ground passes.
  // Solve twice: a run away from the passer increases the time to contact.
  let lead = Math.min(d / speed, 0.65 + power * 0.42)
  let pace = speed
  if (pad) {
    const away = ((q.x - p.x) * q.vx + (q.y - p.y) * q.vy) / Math.max(0.1, d)
    pace = clamp(11.5 + power * 6.5 + d * 0.4 + clamp(0.7 * away, 0, 3.5), 13, 27)
    const t = Math.min(1.05, groundTime(d, pace))
    const range = length2D(q.x + q.vx * t - p.x, q.y + q.vy * t - p.y)
    lead = Math.min(1.05, groundTime(range, pace))
  }
  const x = clamp(q.x + q.vx * lead, 1, 104)
  const y = clamp(q.y + q.vy * lead, 1, 67)
  if ((g.events.at(-1)?.minute ?? -10) + 4 <= minute(g)) record(g, g.owner, d > 24 ? 'through' : 'pass', i)
  launch(g, p, x, y, pace, 0)
  // The passer keeps moving for a short one-two. Don't drag a central
  // defender out of shape or start a run on a long ball.
  if (p.depth > 0 && d <= 18 && (q.x - p.x) * sign(p.side) > -10 && Math.abs(goal(p.side) - p.x) > 10)
    g.giveGo = { index: g.kicker, receiver: i, until: g.tick + 43 }
}

function shoot(g: Arcade, p: Runner, pad: Pad | null) {
  const s = p.side,
    x = goal(s),
    keeper = g.players[other(s) * 11]
  const range = distance(p, { x, y: 34 })
  const power = clamp(pad?.power ?? (pad ? 0.65 : 0.48 + random(g) * 0.43))
  const angleError = Math.abs(p.y - 34) / Math.max(5, Math.abs(p.x - x))
  let y: number, speed: number, height: number
  if (pad) {
    // A released stick favours open space. A held stick maps continuously
    // across the goalmouth, with no sudden switch at a lateral threshold.
    const open =
      Math.abs(keeper.y - 34) < 0.4
        ? Math.sign(34 - p.y) || (random(g) < 0.5 ? -1 : 1)
        : Math.sign(34 - keeper.y)
    const assist = 1 - clamp(length2D(pad.x, pad.y) / 0.46)
    const aim = clamp(pad.y * 1.48, -1, 1)
    const target = aim + (open * 0.92 - aim) * assist
    const pace = length2D(p.vx, p.vy)
    const forward = ((x - p.x) * p.vx + (34 - p.y) * p.vy) / Math.max(1, range)
    const imbalance =
      clamp((pace - 3.5) / 5) * (1 - 0.75 * clamp(forward / Math.max(1, pace))) + 0.4 * (1 - p.stamina)
    const spread =
      (0.04 + (1 - p.skill) * 0.072 + Math.abs(power - 0.63) * 0.054 + 0.05 * imbalance) * range +
      angleError * 1.05
    y = 34 + target * (2.48 + power * 0.5) + (random(g) * 2 - 1) * spread
    speed = 16 + 14 * power + 3 * p.skill + forward * 0.15
    // A tap stays low. A fully loaded drive rises and can clear the bar.
    height = 0.1 + power * power * (1.04 + random(g) * 1.12 + Math.max(0, range - 17) * 0.09)
  } else {
    const side = Math.abs(keeper.y - 34) < 0.4 ? (random(g) < 0.5 ? -1 : 1) : Math.sign(34 - keeper.y)
    const spread = (0.052 + (1 - p.skill) * 0.079 + Math.abs(power - 0.66) * 0.068) * range + angleError * 1.1
    const placement = 1.16 + random(g) * 1.12
    y = 34 + side * (placement + power * 0.58) + (random(g) * 2 - 1) * spread
    speed = 17 + 13 * power + 3 * p.skill
    height = 0.12 + power * (random(g) * 1.9 + Math.max(0, range - 17) * 0.068)
  }
  const travel = Math.max(0.1, (length2D(x - p.x, y - p.y) - 0.58) / speed)
  record(g, g.owner, range > 21 ? 'longshot' : 'shot')
  g.shooting = true
  g.anticipation =
    (random(g) * 2 - 1) * (0.68 + 1.19 * power - 0.44 * keeper.skill) * clamp((34 - range) / 10, 0.12, 1)
  launch(g, p, x, y, speed, Math.min(11, travel * 4.9 + height / travel))
}

function dribble(g: Arcade, p: Runner, pad: Pad | null) {
  if (p.save?.kind === 'catch') {
    if (g.tick - p.save.at < 15) {
      // Queue the first outlet while the keeper gathers the ball. Do not
      // cancel a catch or force a second tap on mobile.
      if (pad && (pad.action === 'pass' || pad.action === 'lob' || pad.action === 'shoot'))
        g.firstTouch = { receiver: g.owner, until: p.save.at + 15, pad: { ...pad } }
      return advance(p, 0, 0, 0)
    }
    delete p.save
  }
  if (g.cut && (g.tick - g.cut.at >= 9 || pad?.action || !pad)) delete g.cut
  if (pad?.action === 'pass' || pad?.action === 'lob') return pass(g, p, pad)
  if (pad?.action === 'shoot' && p.depth >= 0) return shoot(g, p, pad)
  if (p.depth < 0) {
    if (pad?.action === 'shoot') return pass(g, p, { ...pad, power: 1 })
    if (g.held > (pad ? 45 : 15)) return pass(g, p, null)
    return advance(p, 0, 0, 0)
  }
  if (pad) {
    const length = Math.min(1, length2D(pad.x, pad.y))
    // A committed change of direction puts the outside boot on the ball.
    // Ignore jitter near neutral and straight reversals (a braking step).
    if (!g.cut && length > 0.54 && g.held >= 3) {
      const pace = length2D(p.vx, p.vy)
      if (pace > 2.25) {
        const across = (pad.x * p.vy - pad.y * p.vx) / (length * pace)
        const along = (pad.x * p.vx + pad.y * p.vy) / (length * pace)
        if (along < 0.57 && Math.abs(across) > 0.44) g.cut = { at: g.tick - 1, side: Math.sign(across) }
      }
    }
    // Keep a little more room for close control on the inner half of the stick.
    const gain = 1 + 0.22 * (1 - length)
    return advance(p, pad.x * gain, pad.y * gain, 5.95, pad.sprint, undefined, true)
  }
  const s = p.side,
    dir = sign(s)
  const marker = g.players[nearest(g, other(s), p)]
  const gap = distance(p, marker)
  const dx = Math.abs(goal(s) - p.x),
    dy = 34 - p.y
  const range = length2D(dx, dy)
  // From a wide position the CPU looks for a runner in the box.
  if (
    g.held > 8 &&
    dx < 23 &&
    Math.abs(dy) > 11 &&
    g.players.some((q) => q.side === s && Math.abs(goal(s) - q.x) < 20 && Math.abs(q.y - 34) < 9)
  )
    return pass(g, p, { x: 0, y: 0, sprint: false, action: 'lob', power: 0.68 })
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
  delete p.save
  p.recovery = p.dive = 0
  p.x = side ? 100 : 5
  p.y = 34
  p.vx = p.vy = 0
  resolvePlayerContacts(g)
  take(g, i)
}

const standingHead = (p: Runner) => clamp((p.heightCm ?? 180) / 100, 1.55, 2.1) - 0.23
const leap = (p: Runner) => 0.31 + 0.17 * p.skill + 0.1 * p.stamina

// A press anywhere during the arc commits one player. Jump timing is assisted;
// a defender too far from the ball still has to cover the ground to challenge.
function prepareHeader(g: Arcade, side: Side, pad: Pad | null) {
  const a = g.aerial
  if (!a) return
  const i = g.selected[side]
  const p = g.players[i]
  const remaining = a.at - g.tick
  if (!pad && !a.bids[side] && side === g.possession) {
    // With space in midfield, control the ball instead of giving it away.
    // Reassess on approach: a late-arriving marker can change the decision.
    const threat = g.players[nearest(g, other(side), a)]
    if (distance(a, { x: goal(side), y: 34 }) > 23 && distance(threat, a) > 3.4) return
  }
  if (
    !a.bids[side] &&
    p.depth >= 0 &&
    p.slideAt === undefined &&
    p.recovery === 0 &&
    (!pad || pad.action === 'header' || pad.action === 'shoot')
  ) {
    a.bids[side] = { index: i, x: pad?.x ?? 0, y: pad?.y ?? 0 }
  }
  const bid = a.bids[side]
  if (!bid || remaining > 6) return
  const jumper = g.players[bid.index]
  if (
    jumper.jumpAt !== undefined ||
    jumper.slideAt !== undefined ||
    distance(jumper, a) > 0.93 + remaining * dt * 7.6
  )
    return
  jumper.jumpAt = a.at
  jumper.jumpHeight = clamp(a.z - standingHead(jumper), 0.18, leap(jumper))
  jumper.recovery = remaining + 9
  jumper.stamina = clamp(jumper.stamina - 0.028)
}

function meetBall(g: Arcade, p: Runner) {
  const a = g.aerial!
  const left = a.at - g.tick
  const dx = a.x - p.x - 0.34 * sign(p.side)
  const dy = a.y - p.y
  // Brake into the leap instead of reversing towards the incoming ball.
  const distanceLeft = length2D(dx, dy)
  const pace = clamp((1.15 * distanceLeft) / Math.max(0.12, left * dt), 2.8, 7.35)
  advance(p, dx, dy, pace)
  if (left <= 7 && distanceLeft < 1.15) {
    const delta = (sign(p.side) * Math.PI) / 2 - p.heading
    p.heading += clamp(delta - 2 * Math.PI * Math.round(delta / (2 * Math.PI)), -0.45, 0.45)
  }
}

function redirect(
  g: Arcade,
  i: number,
  x: number,
  y: number,
  speed: number,
  vz: number,
  contact: 'slide' | 'header' | 'block',
) {
  const p = g.players[i]
  const b = g.ball
  const angle = Math.atan2(x - b.x, y - b.y)
  b.vx = speed * Math.sin(angle)
  b.vy = speed * Math.cos(angle)
  b.vz = vz
  delete g.giveGo
  delete g.attackPlan
  delete g.trapAngle
  delete g.blockedShot
  g.kicker = i
  g.lastTouchId = p.id
  g.possession = p.side
  g.shooting = false
  g.contact = contact
  g.held = g.flight = 0
  g.receiver = g.owner = -1
  g.switchLock = [0, 0]
  delete g.firstTouch
  delete g.aerial
}

function contestHeader(g: Arcade) {
  const a = g.aerial!
  const b = g.ball
  let winner: HeaderBid | null = null
  let best = -Infinity
  for (const bid of a.bids) {
    if (!bid) continue
    const p = g.players[bid.index]
    const d = distance(p, b)
    if (p.jumpAt !== g.tick || d > 0.95 || Math.abs(standingHead(p) + (p.jumpHeight ?? 0) - b.z) > 0.12)
      continue
    const quality = standingHead(p) + leap(p) + 0.26 * p.skill + 0.1 * p.stamina - 0.73 * d + 0.08 * random(g)
    if (quality > best) {
      best = quality
      winner = bid
    }
  }
  delete g.aerial
  if (!winner) return false
  const i = winner.index
  const p = g.players[i]
  const s = p.side
  const range = distance(b, { x: goal(s), y: 34 })
  if (range <= 23 && Math.abs(goal(s) - b.x) > Math.abs(b.y - 34) * 0.4) {
    const k = g.players[other(s) * 11]
    const aim =
      Math.abs(winner.y) > 0.18
        ? clamp(winner.y * 1.5, -1, 1)
        : k.y > 34
          ? -1
          : k.y < 34
            ? 1
            : random(g) < 0.5
              ? -1
              : 1
    const y = 34 + aim * 2.42 + (2 * random(g) - 1) * range * (0.052 + 0.099 * (1 - p.skill))
    const speed = 12.2 + 5.2 * p.skill + 1.7 * p.stamina
    const t = Math.max(0.12, length2D(goal(s) - b.x, y - b.y) / speed)
    const targetZ = 0.36 + 1.34 * random(g)
    redirect(g, i, goal(s), y, speed, clamp((targetZ - b.z) / t + 4.9 * t, -6, 7), 'header')
    g.shooting = true
    g.anticipation = (random(g) * 2 - 1) * (1.6 - 0.5 * k.skill)
    g.selected[s] = i
    record(g, i, 'shot')
  } else {
    // In midfield cushion towards a teammate. Under pressure in the defensive
    // third favour clearing forward over a risky backwards pass.
    let receiver = -1,
      bestScore = -Infinity
    const aimed = length2D(winner.x, winner.y) > 0.2
    const dx = aimed ? winner.x : sign(s),
      dy = aimed ? winner.y : 0
    for (let j = s * 11 + 1; j < s * 11 + 11; j++) {
      const q = g.players[j]
      const d = distance(q, b)
      if (j === i || d < 3 || d > 24 || (range > 72 && (q.x - b.x) * sign(s) < 1)) continue
      const score = ((q.x - b.x) * dx + (q.y - b.y) * dy) / d - Math.abs(d - 12) * 0.045
      if (score > bestScore) {
        bestScore = score
        receiver = j
      }
    }
    const target = g.players[receiver] ?? { x: b.x + sign(s) * 15, y: clamp(b.y + dy * 10, 3, 65) }
    const t = clamp(distance(target, b) / 14, 0.45, 1.4)
    redirect(g, i, target.x, target.y, distance(target, b) / t, 4.9 * t - b.z / t, 'header')
    g.receiver = receiver
    g.selected[s] = receiver >= 0 ? receiver : nearest(g, s, target, i)
    record(g, i, receiver >= 0 ? 'pass' : 'through', receiver >= 0 ? receiver : undefined)
  }
  p.heading = Math.atan2(b.vx, b.vy)
  return true
}

function beginSlide(g: Arcade, side: Side, pad: Pad | null) {
  const p = g.players[g.selected[side]]
  if (
    p.depth < 0 ||
    p.recovery > 0 ||
    p.slideAt !== undefined ||
    p.jumpAt !== undefined ||
    g.aerial?.bids[side]
  )
    return
  const b = g.ball
  const d = distance(p, b)
  if (pad) {
    if (pad.action !== 'slide') return
  } else {
    if (
      g.owner < 0 ||
      g.players[g.owner].depth < 0 ||
      g.held < 10 ||
      d < 2.7 ||
      d > 4.7 ||
      (p.x - b.x) * sign(side) > 0 ||
      Math.abs(p.y - b.y) > 1.6 ||
      random(g) > 0.1
    )
      return
  }
  const aim = pad && length2D(pad.x, pad.y) > 0.23
  const dx = aim ? pad.x : b.x + b.vx * 0.12 - p.x
  const dy = aim ? pad.y : b.y + b.vy * 0.12 - p.y
  const angle = length2D(dx, dy) > 0.01 ? Math.atan2(dx, dy) : p.heading
  const momentum = Math.max(0, p.vx * Math.sin(angle) + p.vy * Math.cos(angle))
  const pace = 8.1 + 0.84 * p.stamina + 0.19 * momentum
  p.slideAt = g.tick
  p.heading = angle
  p.vx = pace * Math.sin(angle)
  p.vy = pace * Math.cos(angle)
  p.kick = 0
  p.stamina = clamp(p.stamina - 0.086)
  p.recovery = 31
  g.switchLock[side] = 22
}

function slideStep(p: Runner, age: number) {
  const decay = age < 3 ? 0.97 : age <= 12 ? 0.884 : 0.52
  p.x = clamp(p.x + p.vx * dt, 0.55, 104.45)
  p.y = clamp(p.y + p.vy * dt, 0.55, 67.45)
  p.vx *= decay
  p.vy *= decay
}

// Synchronous per-step scratch. Refilled before any contact tests and never
// referenced by snapshots, prediction or the next match's state.
const origin = new Float64Array(22 * 2)

type Impact = { index: number; time: number; boot: boolean; vx: number; vy: number; radius: number }

function firstImpact(
  g: Arcade,
  x: number,
  y: number,
  z: number,
  vx: number,
  vy: number,
  vz: number,
  limit: number,
) {
  let hit: Impact | undefined
  for (let i = 0; i < 22; i++) {
    if (i === g.owner || (g.owner < 0 && i === g.kicker && g.flight < 8 && g.contact !== 'block')) continue
    const p = g.players[i]
    const rx = x - origin[2 * i],
      ry = y - origin[2 * i + 1]
    const runX = (p.x - origin[2 * i]) / dt,
      runY = (p.y - origin[2 * i + 1]) / dt
    const ux = vx - runX,
      uy = vy - runY
    const age = p.slideAt === undefined ? -1 : g.tick - p.slideAt
    const sliding = age >= 3 && age <= 12 && p.side !== g.possession
    const reach = sliding ? 1.65 : 0.43
    if (Math.abs(rx) > reach + Math.abs(ux) * limit || Math.abs(ry) > reach + Math.abs(uy) * limit) continue

    // Keep the agreed header contest at the apex. A third player in the
    // path earlier in the flight is still a real obstruction.
    if (
      g.aerial &&
      p.jumpAt === g.aerial.at &&
      g.aerial.at - g.tick <= 1 &&
      g.aerial.bids[p.side]?.index === i &&
      distance(p, g.aerial) <= 0.95 &&
      Math.abs(standingHead(p) + (p.jumpHeight ?? 0) - g.aerial.z) <= 0.12
    )
      continue
    const jump = p.jumpAt === undefined ? 1 : (g.tick - 0.5 - p.jumpAt) * dt
    const lift = (p.jumpHeight ?? 0) * Math.max(0, 1 - (jump / (jump < 0 ? 0.21 : 0.25)) ** 2)
    const low = (age >= 3 && age < 18) || (p.depth < 0 && p.recovery > 0 && Math.abs(p.dive) > 0.42)
    const height = low ? 0.5 : clamp((p.heightCm ?? 180) / 100, 1.55, 2.12)
    // Leave room for the keeper's own glove-plane calculation 32 cm in front.
    const radiusLimit = p.depth < 0 ? 0.3 : 0.43
    const body = bodyTime(rx, ry, z, ux, uy, vz, limit, height, lift, radiusLimit)
    let boot = Infinity
    if (sliding && (g.owner < 0 || g.held >= 3)) {
      boot = bootTime(rx, ry, z, ux, uy, vz, limit, p.heading, p.skill)
      if (boot <= limit && g.owner >= 0) {
        const carrier = g.players[g.owner]
        const dx = Math.sin(p.heading),
          dy = Math.cos(p.heading)
        const along = (carrier.x - p.x) * dx + (carrier.y - p.y) * dy
        const ahead = (rx + boot * ux) * dx + (ry + boot * uy) * dy
        if (
          along > 0 &&
          along < ahead - 0.18 &&
          Math.abs((carrier.x - p.x) * dy - (carrier.y - p.y) * dx) < 0.46
        )
          boot = Infinity
      }
    }
    const time = Math.min(body, boot)
    if (time <= limit && (!hit || time < hit.time)) {
      limit = time
      const radius = time === 0 ? surfaceRadius(z - lift, height, radiusLimit) : 0
      hit = { index: i, time, boot: boot <= body, vx: runX, vy: runY, radius }
    }
  }
  return hit
}

function resolveImpact(g: Arcade, hit: Impact) {
  const { index: i, time, boot } = hit
  const b = g.ball,
    p = g.players[i]
  if (boot) {
    const dx = Math.sin(p.heading),
      dy = Math.cos(p.heading)
    redirect(g, i, b.x + dx, b.y + dy, 7.2 + 1.6 * p.skill, 1.32, 'slide')
    g.selected[p.side] = nearest(g, p.side, { x: b.x + dx * 4, y: b.y + dy * 4 }, i)
    record(g, i, 'tackle')
    return
  }
  const ux = b.vx - hit.vx,
    uy = b.vy - hit.vy
  const speed = length2D(ux, uy)
  const opposing = g.possession !== p.side
  const ready = p.slideAt === undefined && p.jumpAt === undefined && p.recovery <= 0
  // A deliberately lofted pass can be cushioned just below head height
  // after the header window closes. Rising shots still bounce off the body.
  const cushion = i === g.receiver && g.contact === 'lob' && !g.aerial && b.vz < 0
  const control =
    ready &&
    !g.shooting &&
    (cushion ||
      p.depth < 0 ||
      g.owner >= 0 ||
      ((b.z <= 1.1 || (b.vz < 0 && b.z <= standingHead(p))) &&
        (i === g.receiver || speed < 13 + 4 * p.skill)))
  if (control) {
    if (opposing && g.owner >= 0) record(g, i, 'tackle')
    take(g, i, true)
    return
  }

  // Resolve the incoming velocity relative to the moving body. A square
  // strike loses more speed than a glancing deflection along the surface.
  const dx = b.x - origin[2 * i] - hit.vx * time,
    dy = b.y - origin[2 * i + 1] - hit.vy * time
  const dist = length2D(dx, dy)
  const nx = dist > 0.001 ? dx / dist : speed > 0.001 ? -ux / speed : sign(p.side)
  const ny = dist > 0.001 ? dy / dist : speed > 0.001 ? -uy / speed : 0
  const normal = Math.min(0, ux * nx + uy * ny)
  const restitution = b.z > 0.54 ? 0.32 : 0.43
  const tangent = 0.67
  const vx = hit.vx + tangent * ux - (tangent + restitution) * normal * nx
  const vy = hit.vy + tangent * uy - (tangent + restitution) * normal * ny
  const vz = clamp(0.35 * b.vz + 0.085 * -normal, -4.8, 5.6)
  // Don't leave the ball inside a moving blocker at the end of the step.
  const separation = 0.012 + Math.max(0, hit.radius - dist)
  b.x = clamp(b.x + hit.vx * (dt - time) + nx * separation, 0.01, 104.99)
  b.y = clamp(b.y + hit.vy * (dt - time) + ny * separation, 0.01, 67.99)
  const shot =
    g.shooting && g.kicker >= 0
      ? { index: g.kicker, player: g.lastTouchId ?? g.players[g.kicker].id }
      : g.blockedShot
  if (opposing && (g.shooting || g.owner >= 0)) record(g, i, 'tackle')
  redirect(g, i, b.x + vx, b.y + vy, length2D(vx, vy), vz, 'block')
  if (shot) g.blockedShot = shot
  const chase = { x: b.x + b.vx * 0.29, y: b.y + b.vy * 0.29 }
  g.selected[0] = nearest(g, 0, chase)
  g.selected[1] = nearest(g, 1, chase)
}

// A long touch or a cut can also hit a planted leg between two steps.
function carryContact(g: Arcade, oldX: number, oldY: number) {
  if (g.players[g.owner].depth < 0) return
  const b = g.ball
  const vx = (b.x - oldX) / dt,
    vy = (b.y - oldY) / dt
  const contact = firstImpact(g, oldX, oldY, 0, vx, vy, 0, dt)
  if (!contact) return
  b.x = oldX + vx * contact.time
  b.y = oldY + vy * contact.time
  b.vx = vx
  b.vy = vy
  resolveImpact(g, contact)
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
  const limit = Math.min(dt, end, touch)
  const hit = firstImpact(g, b.x, b.y, b.z, b.vx, b.vy, b.vz, limit)
  const t = hit?.time ?? limit
  if (g.shooting && stopShot(g, t)) return
  b.x += b.vx * t
  b.y += b.vy * t
  b.z = Math.max(0, b.z + b.vz * t - 4.9 * t * t)
  b.vz = b.z > 0 ? b.vz - 9.8 * t : 0
  if (hit) return resolveImpact(g, hit)
  if (!g.shooting && !b.z) {
    const speed = Math.max(0.1, length2D(b.vx, b.vy))
    const slow = Math.max(0, 1 - 0.34 / speed)
    b.vx *= slow
    b.vy *= slow
  }
  if (end <= dt && end <= touch) {
    const conceded: Side = b.x < 52.5 ? 0 : 1
    const deflected = g.blockedShot && g.players[g.blockedShot.index].side !== conceded
    if ((conceded !== s || deflected) && Math.abs(b.y - 34) < 3.66 && b.z < 2.44) {
      // A shot deflected into the net still belongs to the original shooter.
      if (deflected && g.blockedShot) {
        g.kicker = g.blockedShot.index
        g.lastTouchId = g.blockedShot.player
      }
      g.possession = other(conceded)
      g.score[g.possession]++
      record(g, g.kicker, 'goal')
      g.restart = 34
      b.x = goal(g.possession)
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
    !g.shooting &&
    k.recovery === 0 &&
    !(g.kicker === keeperIndex && g.flight < 8) &&
    Math.abs(k.x - b.x) < 1.18 &&
    Math.abs(b.y - k.y) < 1.43 + 0.29 * k.skill &&
    b.z < 2.37 + 0.6 * k.skill &&
    (b.z > 1.1 || clearReach(g, keeperIndex))
  ) {
    take(g, keeperIndex)
    return
  }
  if (g.aerial && g.tick >= g.aerial.at && contestHeader(g)) return
  // A shot needs physical contact. Only a playable pass or loose ball
  // can be brought under control with an outstretched foot.
  if (g.shooting) return
  // An unchallenged ball can be cushioned with the chest as it drops.
  const chest = g.contact === 'lob' && b.vz < 0 && !g.aerial
  if (b.z > (chest ? 1.72 : 1.1)) return
  let closest = -1,
    best = Infinity
  for (let i = 0; i < 22; i++) {
    if (i === g.kicker && g.flight < 8) continue
    const p = g.players[i]
    if (
      p.depth < 0 ||
      p.slideAt !== undefined ||
      p.jumpAt !== undefined ||
      (b.z > 1.1 && b.z > standingHead(p))
    )
      continue
    const radius = i === g.receiver ? (chest ? 1.86 : 1.65) : 1.1
    const d = (p.x - b.x) ** 2 + (p.y - b.y) ** 2
    if (d >= radius * radius || p.recovery > 0 || !clearReach(g, i)) continue
    // For near-simultaneous arrivals, anticipate the next half-step and
    // favour a balanced player facing the ball. Distance still dominates.
    const gap = Math.sqrt(d)
    const x = (b.x - p.x) / Math.max(0.01, gap),
      y = (b.y - p.y) / Math.max(0.01, gap)
    const closing = clamp((p.vx - b.vx) * x + (p.vy - b.vy) * y, -5, 5)
    const facing = x * Math.sin(p.heading) + y * Math.cos(p.heading)
    const reachCost = gap - 0.025 * closing - 0.054 * facing - 0.08 * p.skill - 0.055 * p.stamina
    if (reachCost < best) {
      closest = i
      best = reachCost
    }
  }
  if (closest !== -1) take(g, closest, true)
}

function restartWide(g: Arcade, side: Side, x: number, y: number, corner: boolean) {
  const i = nearest(g, side, { x, y })
  const p = g.players[i]
  resetMotion(p)
  p.x = clamp(x, 1, 104)
  p.y = y
  p.vx = p.vy = 0
  resolvePlayerContacts(g)
  if (corner) record(g, i, 'corner')
  take(g, i)
}

function chooseDefender(g: Arcade, s: Side, pad: Pad | null, close: number) {
  const current = g.selected[s]
  const target = g.aerial ?? g.ball
  if (g.aerial?.bids[s]) return
  if (pad?.action === 'switch') {
    g.selected[s] = current === close ? nearest(g, s, target, current) : close
    g.switchLock[s] = 30
  } else if (g.switchLock[s] > 0) g.switchLock[s]--
  else if (
    current % 11 === 0 ||
    distance(g.players[current], target) > distance(g.players[close], target) + (g.aerial ? 0.25 : 3)
  )
    g.selected[s] = close
}

// A standing tackle needs a clear path from the boot to the ball. The
// carrier can protect a touch by putting a planted leg between the two.
function clearReach(g: Arcade, i: number) {
  const p = g.players[i],
    dx = g.ball.x - p.x,
    dy = g.ball.y - p.y
  const d2 = dx * dx + dy * dy
  if (d2 < 0.66 * 0.66) return true
  for (let j = 0; j < 22; j++) {
    if (j === i) continue
    const q = g.players[j],
      x = q.x - p.x,
      y = q.y - p.y
    if (x * x + y * y > d2 + 0.22) continue
    const along = x * dx + y * dy
    if (along <= 0 || along >= d2) continue
    const across = x * dy - y * dx
    if (across * across < d2 * (j === g.owner ? 0.405 * 0.405 : 0.33 * 0.33)) return false
  }
  return true
}

function challenge(g: Arcade, pad: Pad | null) {
  const s = other(g.possession)
  const i = g.selected[s],
    p = g.players[i]
  if (
    pad?.action === 'tackle' &&
    p.recovery <= 0 &&
    !g.aerial?.bids[s] &&
    p.jumpAt === undefined &&
    p.slideAt === undefined
  ) {
    const d = distance(p, g.ball)
    p.recovery = 14
    p.kick = 0.73
    const reach = 1.61 + 0.13 * p.stamina + 0.12 * p.skill
    if (d <= reach && g.owner >= 0 && g.held >= 3 && g.players[g.owner].depth >= 0 && clearReach(g, i)) {
      record(g, i, 'tackle')
      return take(g, i, true)
    }
    // Commit to the lunge on a miss. Physical contact is handled on the
    // following step, including an intervening runner or a change of line.
    p.vx = (7 * (g.ball.x - p.x)) / Math.max(1, d)
    p.vy = (7 * (g.ball.y - p.y)) / Math.max(1, d)
  }
  if (g.owner < 0 || g.held < 9 || g.players[g.owner].depth < 0) return
  const owner = g.players[g.owner]
  let best = -1,
    pressure = -Infinity
  for (let j = s * 11; j < s * 11 + 11; j++) {
    const q = g.players[j]
    if (q.recovery > 0 || q.slideAt !== undefined || q.jumpAt !== undefined) continue
    const radius = q.depth < 0 ? 1.7 : 1.06 + 0.22 * q.skill + 0.08 * q.stamina
    const x = g.ball.x - q.x,
      y = g.ball.y - q.y
    if (x * x + y * y > radius * radius) continue
    const d = length2D(x, y)
    if (!clearReach(g, j)) continue
    // A forward touch at speed exposes the ball. Reward a marker who
    // anticipates it and gets goal-side instead of rolling dice per player.
    const bx = g.ball.x - owner.x,
      by = g.ball.y - owner.y
    const inFront = clamp(((q.x - owner.x) * bx + (q.y - owner.y) * by) / 0.8, -1, 1)
    const facing = (x * Math.sin(q.heading) + y * Math.cos(q.heading)) / Math.max(0.1, d)
    const score =
      0.34 +
      0.44 * (radius - d) +
      0.2 * inFront +
      0.11 * facing +
      0.3 * (q.skill - owner.skill) +
      0.17 * (q.stamina - owner.stamina)
    if (score > pressure) {
      best = j
      pressure = score
    }
  }
  if (best < 0) return
  if (random(g) < clamp(pressure, 0.08, 0.95)) {
    if ((g.events.at(-1)?.minute ?? -10) + 3 <= minute(g)) record(g, best, 'tackle')
    take(g, best, true)
  } else g.players[best].recovery = 8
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
  if (
    g.receiver >= 0 &&
    attack &&
    (attack.action === 'pass' || attack.action === 'lob' || (attack.action === 'shoot' && !g.aerial))
  )
    g.firstTouch = { receiver: g.receiver, until: g.tick + 6, pad: { ...attack } }
  const oldX = b.x,
    oldY = b.y
  const rebound =
    g.contact === 'parry' || g.contact === 'block'
      ? { x: b.x + b.vx * 0.32, y: b.y + b.vy * 0.32 }
      : undefined
  const close = nearest(g, def, g.aerial ?? rebound ?? b)
  if (inputs[def]?.action === 'slide') beginSlide(g, def, inputs[def])
  chooseDefender(g, def, inputs[def], close)
  if (!inputs[def]) beginSlide(g, def, null)
  if (g.aerial) {
    prepareHeader(g, s, attack)
    prepareHeader(g, def, inputs[def])
  }
  // Do not pull a second defender out of shape when the selected player is
  // already covering the ball. High pressing deliberately takes that risk.
  const press =
    inputs[def] && g.selected[def] === close
      ? g.styles[def] === 'press' || distance(g.players[close], b) > 4
        ? nearest(g, def, b, close)
        : -1
      : close
  const runner =
    !g.aerial && !g.shooting && (g.flight > 31 || (g.receiver < 0 && g.owner < 0))
      ? nearest(g, s, rebound ?? b)
      : g.receiver
  if (g.giveGo && g.tick > g.giveGo.until) delete g.giveGo
  const plan = planAttack(g)
  if (plan) g.attackPlan = plan
  else if (g.attackPlan) delete g.attackPlan
  for (let i = 0; i < 22; i++) {
    const p = g.players[i]
    origin[2 * i] = p.x
    origin[2 * i + 1] = p.y
    p.kick = Math.max(0, p.kick - 0.12)
    if (p.save && g.tick - p.save.at > 17) delete p.save
    p.dive = p.save ? diveAt(p.save, (g.tick - p.save.at) * dt) : p.dive * 0.83
    p.recovery = Math.max(0, p.recovery - 1)
    if (p.slideAt !== undefined) {
      const age = g.tick - p.slideAt
      if (age < 22) {
        slideStep(p, age)
        continue
      }
      delete p.slideAt
    }
    if (p.jumpAt !== undefined && g.tick >= p.jumpAt + 8) resetMotion(p)
    if (g.owner === i) continue
    if (p.jumpAt !== undefined && g.tick > p.jumpAt) {
      advance(p, 0, 0, 0)
      continue
    }
    const pad = inputs[p.side]
    if (p.depth < 0) keeper(g, p)
    else if (
      g.aerial &&
      (i === runner ||
        g.aerial.bids[p.side]?.index === i ||
        (i === g.selected[def] && p.side === def && !pad?.x && !pad?.y && !g.switchLock[def]))
    )
      meetBall(g, p)
    else if (p.side === def && g.selected[def] === i && pad) {
      if (pad.x || pad.y || pad.action === 'switch' || g.switchLock[def] > 0) {
        // Close to a dribbler, use compact lateral steps. Holding sprint
        // always releases the stance for an unrestricted recovery run.
        const gap = distance(p, b)
        const toward = ((b.x - p.x) * pad.x + (b.y - p.y) * pad.y) / Math.max(0.01, gap)
        const contain = pad.sprint || g.owner < 0 ? 0 : clamp((10 - gap) / 3) * clamp((0.67 - toward) * 2.7)
        advance(p, pad.x, pad.y, 6.2 - 2.58 * contain, pad.sprint, b)
      } else {
        const lead = Math.min(0.32, distance(p, b) / 22)
        advance(p, b.x + b.vx * lead - p.x - sign(p.side) * 0.65, b.y + b.vy * lead - p.y, 6.2, false, b)
      }
    } else if (
      i === runner &&
      g.receiver === i &&
      pad &&
      !g.contact &&
      !g.aerial &&
      !g.shooting &&
      meetGroundPass(p, b)
    ) {
      continue
    } else if (i === runner || (i === press && (g.owner < 0 || g.players[g.owner].depth >= 0))) {
      const gap = distance(p, b)
      const receiving = i === runner && g.receiver === i
      // Meet a ground pass in stride, shortening the final steps for control.
      const lead = Math.min(0.36, gap / 22)
      const speed = rebound
        ? 7.75
        : receiving
          ? 4.1 + 3.2 * clamp((gap - 1.3) / 4)
          : i === runner
            ? 7.3
            : g.styles[def] === 'press'
              ? 7.25
              : 6.45
      advance(p, b.x + b.vx * lead - p.x, b.y + b.vy * lead - p.y, speed, false, b)
    } else if (p.kick > 0.62) {
      // Follow the kick through before breaking into the next run.
      advance(p, 0, 0, 0)
    } else support(g, p, i)
  }
  if (g.owner >= 0) {
    g.held++
    const pad = !attack?.action && g.firstTouch?.receiver === g.owner ? g.firstTouch.pad : attack
    delete g.firstTouch
    dribble(g, g.players[g.owner], pad)
  }
  resolvePlayerContacts(g, origin)
  if (g.owner >= 0) {
    carry(g, g.players[g.owner])
    carryContact(g, oldX, oldY)
  } else travel(g)
  if (!g.restart && g.possession === s) challenge(g, inputs[def])
}
