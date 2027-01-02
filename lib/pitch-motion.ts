import { athleteProfile, type AthleteProfile } from './athlete-profile'
import { diveAt, tuckedBall, type KeeperPose, type GloveTarget } from './goalkeeping'
import { impactTime } from './playback'
import { arrange, formationOf, formations } from './tactics'
import type { Club, Match, MatchEvent, MatchSide, Player, Style, Team } from './types'

type Point = { x: number; y: number }
type Ball = Point & { z: number }
type Shirt = { id: string; team: string; dir: number; slot: number }
type Runner = Shirt & { physique: AthleteProfile; depth: number; lane: number; style: Style }
export type PitchActor = Shirt &
  Point & {
    physique?: AthleteProfile
    acceleration?: number
    cut?: number
    metresPerRadian?: number
    vx: number
    vy: number
    stride: number
    heading: number
    turn: number
    strike?: { time: number; yaw: number; foot: number; power: number; plant: Point; lofted?: boolean }
    // Seconds relative to the start of a slide or the apex of a header.
    save?: KeeperPose
    slideTime?: number
    jump?: { time: number; height: number }
    control: number
    kick: number
    dive: number
  }
export type PitchFrame = {
  actors: PitchActor[]
  ball: Ball
  event: MatchEvent
  source: number
  target: number
  active: number
  impact: number
  illustration: boolean
}
type Segment = (fraction: number) => PitchFrame
const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v))
const mix = (a: number, b: number, t: number) => a + (b - a) * t
const smooth = (t: number) => t * t * (3 - 2 * t)
const local = (x: number, y: number, dir: number) => ({ x: dir > 0 ? x : 105 - x, y })
const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y)
const grounded = ({ x, y }: Point, z = 0): Ball => ({ x, y, z })
const inside = ({ x, y }: Point) => ({ x: clamp(x, 0.35, 104.65), y: clamp(y, 0.35, 67.65) })
const centre = { x: 52.5, y: 34 }
const sides = (d: number) => (d > 0 ? 0 : 11)
function reach(a: Point, b: Point, radius: number) {
  const k = clamp(radius / Math.max(0.0001, dist(a, b)))
  return inside({ x: mix(a.x, b.x, k), y: mix(a.y, b.y, k) })
}

function runners(
  team: string,
  xi: MatchSide | undefined,
  t: Team | undefined,
  dir: number,
  catalogue: Map<string, Player>,
  clubs: Record<string, Club>,
): Runner[] {
  const shape =
    xi?.formation && Object.hasOwn(formations, xi.formation)
      ? xi.formation
      : t
        ? formationOf(t, catalogue)
        : '4-3-3'
  let lineup = xi?.lineup ?? t?.lineup
  if (!lineup || lineup.length !== 11 || lineup.some((id) => !catalogue.has(id)))
    lineup = arrange(clubs[team]?.players ?? [], shape)
  else if (!xi && !t?.formation)
    lineup = arrange(
      lineup.map((id) => catalogue.get(id)!),
      shape,
      lineup,
    )
  const rows = [1, ...shape.split('-').map(Number)]
  let slot = 0
  return rows.flatMap((size, row) =>
    Array.from({ length: size }, (_, i) => {
      const lane = (i - (size - 1) / 2) * dir * Math.min(16, 47 / Math.max(1, size - 1))
      const depth = row === 0 ? -1 : (row - 1) / (rows.length - 2)
      return {
        team,
        dir,
        slot,
        physique: athleteProfile(lineup[slot] ?? '', catalogue.get(lineup[slot]), slot === 0),
        id: lineup[slot++] ?? '',
        depth,
        lane,
        style: xi?.style ?? t?.style ?? 'balanced',
      }
    }),
  )
}

function closest(team: Runner[], positions: Point[], dir: number, p: Point, omit = -1) {
  let result = sides(dir) + 6,
    best = Infinity
  for (let i = sides(dir) + 1; i <= sides(dir) + 10; i++) {
    if (i === omit || team[i].dir !== dir) continue
    const d = dist(positions[i], p)
    if (d < best) {
      result = i
      best = d
    }
  }
  return result
}

// Forecast each line from the last possession and the current action. Width, the
// line of engagement and the fullbacks' support runs follow the manager's style.
function shapeAt(roster: Runner[], minute: number, attack: number, progress: number, wing: number) {
  return roster.map(({ dir, style, lane, depth, slot }, i) => {
    const own = dir === attack
    const step = Math.sin(minute * 0.69 + i * 2.29)
    if (!slot) return local(3 + 3 * (own ? progress : 1 - progress), 34 + wing * (own ? 1.4 : 2.2), dir)
    const wide = Math.abs(lane) > 14
    const push =
      style === 'attack'
        ? 4.5
        : style === 'defense'
          ? -5
          : style === 'press'
            ? 3.5
            : style === 'counter'
              ? own
                ? 5
                : -2.8
              : 0
    const overlap = own && wide ? (style === 'attack' ? 9 : 4) * progress : 0
    const x = own
      ? mix(18 + 33 * depth, 51 + 37 * depth, progress)
      : mix(31 + 33 * depth, 11 + 38 * depth, progress)
    const y = 34 + lane * (own ? 1.06 : 0.83) + wing * (own ? 3 : 5) + 2.4 * step
    return inside(local(x + push + overlap + 2.8 * Math.cos(minute * 0.73 + i * 1.87), y, dir))
  })
}

// Build one deterministic route per minute. The endpoints keep the incoming and
// outgoing tangents. Neighbours sidestep *before* two routes would intersect.
const steps = 20
function route(from: PitchActor, to: Point, i: number, m: number, beat?: number) {
  const dx = to.x - from.x,
    dy = to.y - from.y
  const length = Math.max(0.01, Math.hypot(dx, dy))
  const fade = (0.68 + 0.18 * Math.sin(i * 2.2 + m * 1.34)) * Math.min(1, 12 / length)
  const bow = Math.sin(i * 2.03 + m * 0.79) * Math.min(0.13, 1.36 / length)
  const sample = Array.from({ length: steps + 1 }, (_, n) => {
    // Brake around the plant so the support boot can stay locked as the
    // kicking foot sweeps past it. Entry and exit tangents remain unchanged.
    const clock = n / steps,
      offset = clock - (beat ?? 0)
    const span = Math.min(0.42, offset < 0 ? (beat ?? 0) : 1 - (beat ?? 0))
    const braking =
      beat === undefined ? 0 : smooth(clamp((span - Math.abs(offset)) / Math.max(0.01, span - 0.04)))
    const t = clock - offset * braking * clamp(1 - 3.1 / Math.max(1, length * 1.2), 0, 0.85),
      u = 1 - t,
      advance = smooth(t) - u * t * t * fade,
      carry = t * u * u,
      curve = bow * 16 * t * t * u * u
    return inside({
      x: from.x + advance * dx + carry * from.vx - dy * curve,
      y: from.y + advance * dy + carry * from.vy + dx * curve,
    })
  })
  return { sample, exitX: dx * fade, exitY: dy * fade }
}

function avoidTraffic(routes: ReturnType<typeof route>[], priority: Set<number>, diving = -1) {
  // One bit per athlete. A sidestep can create a new crossing, so revisit only
  // pairs involving a displaced runner and stop as soon as all routes are clear.
  let changed = -1
  for (let pass = 0; pass < 3 && changed; pass++) {
    const moved = changed
    changed = 0
    for (let i = 0; i < routes.length; i++)
      for (let j = 0; j < i; j++) {
        const pair = (1 << i) | (1 << j)
        if (!(pair & moved)) continue
        const a = routes[i].sample,
          b = routes[j].sample
        let at = 0,
          dx = 0,
          dy = 0,
          closest = 1.25 ** 2
        // Find the closest point *between* samples too, so a fast break cannot
        // pass straight through a defender during a compressed replay.
        let x = a[0].x - b[0].x,
          y = a[0].y - b[0].y
        for (let k = 1; k <= steps; k++) {
          const nx = a[k].x - b[k].x,
            ny = a[k].y - b[k].y
          const vx = nx - x,
            vy = ny - y
          if (Math.abs(x) < 5 && Math.abs(y) < 5) {
            const u = clamp(-(x * vx + y * vy) / (vx * vx + vy * vy || 1))
            const xx = x + u * vx,
              yy = y + u * vy,
              sq = xx * xx + yy * yy
            if (sq < closest) {
              at = k - 1 + u
              closest = sq
              // For head-on runs the offset vanishes. Step across the relative path.
              dx = sq < 1e-6 ? -vy : xx
              dy = sq < 1e-6 ? vx : yy
            }
          }
          x = nx
          y = ny
        }
        if (at <= 0 || at >= steps) continue
        changed |= pair
        const d = Math.sqrt(closest)
        const length = d < 0.001 ? Math.hypot(dx, dy) : d
        dx = length ? dx / length : 1
        dy = length ? dy / length : 0
        const bias = priority.has(i) === priority.has(j) ? 0.5 : priority.has(i) ? 0.08 : 0.92
        const share = i === diving ? 0 : j === diving ? 1 : bias
        for (let k = 1; k < steps; k++) {
          const width = Math.min(7, k < at ? at : steps - at)
          const amount = (1.26 - d) * smooth(clamp(1 - Math.abs(k - at) / width))
          if (!amount) continue
          if (share) a[k] = inside({ x: a[k].x + dx * amount * share, y: a[k].y + dy * amount * share })
          if (share < 1)
            b[k] = inside({ x: b[k].x - dx * amount * (1 - share), y: b[k].y - dy * amount * (1 - share) })
        }
      }
  }
}

// Keep defensive hips open to the play when jockeying. At full speed the
// direction of travel takes over so a covering run still looks like a sprint.
type Route = ReturnType<typeof route>
function path(from: PitchActor, run: Route, physique: AthleteProfile, mark?: Point[]) {
  const { sample, exitX, exitY } = run
  let heading = from.heading,
    stride = from.stride,
    turn = from.turn
  let acceleration = from.acceleration ?? 0
  let priorSpeed = Math.hypot(from.vx, from.vy)
  let metresPerRadian = from.metresPerRadian ?? 0.202 * physique.stride
  let rate = Math.min(20.5, priorSpeed / metresPerRadian)
  const track = sample.map((p, k) => {
    const a = sample[Math.max(0, k - 1)],
      b = sample[Math.min(steps, k + 1)]
    const vx = k === 0 ? from.vx : k === steps ? exitX : (b.x - a.x) * steps * 0.5
    const vy = k === 0 ? from.vy : k === steps ? exitY : (b.y - a.y) * steps * 0.5
    if (k > 0) {
      const speed = Math.hypot(vx, vy)
      acceleration = mix(acceleration, clamp(((speed - priorSpeed) * steps) / 38, -1, 1), 0.38)
      priorSpeed = speed
      const lead = sample[Math.min(steps, k + 2)]
      const angle =
        Math.atan2(vx * 0.42 + (lead.x - a.x) * steps * 0.19, vy * 0.42 + (lead.y - a.y) * steps * 0.19) -
        heading
      let delta = Math.atan2(Math.sin(angle), Math.cos(angle)) * smooth(clamp((speed - 0.08) / 1.4))
      if (mark) {
        const dx = mark[k].x - p.x,
          dy = mark[k].y - p.y
        const gap = Math.hypot(dx, dy)
        const pressure = from.slot === 0 ? 1 : smooth(clamp((15 - gap) / 8)) * smooth(clamp((10 - speed) / 6))
        if (pressure > 0) {
          const watch =
            from.slot === 0
              ? from.dir * (Math.PI / 2 - clamp(Math.atan2(dy, Math.max(5, dx * from.dir)), -0.95, 0.95))
              : Math.atan2(dx, dy)
          const facing = watch - heading
          delta = mix(
            delta,
            Math.atan2(Math.sin(facing), Math.cos(facing)),
            pressure * smooth(clamp(gap / 1.5)),
          )
        }
      }
      const bank = clamp(delta * 0.48, -0.48, 0.48)
      heading += bank
      turn = mix(turn, clamp(bank * 2, -1, 1) * clamp(speed / 4), 0.41)

      // Fast turns, backpedalling and lateral shuffles shorten the stride.
      // Integrate angular speed at both endpoints, bounding the cadence
      // even when a long run is compressed into a second of replay.
      const forward = (vx * Math.sin(heading) + vy * Math.cos(heading)) / Math.max(0.01, speed)
      const shorten = 1 - (1 - clamp(forward)) * 0.28 - Math.abs(turn) * 0.12
      const length = 1.27 + 2.68 * smooth(clamp((speed - 0.5) / 10))
      const stepSize = (length * physique.stride * shorten) / (Math.PI * 2)
      metresPerRadian = mix(metresPerRadian, clamp(stepSize, 0.125, 0.69), 0.45)
      const nextRate = Math.min(20.5, speed / metresPerRadian)
      stride += (rate + nextRate) / (2 * steps)
      rate = nextRate
    }
    return { ...p, vx, vy, stride, heading, turn, acceleration, metresPerRadian, rate }
  })
  return (t: number) => {
    const n = Math.min(steps - 1, Math.floor(t * steps))
    const a = track[n],
      b = track[n + 1],
      r = t * steps - n,
      u = 1 - r
    const w = smooth(r),
      s = (r * u * u) / steps,
      e = (-r * r * u) / steps
    const dw = 6 * r * u * steps,
      ds = u * (1 - 3 * r),
      de = r * (3 * r - 2)
    return {
      ...inside({ x: mix(a.x, b.x, w) + a.vx * s + b.vx * e, y: mix(a.y, b.y, w) + a.vy * s + b.vy * e }),
      vx: (b.x - a.x) * dw + a.vx * ds + b.vx * de,
      vy: (b.y - a.y) * dw + a.vy * ds + b.vy * de,
      stride: a.stride + (r * mix(a.rate, b.rate, 0.5 * r)) / steps,
      metresPerRadian: mix(a.metresPerRadian, b.metresPerRadian, r),
      heading: mix(a.heading, b.heading, r),
      turn: mix(a.turn, b.turn, r),
      acceleration: mix(a.acceleration, b.acceleration, r),
    }
  }
}

function separate(p: Point[], locked: Set<number>) {
  for (let pass = 0; pass < 2; pass++)
    for (let i = 0; i < p.length; i++)
      for (let j = i + 1; j < p.length; j++) {
        const dx = p[i].x - p[j].x,
          dy = p[i].y - p[j].y
        if (Math.abs(dx) >= 3 || Math.abs(dy) >= 3) continue
        const d = Math.hypot(dx, dy)
        if (d >= 3) continue
        const scale = (3 - d) * (locked.has(i) || locked.has(j) ? 1 : 0.5)
        const x = d ? (scale * dx) / d : scale,
          y = d ? (scale * dy) / d : 0
        if (!locked.has(i)) p[i] = inside({ x: p[i].x + x, y: p[i].y + y })
        if (!locked.has(j)) p[j] = inside({ x: p[j].x - x, y: p[j].y - y })
      }
}

type Touch = {
  departure?: Point & { rate: number }
  t: number
  p: Ball
  lift: number
  curve: number
  bounce: boolean
}
// Vertical flight follows a parabola, with a low bounce along the final stretch
// of a long ball. Ground speed drops more on grass than in the air.
function flight(keys: Touch[], t: number): Ball {
  let n = 1
  while (n < keys.length - 1 && t > keys[n].t) n++
  const a = keys[n - 1],
    b = keys[n]
  const u = clamp((t - a.t) / (b.t - a.t)),
    arc = 4 * u * (1 - u)
  const k = u + (b.lift > 0.7 ? 0.035 : 0.14) * u * (1 - u)
  let lift = b.lift * arc
  if (b.bounce) {
    const v = u < 0.8 ? u / 0.8 : (u - 0.8) / 0.2
    lift = b.lift * 4 * v * (1 - v) * (u < 0.8 ? 1 : 0.11)
  }
  const p = {
    x: mix(a.p.x, b.p.x, k),
    y: mix(a.p.y, b.p.y, k) + b.curve * arc,
    z: mix(a.p.z, b.p.z, u) + lift,
  }
  // A backwards release rolls around the previous carrier's standing leg.
  // Fade this short arc to zero, including its tangent, before reception.
  if (b.departure) {
    const r = clamp(u * b.departure.rate)
    const amount = 6.75 * r * (1 - r) ** 2
    p.x += b.departure.x * amount
    p.y += b.departure.y * amount
  }
  return p
}

// Plan a sidestep only for bystanders. Compare relative motion between the
// route samples, before the segment is cached, without changing a touch.
function clearLane(run: Route, track: Ball[], height: number) {
  const points = run.sample
  let at = 0,
    dx = 0,
    dy = 0,
    nearest = 0.49 ** 2
  for (let k = 1; k < track.length; k++) {
    const a = track[k - 1],
      b = track[k]
    if (Math.min(a.z, b.z) > height) continue
    // Probe the ball twice per route step to catch changes of direction at a reception.
    const segment = Math.floor((k - 1) / 2)
    const start = points[segment],
      end = points[segment + 1]
    const w = ((k - 1) % 2) * 0.5
    const x = mix(start.x, end.x, w) - a.x,
      y = mix(start.y, end.y, w) - a.y
    const endX = mix(start.x, end.x, w + 0.5) - b.x,
      endY = mix(start.y, end.y, w + 0.5) - b.y
    if (
      (x > 0.5 && endX > 0.5) ||
      (x < -0.5 && endX < -0.5) ||
      (y > 0.5 && endY > 0.5) ||
      (y < -0.5 && endY < -0.5)
    )
      continue
    const vx = endX - x,
      vy = endY - y
    const u = clamp(-(x * vx + y * vy) / (vx * vx + vy * vy || 1))
    const xx = x + vx * u,
      yy = y + vy * u
    const sq = xx * xx + yy * yy
    if (sq >= nearest || mix(a.z, b.z, u) > height) continue
    nearest = sq
    at = (k - 1 + u) / 2
    const d = Math.hypot(vx, vy)
    dx = sq < 0.0001 && d > 0 ? vy / d : xx
    dy = sq < 0.0001 && d > 0 ? -vx / d : yy
  }
  if (at < 1 || at > steps - 1) return false
  const amount = (0.57 - Math.sqrt(nearest)) / Math.max(0.001, Math.hypot(dx, dy))
  for (let k = 1; k < steps; k++) {
    const offset = amount * smooth(clamp(1 - Math.abs(k - at) / Math.min(6, k < at ? at : steps - at)))
    if (offset) points[k] = inside({ x: points[k].x + dx * offset, y: points[k].y + dy * offset })
  }
  return true
}

function initial(roster: Runner[]) {
  return roster.map(({ dir, slot, team, id, lane, depth }, i): PitchActor => {
    const p = local(slot ? 17 + 30 * depth : 4, 34 + lane, dir)
    if (i === 9) Object.assign(p, { x: 51.85, y: 34 })
    else if (dist(p, centre) < 9.2) p.x = 52.5 - dir * 10
    return {
      ...p,
      id,
      team,
      slot,
      dir,
      vx: 0,
      vy: 0,
      stride: i * 1.372,
      heading: dir * Math.PI * 0.5,
      turn: 0,
      control: 0,
      kick: 0,
      dive: 0,
    }
  })
}

// A segment has no access to a later minute, including the eventual outcome
// of a shot already in flight. This makes a live prefix identical to a replay.
function segment(
  roster: Runner[],
  home: string,
  m: number,
  record: MatchEvent | undefined,
  catalogue: Map<string, Player>,
  last?: PitchFrame,
): Segment {
  const from = last?.actors ?? initial(roster)
  const initialBall = last?.ball ?? grounded(centre)
  const old = last?.active ?? 9,
    previous = last?.event.type,
    oldDir = roster[old].dir
  const kick = m === 0 || m === 45 || previous === 'goal'
  const goalKick = previous === 'miss'
  const turn = kick || goalKick || ((m + 3) % 7 === 0 && previous !== 'save')
  const dir = record ? (record.team === home ? 1 : -1) : m === 0 ? 1 : m === 45 ? -1 : turn ? -oldDir : oldDir
  const base = sides(dir)
  const type = record?.type ?? 'pass'
  const attack = type === 'save' || type === 'tackle' ? -dir : dir
  const keeper = sides(-attack)
  const pass = type === 'pass' || type === 'through' || type === 'cross'
  const shot = type === 'shot' || type === 'longshot'
  const priorShot = previous === 'shot' || previous === 'longshot'
  const finish = type === 'goal' || type === 'miss' || type === 'save'
  const impact = finish ? impactTime(priorShot) : type === 'tackle' ? 0.55 : 0.86
  const shirts = roster.slice()
  const find = (id: string | undefined, defaultIndex: number, exclude = -1) => {
    if (!id) return defaultIndex
    const index = roster.findIndex((r) => r.id === id && r.dir === dir)
    if (index >= 0 && index !== exclude) return index
    // Old match reports can name scorers sold before the first lineup snapshot.
    const standIn = defaultIndex === exclude ? base + 7 : defaultIndex
    shirts[standIn] = {
      ...shirts[standIn],
      id,
      physique: athleteProfile(id, catalogue.get(id), shirts[standIn].slot === 0),
    }
    return standIn
  }
  const receive = kick
    ? closest(roster, from, dir, centre)
    : goalKick
      ? base
      : oldDir === dir
        ? old
        : closest(roster, from, dir, initialBall)
  const source = record ? find(record.player, type === 'save' ? base : base + 9) : m === 0 ? 9 : receive
  const corner = previous === 'corner' && old === source
  const side = corner
    ? Math.sign(from[source].y - 34) || 1
    : Math.abs(from[source].y - 34) > 6
      ? Math.sign(from[source].y - 34)
      : Math.sin(m * 4.5 + source) < 0
        ? -1
        : 1
  const progress =
    finish || shot
      ? 0.98
      : type === 'corner' || type === 'cross'
        ? 0.94
        : type === 'chance' || type === 'through'
          ? 0.84
          : kick
            ? 0.12
            : goalKick
              ? 0.08
              : record
                ? 0.61
                : clamp((local(initialBall.x, 0, dir).x - 22) / 85 + 0.11, 0.15, 0.74)
  const end = shapeAt(roster, m, attack, progress, side)
  const spot = local(44 + progress * 30, 34 + 16 * Math.sin(m * 1.8), dir)
  const receiving = closest(roster, end, dir, spot, source)
  const victim = type === 'tackle' ? (oldDir !== dir ? old : closest(roster, from, -dir, from[source])) : -1
  const target = pass
    ? find(record?.target, receiving, source)
    : type === 'goal' && record?.assist
      ? find(record.assist, receiving, source)
      : type === 'save' && priorShot
        ? old
        : victim
  const event: MatchEvent = record ?? {
    type: 'pass',
    minute: m,
    team: roster[source].team,
    player: roster[source].id,
    target: roster[target].id,
  }
  const fixed = new Set<number>([source, target, keeper])
  const channel = (x: number, y: number) => local(x, 34 + y, attack)
  const rush = (i: number, p: Point, limit = 24) => {
    end[i] = reach(from[i], p, limit)
  }
  const shooter = type === 'save' ? (priorShot ? old : sides(attack) + 9) : source
  let post = side
  if (finish && priorShot) post = initialBall.y > 34 ? 1 : -1
  const detail = type === 'save' ? record?.save : undefined
  const diveSign = detail ? Math.sign(detail.offset) : type === 'goal' && m % 3 === 1 ? -post : post
  const tip = detail?.kind === 'parry'
  const lateral = detail ? clamp(Math.abs(detail.offset), 0, 1.62) : 0.79
  const pushOff = detail ? clamp(lateral * 1.28, 0.12, 1.69) : 1.69

  if (pass) {
    if (kick && !record) rush(source, local(53.6, 34, dir), 36)
    else if (type === 'cross')
      rush(source, channel(corner ? 104 : 87, side * (corner ? 32.8 : 25.5)), corner ? 4 : 34)
    else if (type === 'through') rush(source, channel(62, side * 13))
    else if (record) rush(source, channel(57, side * 8))
    else rush(source, { x: from[source].x + dir * 5, y: from[source].y - side * 2 }, 8)
    if (record)
      rush(
        target,
        channel(
          type === 'pass' ? 79 : type === 'cross' ? 93 : 86,
          type === 'pass' ? -side * 8 : type === 'through' ? -side * 6 : side * 2,
        ),
        32,
      )
    else rush(target, end[target], 16)
  } else if (type === 'chance') {
    rush(source, channel(78, side * 8), 21)
  } else if (type === 'corner') {
    end[source] = channel(104.1, side * 33.35)
  } else if (type === 'tackle') {
    const mark = reach(from[victim], from[source], 8)
    rush(source, { x: mark.x + dir * 1.7, y: mark.y + 0.7 }, 32)
    rush(victim, { x: mark.x - dir * 1.5, y: mark.y - 0.8 }, 9)
  } else if (shot) {
    // Carry momentum after receiving. A forward at the edge of the box
    // should not sprint backwards simply to hit a nominal shooting marker.
    const headingToGoal = local(from[source].x, 0, dir).x
    const long = type === 'longshot'
    const finishRun = clamp(headingToGoal + 3, long ? 77 : 87.7, 98)
    rush(source, channel(finishRun, side * (long ? 7 : 4)), 9.5)
    end[keeper] = channel(102.3, side * 0.65)
  } else if (finish) {
    if (priorShot)
      rush(shooter, channel(local(from[shooter].x, 0, attack).x + 4, from[shooter].y - 34 + side * 1.8), 5)
    else rush(shooter, channel(86, -side * 4), 31)
    end[keeper] = channel(103, diveSign * 0.6)
  }
  // Pressure on the receiver or runner, plus a covering defender behind the play.
  if (pass || type === 'chance' || shot) {
    const near = end[pass ? target : source]
    const index = closest(roster, from, -dir, near)
    const close = roster[index].style === 'press'
    rush(index, { x: near.x + dir * (close ? 1.55 : 3.6), y: near.y - side * 1.3 }, close ? 24 : 18)
    const cover = closest(roster, from, -dir, { x: near.x + dir * 7, y: 34 }, index)
    rush(cover, { x: near.x + dir * 8, y: mix(near.y, 34, 0.6) }, 16)
  }
  for (let i = 0; i < 22; i++) {
    if (fixed.has(i)) continue
    const actor = roster[i]
    const drive =
      (actor.style === 'counter' && actor.dir === attack) || (actor.style === 'press' && actor.dir !== attack)
    rush(i, end[i], actor.slot === 0 ? 4 : (drive ? 15 : 10.8) + Math.sin(i * 1.9 + m) * 2)
  }
  // The passer can finish the run short of the receiver instead of sharing the same spot.
  separate(end, pass && dist(end[source], end[target]) < 1.5 ? new Set([target, keeper]) : fixed)
  const moving = type === 'cross' || type === 'through'
  const first =
    kick && m > 0 && !record
      ? 0.51
      : corner
        ? 0.1
        : source === old && !kick
          ? 0.045
          : clamp(dist(initialBall, from[source]) / 95, 0.14, 0.42)
  const release = shot
    ? type === 'longshot'
      ? 0.54
      : 0.66
    : kick && m > 0 && !record
      ? 0.68
      : clamp(first + 0.14, moving ? 0.36 : 0.37, 0.59)
  const beat = shot || pass ? release : finish && !priorShot ? 0.43 : undefined
  const routes = from.map((actor, i) =>
    route(actor, end[i], i, m, i === (pass ? source : shooter) ? beat : undefined),
  )
  // Reserve the entire dive for the keeper. Only the runners yield, leaving the
  // precise, continuous glove trajectory and the recorded save untouched.
  const diveSpan = Math.min(0.22, impact)
  const divePhase = (t: number) => clamp((t - impact) / diveSpan + 1)
  const run = routes[keeper]
  if (finish)
    routes[keeper] = {
      ...run,
      sample: run.sample.map(({ x, y }, k) => ({
        x,
        y: y + diveSign * pushOff * smooth(divePhase(k / steps)),
      })),
    }
  avoidTraffic(routes, fixed, finish ? keeper : -1)
  routes[keeper] = run
  // Anticipate the new receiver without reading the next minute or sampling
  // the ball from an earlier render. The same path is valid after seeking.
  const carrier = type === 'tackle' ? victim : shooter
  const mark = routes[carrier].sample.map((p, k) => {
    if (!pass) return p
    const q = routes[target].sample[k]
    const blend = smooth(clamp((k / steps - release + 0.1) / 0.42))
    return { x: mix(p.x, q.x, blend), y: mix(p.y, q.y, blend) }
  })
  const paths = from.map((actor, i) =>
    path(
      actor,
      routes[i],
      shirts[i].physique,
      actor.dir !== attack && (i !== source || !actor.slot) ? mark : undefined,
    ),
  )
  const dive = (t: number) => {
    if (!finish) return 0
    const span = t < impact ? Math.min(0.22, impact) : Math.min(0.55, 1 - impact)
    return smooth(clamp(1 - Math.abs(t - impact) / span)) * diveSign
  }
  // The keeper lands to the side of the goal and gets up there. Returning the
  // pelvis to its old position during recovery would pull the body over the turf.
  function motion(i: number, t: number) {
    const p = paths[i](t)
    if (i === keeper && finish) {
      const f = divePhase(t)
      p.y += diveSign * pushOff * smooth(f)
      p.vy += (diveSign * pushOff * 6 * f * (1 - f)) / diveSpan
    }
    return p
  }
  // The simulation stores event time rather than the full trajectory. Rebuild
  // glove contact in the keeper's local space so seeking stays deterministic.
  const glove = finish ? motion(keeper, impact) : undefined
  const save: GloveTarget | undefined = glove
    ? {
        kind: type === 'save' ? (tip ? 'parry' : 'catch') : 'miss',
        x: glove.x - attack * 0.32,
        y: glove.y + diveSign * (type === 'save' ? lateral : 1.29),
        z: detail?.height ?? (type === 'save' ? [1.07, 0.37, 1.83, 0.68][m % 4] : 1.34),
        side: diveSign,
        reach: type === 'save' ? lateral : 1.29,
      }
    : undefined
  const saveTime = (u: number) =>
    u < impact
      ? ((u - impact) * 0.3) / Math.min(0.22, impact)
      : ((u - impact) * 0.85) / Math.min(0.63, 1 - impact)
  function atFoot(p: Point, yaw: number, lateral: number, forward: number, z = 0) {
    const sin = Math.sin(yaw),
      cos = Math.cos(yaw)
    return grounded(
      inside({ x: p.x + sin * forward + cos * lateral, y: p.y + cos * forward - sin * lateral }),
      z,
    )
  }
  // A touch happens .75 rad before each foot crosses beneath the hip. In
  // between touches the ball rolls a little ahead then the player catches it.
  function foot(i: number, t: number) {
    const p = motion(i, t),
      speed = clamp(Math.hypot(p.vx, p.vy) / 7)
    const phase = p.stride + 0.75,
      roll = Math.sin(phase) ** 2
    return atFoot(p, p.heading, 0.15 * Math.cos(phase), 0.56 + 0.235 * roll * speed, 0.038 * roll * speed)
  }
  const keys: Touch[] = []
  const key = (t: number, p: Ball, lift = 0, curve = 0, bounce = false) =>
    keys.push({ t, p, lift, curve, bounce })
  const kicks: { i: number; t: number }[] = []
  const strike = (i: number, t: number) => kicks.push({ i, t })
  const dribbles: { i: number; start: number; end: number }[] = []
  function dribble(i: number, a: number, b: number) {
    dribbles.push({ i, start: a, end: b })
    const n = Math.max(1, Math.ceil((b - a) * 44))
    for (let j = 1; j <= n; j++) {
      const t = j === n ? b : mix(a, b, j / n)
      key(t, foot(i, t))
    }
  }
  key(0, initialBall)
  let arrival = 0.86
  if (pass) {
    arrival = clamp(release + dist(end[target], end[source]) / 78, release + 0.23, 0.91)
    if (m === 0) key(first, initialBall)
    else
      key(
        first,
        foot(source, first),
        kick ? 3.4 : old !== source ? 0.62 : 0.03,
        old !== source ? side * 0.7 : 0,
      )
    dribble(source, first, release)
    strike(source, release)
    const loft =
      type === 'through'
        ? 4.1
        : type === 'cross'
          ? 5.6
          : goalKick
            ? 4.5
            : dist(end[source], end[target]) > 27
              ? 0.7
              : 0.17
    key(arrival, foot(target, arrival), loft, side * (moving ? 2.1 : 0.57), type === 'through' || goalKick)
    dribble(target, arrival, 1)
  } else if (shot) {
    key(0.09, foot(source, 0.09), 0.03)
    dribble(source, 0.09, release)
    strike(source, release)
    const at = foot(source, release)
    const travel = (1 - release) / (1 - release + impactTime(true))
    const goal = channel(105, side * 2.5)
    const p = { x: mix(at.x, goal.x, travel), y: mix(at.y, goal.y, travel) }
    key(1, grounded(p, type === 'longshot' ? 2.1 : 0.78), type === 'longshot' ? 0.55 : 0.18, side * 0.38)
  } else if (finish) {
    if (!priorShot) {
      if (type === 'goal' && target >= 0) {
        key(0.18, foot(target, 0.18), 0.7)
        strike(target, 0.18)
      }
      key(0.43, foot(shooter, 0.43), target >= 0 ? 1.35 : 0.3)
      strike(shooter, 0.43)
    }
    if (type === 'save' && save) {
      key(impact, { x: save.x, y: save.y, z: Math.max(0, save.z - 0.14) }, 0.12)
      if (tip) {
        const sideStep = save.side || post
        const rebound = inside({ x: save.x - attack * 6, y: save.y + sideStep * 7.5 })
        key(impact + (1 - impact) * 0.72, grounded(rebound), 0.46)
        key(1, grounded(inside({ x: rebound.x - attack * 1.62, y: rebound.y + sideStep * 1.82 })), 0.15)
      } else {
        const span = Math.min(0.63, 1 - impact)
        for (const phase of [0.28, 0.55, 0.76]) {
          const t = impact + phase * span
          const p = motion(keeper, t)
          key(t, tuckedBall(save, saveTime(t), p.x, p.y, -attack))
        }
        key(1, foot(keeper, 1))
      }
    } else {
      const offset = post * (type === 'goal' ? 2.75 : 5.9)
      key(
        impact,
        grounded(channel(105, offset), type === 'goal' ? 1.33 : 0.44),
        priorShot ? 0.16 : 1.06,
        side * 0.28,
      )
      key(
        impact + (1 - impact) * 0.22,
        grounded(channel(106.28, offset * 1.04), type === 'goal' ? 0.95 : 0.09),
      )
      key(1, grounded(channel(type === 'goal' ? 105.68 : 108.3, offset * 0.96)), 0.23)
    }
  } else if (type === 'tackle') {
    key(0.14, foot(victim, 0.14), 0.13)
    // A nearby challenge is a poke at the feet. When the tackler is
    // farther away, show an attempted pass being cut out instead of
    // snapping the ball across the pitch in a single touch.
    const gap = dist(foot(victim, impact), foot(source, impact))
    const lost = impact - clamp(gap / 82, 0.07, 0.38)
    dribble(victim, 0.14, lost)
    if (gap > 5) strike(victim, lost)
    key(impact, foot(source, impact), 0.15)
    strike(source, impact)
    dribble(source, impact, 1)
  } else if (type === 'corner') {
    key(0.8, grounded(channel(104.5, side * 33.6)), 3.3, side * 1.4, true)
    key(1, grounded(channel(104.5, side * 33.6)))
  } else {
    key(0.18, foot(source, 0.18), 0.38)
    dribble(source, 0.18, 1)
  }

  // Resolve the strike from the actual receiving point. Move the last few
  // possession samples towards the kicking foot during the plant step.
  const strikes = kicks.map(({ i, t }) => {
    const point = motion(i, t)
    const index = keys.findIndex((k) => k.t === t)
    const dest = keys[index + 1].p
    // The model faces local +Z, hence the right boot is at negative X.
    // Prefer the strong foot for a prepared strike. Let a rushed interception
    // or a two-footed player use the foot already swinging forward.
    const nextFoot = Math.cos(point.stride + 0.75) >= 0 ? 1 : -1
    const strong = shirts[i].physique.side
    const foot = strong && type !== 'tackle' ? strong : nextFoot
    const distance = dist(point, dest)
    const yaw =
      distance > 1.4
        ? Math.atan2(dest.x - point.x, dest.y - point.y) - Math.asin((0.15 * foot) / distance)
        : point.heading
    const power = shot || (finish && i === shooter) ? 1 : clamp(distance / 35, 0.28, 0.93)
    const approach = dribbles.find((d) => d.i === i && d.end === t)
    if (approach)
      for (let j = index - 1; j >= 0; j--) {
        const k = keys[j]
        const start = Math.max(t - 0.15, approach.start)
        if (k.t <= start) break
        const weight = smooth((k.t - start) / (t - start))
        const at = motion(i, k.t)
        const delta = yaw - at.heading
        const finalHeading = at.heading + Math.atan2(Math.sin(delta), Math.cos(delta)) * weight
        k.p = atFoot(
          at,
          finalHeading,
          0.15 * mix(Math.cos(at.stride + 0.75), foot, weight),
          mix(dist(k.p, at), 0.62, weight),
          k.p.z * (1 - weight),
        )
      }
    keys[index].p = atFoot(point, yaw, 0.15 * foot, 0.62)
    const plant = atFoot(point, yaw, -0.18 * foot, 0.055)
    return { i, t, yaw, foot, power, plant }
  })
  if (
    (pass || shot || finish) &&
    last &&
    old !== source &&
    !priorShot &&
    dist(initialBall, from[old]) < 1.1
  ) {
    const out = keys[1]
    const range = dist(initialBall, out.p)
    const t = out.t * Math.min(0.35, 1 / Math.max(0.01, range))
    const q = motion(old, t),
      b = flight(keys, t)
    const x = initialBall.x - from[old].x,
      y = initialBall.y - from[old].y
    const dx = b.x - q.x - x,
      dy = b.y - q.y - y
    const length = Math.hypot(dx, dy)
    if (length > 0.01 && x * dx + y * dy < 0) {
      const cross = (x * dy - y * dx) / length
      if (Math.abs(cross) < 0.46) {
        const k = ((Math.sign(cross) || side) * (0.7 - Math.abs(cross))) / length
        out.departure = { x: dy * k, y: -dx * k, rate: Math.max(1, range / 2.8) }
      }
    }
  }
  if (pass || shot || finish) {
    const track = Array.from({ length: 2 * steps + 1 }, (_, k) => flight(keys, k / (steps * 2)))
    for (let i = 0; i < routes.length; i++) {
      if (fixed.has(i) || i === shooter || !shirts[i].slot) continue
      if (clearLane(routes[i], track, shirts[i].physique.height / 100)) {
        paths[i] = path(from[i], routes[i], shirts[i].physique, shirts[i].dir !== attack ? mark : undefined)
      }
    }
  }
  return (u) => {
    const saveAge = saveTime(u)
    const keeperPose = save && saveAge >= -0.32 && saveAge <= 0.85 ? { ...save, time: saveAge } : undefined
    const actors = shirts.map(({ id, team, slot, dir }, i) => {
      let kick = 0,
        control = from[i].control * smooth(clamp(1 - u / 0.09))
      let strike: PitchActor['strike']
      for (const k of strikes) {
        const time = u - k.t
        if (i !== k.i || time < -0.18 || time > 0.19) continue
        kick = Math.max(kick, smooth(clamp(1 - Math.abs(time) / 0.096)))
        strike = { time, yaw: k.yaw, foot: k.foot, power: k.power, plant: k.plant }
      }
      for (const d of dribbles)
        if (d.i === i) {
          const start =
            d.start <= 0.1 && from[i].control === 1 ? 1 : smooth(clamp((u - d.start + 0.06) / 0.08))
          const end = d.end === 1 ? 1 : smooth(clamp((d.end - u + 0.07) / 0.09))
          control = Math.max(control, start * end)
        }
      return {
        id,
        team,
        slot,
        dir,
        physique: shirts[i].physique,
        ...motion(i, u),
        kick,
        strike,
        control,
        dive: i === keeper ? (detail && save ? diveAt(save, saveAge) : dive(u)) : 0,
        save: i === keeper ? keeperPose : undefined,
      }
    })
    const controller =
      pass && u >= arrival
        ? target
        : victim >= 0 && u < impact
          ? victim
          : type === 'save' && priorShot && u < impact
            ? old
            : source
    return {
      actors,
      ball: flight(keys, u),
      event,
      source,
      target,
      active: controller,
      impact: pass ? arrival : impact,
      illustration: !record,
    }
  }
}

export function makePitch(
  match: Match,
  home: Team | undefined,
  away: Team | undefined,
  catalogue: Map<string, Player>,
  rosters: Record<string, Club>,
): (minute: number) => PitchFrame {
  const roster = [
    ...runners(match.home, match.homeXI, home, 1, catalogue, rosters),
    ...runners(match.away, match.awayXI, away, -1, catalogue, rosters),
  ]
  const events: MatchEvent[] = match.events?.length
    ? match.events
    : (match.goals ?? []).map((goal) => ({ ...goal, type: 'goal' }))
  const records = new Map(events.map((e) => [e.minute, e]))
  const list: Segment[] = []
  return (minute) => {
    const t = Number.isFinite(minute) ? clamp(minute, 0, 91) : 0
    const index = Math.min(90, Math.floor(t))
    while (list.length <= index) {
      const i = list.length
      list.push(segment(roster, match.home, i, records.get(i), catalogue, list.at(-1)?.(1)))
    }
    return list[index](t - index)
  }
}
