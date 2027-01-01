import { impactTime } from './playback'
import { arrange, formationOf, formations } from './tactics'
import type { Club, Match, MatchEvent, MatchSide, Player, Style, Team } from './types'

type Point = { x: number; y: number }
type Ball = Point & { z: number }
type Shirt = { id: string; team: string; dir: number; slot: number }
type Runner = Shirt & { depth: number; lane: number; style: Style }
export type PitchActor = Shirt &
  Point & {
    vx: number
    vy: number
    stride: number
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

// Continuous cubic paths carry the exit velocity into the next minute. A small
// lateral bend makes diagonal runs and checks unlike a linear slide. Integrate
// travelled distance once so leg cycles slow down along with the actual run.
function path(from: PitchActor, to: Point, i: number, m: number) {
  const dx = to.x - from.x,
    dy = to.y - from.y
  const length = Math.max(0.01, Math.hypot(dx, dy))
  const coast = 0.34 + 0.27 * Math.sin(i * 2.2 + m * 1.34)
  const fade = coast * Math.min(1, 9 / length)
  const bow = Math.sin(i * 2.03 + m * 0.79) * Math.min(0.24, 2.1 / length)
  const bx = -dy * bow,
    by = dx * bow
  const px = from.vx,
    py = from.vy
  function at(t: number) {
    const u = 1 - t,
      a = smooth(t),
      b = t * u * u,
      c = -u * t * t * fade,
      k = 16 * t * t * u * u
    return inside({ x: from.x + (a + c) * dx + b * px + bx * k, y: from.y + (a + c) * dy + b * py + by * k })
  }
  const lengths = [0]
  let prev: Point = from
  for (let n = 1; n <= 10; n++) {
    const next = at(n / 10)
    lengths.push(lengths[n - 1] + dist(prev, next))
    prev = next
  }
  return (t: number) => {
    const u = 1 - t,
      a = 6 * t * u + (3 * t * t - 2 * t) * fade,
      b = u * (1 - 3 * t),
      k = 32 * t * u * (1 - 2 * t)
    const n = Math.min(9, Math.floor(t * 10))
    const metres = mix(lengths[n], lengths[n + 1], t * 10 - n)
    return {
      ...at(t),
      vx: dx * a + px * b + bx * k,
      vy: dy * a + py * b + by * k,
      stride: from.stride + metres * 1.76,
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

type Touch = { t: number; p: Ball; lift: number; curve: number; bounce: boolean }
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
  return { x: mix(a.p.x, b.p.x, k), y: mix(a.p.y, b.p.y, k) + b.curve * arc, z: mix(a.p.z, b.p.z, u) + lift }
}

function initial(roster: Runner[]) {
  return roster.map(({ dir, slot, team, id, lane, depth }, i): PitchActor => {
    const p = local(slot ? 17 + 30 * depth : 4, 34 + lane, dir)
    if (i === 9) Object.assign(p, { x: 51.85, y: 34 })
    else if (dist(p, centre) < 9.2) p.x = 52.5 - dir * 10
    return { ...p, id, team, slot, dir, vx: 0, vy: 0, stride: i * 1.372, kick: 0, dive: 0 }
  })
}

// A segment has no access to a later minute, including the eventual outcome
// of a shot already in flight. This makes a live prefix identical to a replay.
function segment(
  roster: Runner[],
  home: string,
  m: number,
  record: MatchEvent | undefined,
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
    shirts[standIn] = { ...shirts[standIn], id }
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
  const diveSign = type === 'goal' && m % 3 === 1 ? -post : post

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
          type === 'pass' ? 73 : type === 'cross' ? 93 : 86,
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
    rush(source, channel(type === 'longshot' ? 77 : 91, side * (type === 'longshot' ? 7 : 4)), 26)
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
    rush(i, end[i], actor.slot === 0 ? 4 : (drive ? 19 : 14) + Math.sin(i * 1.9 + m) * 2)
  }
  separate(end, fixed)
  const paths = from.map((actor, i) => path(actor, end[i], i, m))
  const dive = (t: number) => {
    if (!finish) return 0
    const span = t < impact ? Math.min(0.23, impact) : Math.min(0.45, 1 - impact)
    return smooth(clamp(1 - Math.abs(t - impact) / span)) * diveSign
  }
  function motion(i: number, t: number) {
    const p = paths[i](t)
    if (i === keeper && finish) {
      p.y += dive(t) * 1.83
      p.vy += (1.83 * (dive(t + 0.0001) - dive(t - 0.0001))) / 0.0002
    }
    return p
  }
  function foot(i: number, t: number) {
    const p = motion(i, t)
    const speed = Math.hypot(p.vx, p.vy)
    const step = Math.sin(p.stride * 2)
    const reach = 0.63 + clamp(speed / 7) * (0.19 + 0.18 * step)
    const dx = speed > 0.5 ? p.vx / speed : roster[i].dir,
      dy = speed > 0.5 ? p.vy / speed : 0
    return grounded(
      inside({ x: p.x + dx * reach, y: p.y + dy * reach + Math.cos(p.stride) * 0.13 }),
      0.033 * (1 + step),
    )
  }
  const keys: Touch[] = []
  const key = (t: number, p: Ball, lift = 0, curve = 0, bounce = false) =>
    keys.push({ t, p, lift, curve, bounce })
  const kicks: { i: number; t: number }[] = []
  const strike = (i: number, t: number) => kicks.push({ i, t })
  function dribble(i: number, a: number, b: number) {
    const n = Math.max(1, Math.ceil((b - a) * 17))
    for (let j = 1; j <= n; j++) {
      const t = mix(a, b, j / n)
      key(t, foot(i, t), 0.022)
    }
  }
  key(0, initialBall)
  let release = 0.43,
    arrival = 0.86
  if (pass) {
    const moving = type === 'cross' || type === 'through'
    const first =
      kick && m > 0 && !record
        ? 0.51
        : corner
          ? 0.1
          : source === old && !kick
            ? 0.045
            : clamp(dist(initialBall, from[source]) / 95, 0.14, 0.42)
    release = kick && m > 0 && !record ? 0.68 : clamp(first + 0.14, moving ? 0.36 : 0.37, 0.59)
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
    release = type === 'longshot' ? 0.54 : 0.66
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
    if (type === 'save') {
      const glove = motion(keeper, impact)
      key(impact, grounded({ x: glove.x - attack * 0.28, y: glove.y + diveSign * 0.79 }, 0.93), 0.12)
      key(impact + (1 - impact) * 0.45, grounded(motion(keeper, impact + (1 - impact) * 0.45), 0.66), 0.06)
      key(1, foot(keeper, 1))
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

  return (u) => {
    const actors = shirts.map(({ id, team, slot, dir }, i) => {
      let kick = 0
      for (const k of kicks)
        if (i === k.i) kick = Math.max(kick, smooth(clamp(1 - Math.abs(u - k.t) / 0.096)))
      return { id, team, slot, dir, ...motion(i, u), kick, dive: i === keeper ? dive(u) : 0 }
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
      list.push(segment(roster, match.home, i, records.get(i), list.at(-1)?.(1)))
    }
    return list[index](t - index)
  }
}
