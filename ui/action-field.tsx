'use client'

import { memo, useMemo } from 'react'
import { impactTime } from '@/lib/playback'
import {
  ArrowRight,
  Goal,
  Target,
  ShieldCheck,
  Flag,
  Footprints,
  Crosshair,
  MoveUpRight,
  Swords,
  Route,
  Zap,
} from 'lucide-react'
import type { Match, MatchEvent, MatchSide, Team, Player } from '@/lib/types'
import { arrange, formationOf, formations } from '@/lib/tactics'
import { BadgePortrait, club, ClubLink, Crest, players, useGame } from './common'

const catalogue = new Map(Object.entries(players))
const captions = {
  pass: ['Passe', ArrowRight],
  through: ['Lançamento', MoveUpRight],
  longshot: ['Chute de longe', Zap],
  cross: ['Cruzamento', Route],
  shot: ['Chute a gol', Crosshair],
  goal: ['Gol!', Goal],
  miss: ['Para fora', MoveUpRight],
  save: ['Defesa', ShieldCheck],
  tackle: ['Desarme', Swords],
  chance: ['Chance de gol', Footprints],
  corner: ['Escanteio', Flag],
} as const
type Point = { x: number; y: number }
type Token = { id: string; team: string; dir: number; depth: number; lane: number; slot: number }
type Key = { at: number; point: Point; loft: number; curve: number }
type Step = {
  event: MatchEvent
  pictured: Token[]
  start: Point[]
  end: Point[]
  keys: Key[]
  owner: number
  source: number
  target: number
  illustration: boolean
  impact: number
}
const lime = '#baff39',
  blue = '#5a91ff'
const clamp = (n: number, a = 0, b = 1) => Math.min(b, Math.max(a, n))
const mix = (a: number, b: number, u: number) => a + (b - a) * u
const ease = (u: number) => u * u * (3 - 2 * u)
const between = (a: Point, b: Point, u: number) => ({ x: mix(a.x, b.x, u), y: mix(a.y, b.y, u) })
const point = (x: number, y: number, dir: number) => ({ x: dir === 1 ? x : 700 - x, y })
const color = (t: Token) => (t.dir === 1 ? lime : blue)

// Match snapshots take precedence over today's squad, especially after a transfer.
function markers(id: string, xi: MatchSide | undefined, team: Team | undefined, dir: number): Token[] {
  const shape =
    xi?.formation && Object.hasOwn(formations, xi.formation)
      ? xi.formation
      : team
        ? formationOf(team, catalogue)
        : '4-3-3'
  let ids = xi?.lineup ?? team?.lineup
  if (!ids || ids.length !== 11 || ids.some((key) => !players[key]))
    ids = arrange(club[id]?.players ?? [], shape)
  else if (!xi && !team?.formation)
    ids = arrange(
      ids.map((key) => players[key]),
      shape,
      ids,
    )
  const sizes = [1, ...shape.split('-').map(Number)]
  let slot = 0
  return sizes.flatMap((size, row) =>
    Array.from({ length: size }, (_, index) => {
      const depth = row === 0 ? -1 : (row - 1) / (sizes.length - 2)
      const lane = dir * (index - (size - 1) / 2) * Math.min(105, 272 / Math.max(1, size - 1))
      return { id: ids[slot] ?? '', team: id, dir, depth, lane, slot: slot++ }
    }),
  )
}

// Move the lines as a unit while preserving the formation and leaving passing lanes.
function block(roster: Token[], minute: number, direction: number, pressure: number, wing: number) {
  return roster.map(({ dir, depth, lane }, i) => {
    const drift = Math.sin(minute * 0.91 + i * 2.1)
    if (depth < 0) return point(52 + 7 * drift, 192 + wing * 10 + drift * 8, dir)
    const attack = direction === dir
    const x = attack
      ? mix(151 + 205 * depth, 300 + 250 * depth, pressure)
      : mix(127 + 188 * depth, 95 + 173 * depth, pressure)
    const y = 192 + lane * (1 - 0.18 * pressure) + wing * 16 + drift * 13
    return point(x + 17 * Math.cos(minute * 0.94 + i) + 14 * drift, clamp(y, 36, 348), dir)
  })
}
function spread(points: Point[], fixed: Set<number>) {
  // Separate shirt numbers when two lines cross. Limit displacement to the pitch.
  for (let k = 0; k < 3; k++) {
    for (let i = 0; i < points.length; i++) {
      const p = points[i]
      for (let j = i + 1; j < points.length; j++) {
        const q = points[j],
          dx = q.x - p.x,
          dy = q.y - p.y
        if (Math.abs(dx) > 37 || Math.abs(dy) > 37) continue
        const d = Math.sqrt(dx * dx + dy * dy)
        if (d >= 37) continue
        const ux = d ? dx / d : 0,
          uy = d ? dy / d : 1
        const n = (37 - d) * (fixed.has(i) || fixed.has(j) ? 1 : 0.5)
        if (!fixed.has(i)) {
          p.x -= ux * n
          p.y -= uy * n
        }
        if (!fixed.has(j)) {
          q.x += ux * n
          q.y += uy * n
        }
      }
      p.x = clamp(p.x, 39, 661)
      p.y = clamp(p.y, 31, 353)
    }
  }
  return points
}
function ball(keys: Key[], u: number) {
  const i = Math.max(
    1,
    keys.findIndex((k) => k.at >= u),
  )
  const a = keys[i - 1],
    b = keys[i]
  const t = clamp((u - a.at) / (b.at - a.at))
  const bend = Math.sin(t * Math.PI)
  const p = between(a.point, b.point, t * (1.15 - 0.15 * t))
  return { x: p.x, y: p.y + b.curve * bend, z: b.loft * bend }
}
function closest(roster: Token[], positions: Point[], dir: number, spot: Point, exclude: number) {
  let best = Infinity,
    pick = dir === 1 ? 6 : 17
  roster.forEach((p, i) => {
    if (p.dir !== dir || p.slot === 0 || i === exclude) return
    const score = (positions[i].x - spot.x) ** 2 + (positions[i].y - spot.y) ** 2
    if (score < best) {
      best = score
      pick = i
    }
  })
  return pick
}

// A phase depends only on prior phases and the event at its own minute.
// It is deterministic even when the replay is paused, scrubbed or played at a different speed.
function phase(tokens: Token[], home: string, m: number, record: MatchEvent | undefined, prev?: Step): Step {
  const start = prev?.end ?? block(tokens, 0, 1, 0, 0)
  const kick = prev?.event.type === 'goal' || m === 0 || m === 45
  const priorShot = prev?.event.type === 'shot' || prev?.event.type === 'longshot'
  const restart = prev?.event.type === 'miss'
  const previous = prev?.owner ?? 6
  const fallback = tokens[previous].dir
  const dir = record
    ? record.team === home
      ? 1
      : -1
    : kick || restart
      ? m === 0
        ? 1
        : m === 45
          ? -1
          : -fallback
      : m % 5 === 4
        ? -fallback
        : fallback
  const base = dir === 1 ? 0 : 11
  const rival = dir === 1 ? 11 : 0
  const wing = (m * 7) % 11 < 5 ? -1 : 1
  const type = record?.type ?? 'pass'
  const defending = type === 'save' || type === 'tackle'
  const attack = defending ? -dir : dir
  const finish = type === 'goal' || type === 'save' || type === 'miss'
  const firing = type === 'shot' || type === 'longshot'
  const keeper = attack === 1 ? 11 : 0
  const pressure =
    finish || firing || type === 'through' || type === 'cross' || type === 'corner'
      ? 0.94
      : type === 'chance'
        ? 0.75
        : kick
          ? 0.02
          : 0.34 + 0.18 * Math.sin(m * 0.83)
  const end = block(tokens, m + 1, attack, pressure, wing)
  const pictured = tokens.slice()
  function find(id: string | undefined, otherwise: number, except = -1) {
    if (!id) return otherwise
    const ix = tokens.findIndex((p) => p.dir === dir && p.id === id)
    if (ix >= 0) return ix
    // A legacy scorer may no longer play for the club. Label only the event's own marker.
    const index = otherwise === except ? base + 7 : otherwise
    pictured[index] = { ...pictured[index], id }
    return index
  }
  const defaultCarrier = kick
    ? base + 9
    : restart
      ? base
      : dir === fallback
        ? previous
        : closest(tokens, start, dir, start[previous], -1)
  const source = record ? find(record.player, type === 'save' ? base : base + 9) : defaultCarrier
  const pass = type === 'pass' || type === 'through' || type === 'cross'
  const receiver = closest(
    tokens,
    end,
    dir,
    point(310 + 95 * Math.sin(m * 0.91), 192 + wing * 83, dir),
    source,
  )
  const victim =
    type === 'tackle'
      ? prev?.event.type === 'chance' && dir !== fallback
        ? previous
        : closest(tokens, start, -dir, start[source], -1)
      : -1
  const target = pass
    ? find(record?.target, receiver, source)
    : type === 'goal' && record?.assist
      ? find(record.assist, receiver, source)
      : type === 'save' && priorShot
        ? previous
        : prev?.event.type === 'chance' && dir !== fallback
          ? victim
          : -1
  const event: MatchEvent = record ?? {
    type: 'pass',
    team: tokens[source].team,
    player: tokens[source].id,
    target: tokens[receiver].id,
    minute: m,
  }
  const corner = prev?.event.type === 'corner' && prev.source === source
  const side = corner ? Math.sign(start[source].y - 192) || wing : wing
  let owner = source
  const focus = new Set([source, target, keeper])
  if (kick && !record) end[source] = point(351, 192, dir)
  if (pass) {
    owner = target
    if (type === 'through') {
      end[source] = point(350, 192 + side * 88, dir)
      end[target] = point(548, 192 - side * 43, dir)
    } else if (type === 'cross') {
      end[source] = corner ? start[source] : point(573, 192 + side * 132, dir)
      end[target] = point(586, 192 - side * 24, dir)
    } else if (record) {
      end[source] = point(331, 192 + side * 62, dir)
      end[target] = point(476, 192 - side * 54, dir)
    }
  } else if (type === 'chance') end[source] = point(502, 192 + side * 51, dir)
  else if (type === 'corner') end[source] = point(657, 192 + side * 158, dir)
  else if (type === 'tackle') {
    const spot = between(start[source], start[victim], 0.5)
    end[source] = { x: clamp(spot.x + dir * 23, 98, 602), y: spot.y }
    end[victim] = { x: end[source].x - dir * 34, y: spot.y + 14 }
  } else if (firing) {
    end[source] = point(type === 'longshot' ? 464 : 565, 192 + side * (type === 'longshot' ? 51 : 34), dir)
    end[keeper] = point(640, 192 - side * 5, dir)
  } else if (finish) {
    if (type !== 'save') end[source] = priorShot ? { ...start[source] } : point(546, 192 - side * 44, dir)
    end[keeper] = point(type === 'save' ? 648 : 655, 192 + (type === 'goal' ? -side : side) * 19, attack)
  }
  spread(end, focus)
  const at = (idx: number, t: number) => between(start[idx], end[idx], ease(t))
  const touch = (idx: number, t: number) => {
    const p = at(idx, t)
    return { x: p.x + 17 * tokens[idx].dir, y: p.y + 3 }
  }
  const initial = prev ? prev.keys.at(-1)!.point : { x: 350, y: 192 }
  const keys: Key[] = []
  const key = (at: number, point: Point, loft = 0, curve = 0) => keys.push({ at, point, loft, curve })
  key(0, initial)
  let impact = 0.85
  if (pass) {
    const airborne = type === 'cross' || type === 'through'
    const release = airborne ? 0.31 : 0.39
    if (kick && !record) key(0.17, { x: 350, y: 192 })
    else key(0.17, touch(source, 0.17), 1.5, wing * 4)
    key(release, touch(source, release))
    key(0.87, touch(target, 0.87), airborne ? 42 : 4, side * (airborne ? 18 : 6))
    key(1, touch(target, 1))
  } else if (firing) {
    key(0.23, touch(source, 0.23), 3)
    key(0.61, touch(source, 0.61), 1, side * 6)
    key(1, point(611, 192 + side * 7, dir), type === 'longshot' ? 20 : 6, side * 7)
  } else if (finish) {
    const assisted = type === 'goal' && target >= 0
    impact = impactTime(priorShot)
    if (!priorShot) {
      if (assisted) key(0.19, touch(target, 0.19), 5)
      const shooter = type === 'save' ? rival + 9 : source
      key(0.48, touch(shooter, 0.48), assisted ? 15 : 3, side * 11)
    }
    if (type === 'save') {
      key(impact, touch(keeper, impact), 4)
      key(1, touch(keeper, 1))
    } else {
      const post = type === 'goal' ? 18 : 52
      key(impact, point(685, 192 + side * post, attack), priorShot ? 3 : 9, side * 4)
      key(1, point(type === 'goal' ? 677 : 691, 192 + side * (post - 3), attack))
    }
  } else if (type === 'corner') {
    key(0.75, point(670, 192 + side * 173, dir), 12, side * 13)
    key(1, point(670, 192 + side * 173, dir))
  } else if (type === 'chance') {
    key(0.21, touch(source, 0.21), 3)
    key(0.66, touch(source, 0.66), 1, side * 12)
    key(1, touch(source, 1), 2, -side * 6)
  } else if (type === 'tackle') {
    key(0.24, touch(victim, 0.24), 3)
    key(0.51, between(touch(source, 0.51), touch(victim, 0.51), 0.5))
    key(1, touch(source, 1), 4, side * 11)
  } else key(1, touch(source, 1))
  return { event, pictured, start, end, keys, owner, source, target, illustration: !record, impact }
}

function schedule(match: Match, home: Team | undefined, away: Team | undefined) {
  const tokens = [
    ...markers(match.home, match.homeXI, home, 1),
    ...markers(match.away, match.awayXI, away, -1),
  ]
  if (tokens.length !== 22) return []
  const events: MatchEvent[] = match.events?.length
    ? match.events
    : (match.goals ?? []).map((g) => ({ ...g, type: 'goal' }))
  const byMinute = new Map(events.map((e) => [e.minute, e]))
  const steps: Step[] = []
  for (let m = 0; m <= 90; m++) steps.push(phase(tokens, match.home, m, byMinute.get(m), steps.at(-1)))
  return steps
}

const Grass = memo(function Grass() {
  return (
    <g fill="none" stroke="#c6f3ec" strokeOpacity=".43" strokeWidth="1.9">
      <rect x="29" y="17" width="642" height="350" rx="2" />
      <path d="M350 17V367" />
      <circle cx="350" cy="192" r="55" />
      <circle cx="350" cy="192" r="3.2" fill="#e6fffb" />
      {[0, 1].map((side) => (
        <g key={side} transform={side ? 'translate(700 0) scale(-1 1)' : undefined}>
          <path d="M29 87H125V297H29 M29 140H63V244H29 M125 154Q162 192 125 230" />
          <path d="M29 31Q43 31 43 17 M29 353Q43 353 43 367" />
          <circle cx="93" cy="192" r="3" fill="#d6f5eb" />
          <path d="M29 164H10V220H29" strokeOpacity=".95" strokeWidth="3" fill="#d7f4ff33" />
          <path d="M10 178H29M10 192H29M10 206H29M19 164V220" />
        </g>
      ))}
    </g>
  )
})

function TokenButton({ token, assist = false }: { token: Token; assist?: boolean }) {
  const { show } = useGame()
  const p: Player | undefined = players[token.id]
  if (!p)
    return (
      <ClubLink className="af-person" id={token.team}>
        <Crest id={token.team} />
        {club[token.team]?.code}
      </ClubLink>
    )
  return (
    <button
      type="button"
      className="af-person"
      title={p.name}
      onClick={() => show({ kind: 'player', id: p.id })}
    >
      <BadgePortrait p={p} clubId={token.team} link />
      <span>
        <small>
          {assist ? 'Assist.' : club[token.team]?.code} · #{p.number}
        </small>
        <b>{p.shortName}</b>
      </span>
    </button>
  )
}

const ActionStrip = memo(function ActionStrip({ step }: { step: Step }) {
  const { event, source, target, pictured } = step
  const [title, Icon] = captions[event.type] ?? ['Lance', Target]
  const goal = event.type === 'goal'
  return (
    <div
      className="af-action"
      data-action={event.type}
      data-pair={target >= 0}
      data-illustration={step.illustration}
    >
      <TokenButton token={pictured[source]} />
      <div className="af-what">
        <span>
          <time>{event.minute}′</time>
          <Icon size={15} />
        </span>
        <strong>{title}</strong>
      </div>
      {target >= 0 && <TokenButton token={pictured[target]} assist={goal} />}
    </div>
  )
})

export function ActionField({
  match,
  minute,
  motion,
  replay = false,
  onToggle,
}: {
  match: Match
  minute: number
  motion: boolean
  replay?: boolean
  onToggle?: () => void
}) {
  const { league, systemReduced } = useGame()
  const home = league.teams.find((t) => t.clubId === match.home)
  const away = league.teams.find((t) => t.clubId === match.away)
  const steps = useMemo(() => schedule(match, home, away), [match, home, away])
  const time = clamp(Number.isFinite(minute) ? minute : 0, 0, 91)
  const index = Math.min(Math.floor(time), 90)
  const step = steps[index]
  if (!step) return null
  const { event, pictured, keys, source, target, impact } = step
  const moving = motion && !systemReduced
  const u = moving ? time - index : 0.89
  const finish = event.type === 'goal' || event.type === 'save' || event.type === 'miss'
  const keeper = event.type === 'save' ? source : pictured[source].dir === 1 ? 11 : 0
  const fixed = new Set([source, target, keeper])
  const points = spread(
    step.start.map((p, i) => {
      const f = i === keeper && finish ? clamp(u / impact) : u
      return between(p, step.end[i], ease(f))
    }),
    fixed,
  )
  const active = target >= 0 && step.owner === target && u >= 0.75 ? target : source
  const teamColor = color(pictured[source])
  const spot = ball(keys, u)
  // Keep the ball inside frame, panning across the actual pitch coordinates.
  const crop = moving && replay ? 0.04 + 0.16 * ((spot.x - 350) / 350) ** 2 : 0
  const viewport = [
    crop * clamp(spot.x, 0, 700),
    crop * clamp(spot.y, 0, 384),
    700 * (1 - crop),
    384 * (1 - crop),
  ]
  const trail = Array.from({ length: 10 }, (_, i) => {
    const pt = ball(keys, Math.max(0, u - i * 0.012))
    return pt.x + ',' + (pt.y - pt.z)
  }).join(' ')
  const scored = event.type === 'goal' && u >= impact
  const highlight = scored || (event.type === 'save' && u >= impact)
  return (
    <div className="af-root" data-side={pictured[source].dir === 1 ? 'home' : 'away'}>
      <div className="af-pitch" onClick={onToggle}>
        <svg
          viewBox={viewport.join(' ')}
          role="img"
          aria-label={
            'Campo tático · ' +
            club[match.home].name +
            ' e ' +
            club[match.away].name +
            ' · ' +
            captions[event.type][0]
          }
        >
          <Grass />
          {highlight && (
            <circle
              cx={spot.x}
              cy={spot.y}
              r={42}
              stroke={teamColor}
              strokeOpacity=".68"
              strokeWidth="3"
              fill={teamColor}
              fillOpacity=".19"
            />
          )}
          {points.map((p, i) => {
            const token = pictured[i],
              selected = i === active,
              focus = selected || target === i
            return (
              <g key={i} transform={'translate(' + p.x + ' ' + p.y + ')'}>
                {focus && (
                  <circle
                    r={selected ? 21 : 19}
                    fill={color(token)}
                    fillOpacity=".18"
                    stroke={selected ? 'white' : color(token)}
                    strokeWidth={selected ? 2.2 : 1.6}
                    strokeDasharray={selected ? undefined : '4 4'}
                  />
                )}
                <circle cy="3" r="15" fill="#010e2a85" />
                <circle
                  r="14.5"
                  fill={color(token)}
                  stroke={token.dir === 1 ? '#ecffba' : '#bfd9ff'}
                  strokeWidth="1.65"
                />
                <text x="0" y="5.3" fontWeight="900" fontSize="15.5" textAnchor="middle" fill="#071630">
                  {players[token.id]?.number || token.slot + 1}
                </text>
              </g>
            )
          })}
          <ellipse cx={spot.x} cy={spot.y + 4} rx="9" ry="5" opacity=".42" fill="#031723" />
          <polyline points={trail} stroke="#ffffffad" strokeWidth="4.8" strokeLinecap="round" fill="none" />
          <g
            transform={
              'translate(' + spot.x + ' ' + (spot.y - spot.z) + ') scale(' + (1 + spot.z / 115) + ')'
            }
          >
            <circle r="12.8" fill="#ffffff3d" />
            <circle r="9" fill="white" stroke="#091934" strokeWidth="1.8" />
            <path
              d="M0-4L4-1L2 4H-2L-4-1Z M-2-8H2L0-6Z M-8 1L-6 5L-5 2Z M8 1L6 5L5 2Z"
              fill="#102246"
              transform={'rotate(' + u * 630 + ')'}
            />
          </g>
        </svg>
        {scored && (
          <div className="af-goal" role="status">
            GOL!
          </div>
        )}
      </div>
      <ActionStrip step={step} />
    </div>
  )
}
