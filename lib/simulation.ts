import { advance, LAST_TICK, report } from './play-room'
import { settleFormat } from './tournament'
import { arrange, effectiveRating, formationOf, formations, rolePosition, styles } from './tactics'
import type {
  Club,
  League,
  Match,
  MatchEvent,
  MatchSide,
  Player,
  Position,
  Round,
  Style,
  Team,
} from './types'

export const limits = {
  GOL: [1, 1],
  DEF: [3, 5],
  MEI: [2, 5],
  ATA: [1, 3],
} as const
const positions = Object.keys(limits) as Position[]

export function validLineup(players: Player[]): boolean {
  if (players.length !== 11 || new Set(players.map((p) => p.id)).size !== 11) return false
  return positions.every((pos) => {
    const count = players.filter((p) => p.position === pos).length
    return count >= limits[pos][0] && count <= limits[pos][1]
  })
}

// Reserve the minimum of each position, then take the highest ratings within the limits.
export function bestLineup(players: Player[]): string[] {
  const sorted = [...players].sort((a, b) => b.rating - a.rating || b.value - a.value)
  const starters: Player[] = []
  const extras: Player[] = []
  for (const pos of positions) {
    const [min, max] = limits[pos]
    const group = sorted.filter((p) => p.position === pos)
    if (group.length < min) return []
    starters.push(...group.slice(0, min))
    extras.push(...group.slice(min, max))
  }
  extras.sort((a, b) => b.rating - a.rating || b.value - a.value)
  starters.push(...extras.slice(0, 11 - starters.length))
  if (!validLineup(starters)) return []
  return starters
    .sort((a, b) => positions.indexOf(a.position) - positions.indexOf(b.position))
    .map((p) => p.id)
}

function average(values: number[]) {
  return values.reduce((sum, value) => sum + value, 0) / Math.max(1, values.length)
}

export function strength(team: Team, clubs: Club[]): number {
  const catalog = new Map(clubs.flatMap((c) => c.players.map((p) => [p.id, p] as const)))
  const roles = formations[formationOf(team, catalog)]
  return Math.round(
    average(
      team.lineup.map((id, i) => {
        const p = catalog.get(id)
        if (!p) return 0
        return team.formation ? effectiveRating(p, roles[i]) : p.rating
      }),
    ),
  )
}

export function standings(league: League) {
  const rows = league.teams.map(({ clubId }) => ({
    clubId,
    played: 0,
    wins: 0,
    draws: 0,
    losses: 0,
    gf: 0,
    ga: 0,
    gd: 0,
    points: 0,
  }))
  const byId = new Map(rows.map((row) => [row.clubId, row]))
  for (const round of league.rounds) {
    if (round.stage !== 'league' || round.playedAt === undefined) continue
    for (const { home, away, hg, ag } of round.matches) {
      if (hg === undefined || ag === undefined) continue
      const h = byId.get(home)!
      const a = byId.get(away)!
      h.played++
      a.played++
      h.gf += hg
      h.ga += ag
      a.gf += ag
      a.ga += hg
      h.gd += hg - ag
      a.gd += ag - hg
      if (hg === ag) {
        h.draws++
        a.draws++
        h.points++
        a.points++
      } else {
        const [winner, loser] = hg > ag ? [h, a] : [a, h]
        winner.wins++
        winner.points += 3
        loser.losses++
      }
    }
  }
  // Exact ties retain the order of the draw.
  const order = new Map<string, number>()
  for (const round of league.rounds) {
    for (const { home, away } of round.matches) {
      if (!order.has(home)) order.set(home, order.size)
      if (!order.has(away)) order.set(away, order.size)
    }
  }
  return rows.sort(
    (a, b) =>
      b.points - a.points ||
      b.gd - a.gd ||
      b.gf - a.gf ||
      b.wins - a.wins ||
      (order.get(a.clubId) ?? 0) - (order.get(b.clubId) ?? 0),
  )
}

type Random = () => number

/** Round robin. Odd groups rotate a bye, with at most eight games per team. */
export function drawLeague(teams: Team[], rng: Random): Round[] {
  const ids = teams.map((team) => team.clubId)
  for (let i = ids.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1))
    const temp = ids[j]
    ids[j] = ids[i]
    ids[i] = temp
  }
  const n = ids.length
  const fixed = n % 2 === 0 ? ids.pop() : undefined
  const ring = ids.length
  const count = n <= 4 ? 2 * ring : fixed ? Math.min(8, n) : n
  const rounds: Round[] = []
  for (let i = 0; i < count; i++) {
    const pivot = i % ring
    const matches: Match[] = []
    const pair = (home: string, away: string) => {
      matches.push(i < ring ? { home, away } : { home: away, away: home })
    }
    if (fixed) {
      // A partial return leg in groups of six or eight reverses the required home assignment.
      const pivotAtHome = count > ring ? pivot % 2 === 0 : pivot % 2 === 1
      if (pivotAtHome) pair(ids[pivot], fixed)
      else pair(fixed, ids[pivot])
    }
    const pairs = Math.min(fixed ? Infinity : 4, (ring - 1) / 2)
    for (let offset = 1; offset <= pairs; offset++) {
      const left = ids[(pivot + ring - offset) % ring]
      const right = ids[(pivot + offset) % ring]
      if (offset % 2) pair(left, right)
      else pair(right, left)
    }
    rounds.push({ number: i + 1, label: `Rodada ${i + 1}`, stage: 'league', matches })
  }
  return rounds
}

// Seed each draw by league position. The higher seed plays the return leg at home.
function nextStage(league: League) {
  const last = league.rounds.at(-1)!
  const ranked = standings(league).map((row) => row.clubId)
  const count = ranked.length >= 8 ? 8 : ranked.length >= 4 ? 4 : 2
  const qualifiers =
    last.stage === 'league'
      ? ranked.slice(0, count)
      : ranked.filter((id) => last.matches.some((match) => match.winner === id))
  if (qualifiers.length === 1) {
    league.champion = qualifiers[0]
    return
  }
  const number = last.number + 1
  if (qualifiers.length === 2) {
    league.rounds.push({
      number,
      label: 'Final',
      stage: 'final',
      matches: [{ home: qualifiers[0], away: qualifiers[1] }],
    })
    return
  }
  const name = qualifiers.length === 8 ? 'Quartas de final' : 'Semifinal'
  const matches = qualifiers
    .slice(0, qualifiers.length / 2)
    .map((away, i) => ({ home: qualifiers[qualifiers.length - 1 - i], away }))
  league.rounds.push(
    { number, label: name + ' · Ida', stage: 'knockout', matches },
    {
      number: number + 1,
      label: name + ' · Volta',
      stage: 'knockout',
      matches: matches.map(({ home, away }) => ({ home: away, away: home })),
    },
  )
}

const shooting: Record<string, number> = {
  GOL: 0,
  LE: 1,
  LD: 1,
  ZAG: 0.8,
  VOL: 1.5,
  MC: 3,
  ME: 4,
  MD: 4,
  MEI: 6,
  PE: 7,
  PD: 7,
  CA: 11,
}
const creativity = { GOL: 0, DEF: 1, MEI: 4, ATA: 2 }
const ballRecovery = { GOL: 0, DEF: 6, MEI: 4, ATA: 1 }
const wideRoles = new Set(['LE', 'LD', 'ME', 'MD', 'PE', 'PD'])
const clamp = (x: number, min: number, max: number) => Math.min(max, Math.max(min, x))

function profile(team: Team, catalog: Map<string, Player>) {
  const formation = formationOf(team, catalog)
  const roles = formations[formation]
  const style = team.style && Object.hasOwn(styles, team.style) ? team.style : 'balanced'
  // Legacy lineups may not have a slot order. Keep every explicit tactical decision intact.
  const lineup = team.formation
    ? [...team.lineup]
    : arrange(
        team.lineup.map((id) => catalog.get(id)!),
        formation,
        team.lineup,
      )
  const xi: MatchSide = { formation, style, lineup }
  const players = lineup.map((id, i) => ({
    id,
    role: roles[i],
    pos: rolePosition(roles[i]),
    rating: effectiveRating(catalog.get(id)!, roles[i]),
  }))
  const unit = (pos: Position) => players.filter((p) => p.pos === pos).map((p) => p.rating)
  const forwards = unit('ATA')
  const midfield = unit('MEI')
  const defense = unit('DEF')
  const keeper = players[0].rating
  const overall = average(players.map((p) => p.rating))
  const playmakers = roles.filter((role) => role === 'MEI').length
  const holding = roles.filter((role) => role === 'VOL').length
  const midfieldRating = average(midfield)
  return {
    xi,
    id: team.clubId,
    style,
    attack: 0.52 * average(forwards) + 0.28 * midfieldRating + 0.2 * overall,
    resistance: 0.43 * average(defense) + 0.26 * keeper + 0.14 * midfieldRating + 0.17 * overall,
    control: midfieldRating + (midfield.length - 4) * 2,
    width: 0.058 * (forwards.length - 2) + 0.04 * playmakers - 0.018 * holding,
    coverage: 0.058 * (defense.length - 4) + 0.024 * holding - 0.025 * playmakers,
    finishing: average(forwards) + keeper,
    pick(kind: 'shot' | 'create' | 'recover' | 'wide' | 'launch', rng: Random, exclude?: string) {
      const weights = players.map((p) => {
        if (p.id === exclude) return 0
        if (kind === 'wide') return wideRoles.has(p.role) ? p.rating ** 2 : 0
        if (kind === 'launch') return p.pos === 'MEI' ? p.rating ** 2 : 0
        const weight =
          kind === 'shot' ? shooting[p.role] : kind === 'recover' ? ballRecovery[p.pos] : creativity[p.pos]
        return weight * p.rating ** 2
      })
      let draw = rng() * weights.reduce((a, b) => a + b, 0)
      const index = weights.findIndex((weight) => (draw -= weight) < 0)
      return players[index < 0 ? players.length - 1 : index].id
    },
  }
}
type Profile = ReturnType<typeof profile>

// Added threat and exposure in log goals. Pushing forward increases both teams' opportunities.
const plans: Record<Style, { threat: number; exposure: number; beats?: Style }> = {
  balanced: { threat: 0, exposure: 0 },
  attack: { threat: 0.17, exposure: 0.16, beats: 'defense' },
  defense: { threat: -0.16, exposure: -0.17, beats: 'counter' },
  counter: { threat: -0.055, exposure: -0.03, beats: 'press' },
  press: { threat: 0.09, exposure: 0.085, beats: 'attack' },
}
function advantage(a: Style, b: Style) {
  if (plans[a].beats === b) return 0.1
  if (a === 'counter' && b === 'attack') return 0.05
  return 0
}
function expectedGoals(side: Profile, rival: Profile, ground: number) {
  const matchup = advantage(side.style, rival.style) - advantage(rival.style, side.style)
  const tactic = plans[side.style].threat + plans[rival.style].exposure + matchup
  const control = clamp((side.control - rival.control) * 0.013, -0.24, 0.24)
  const quality = (side.attack - rival.resistance) * 0.052
  return clamp(ground * Math.exp(quality + tactic + control + side.width - rival.coverage), 0.22, 4.5)
}

// Sample the score before generating the highlight feed. The feed can never change a goal.
function goals(rate: number, rng: Random) {
  const cutoff = Math.exp(-rate)
  let product = rng()
  let score = 0
  while (product > cutoff && score < 10) {
    product *= rng()
    score++
  }
  return score
}

type Highlight = Omit<MatchEvent, 'minute'>
function highlights(side: Profile, rival: Profile, rate: number, score: number, rng: Random): Highlight[] {
  const events: Highlight[] = []
  for (let i = 0; i < score; i++) {
    const player = side.pick('shot', rng)
    const event: Highlight = { team: side.id, player, type: 'goal' }
    if (rng() < 0.74) event.assist = side.pick('create', rng, player)
    events.push(event)
  }
  const chances = Math.round(4 + rate * 1.5 + rng() * 3)
  for (let i = 0; i < chances; i++) {
    const outcome = (i + rng()) / chances
    if (outcome < 0.22) {
      events.push({ type: 'save', team: rival.id, player: rival.xi.lineup[0] })
    } else if (outcome < (rival.style === 'press' ? 0.48 : 0.4)) {
      events.push({ type: 'tackle', team: rival.id, player: rival.pick('recover', rng) })
    } else {
      const type = outcome < 0.62 ? 'miss' : outcome < 0.78 ? 'corner' : 'chance'
      events.push({ type, team: side.id, player: side.pick(type === 'corner' ? 'create' : 'shot', rng) })
    }
  }
  return events
}

// Expand a single outcome into a continuous possession. Only the last action reveals the outcome.
function possession(
  end: Highlight,
  home: Profile,
  away: Profile,
  rng: Random,
  plan?: 'through' | 'longshot' | 'corner',
): Highlight[] {
  const defending = end.type === 'save' || end.type === 'tackle'
  const side = (end.team === home.id) !== defending ? home : away
  const rival = side === home ? away : home
  const team = side.id
  const corner = end.type === 'corner'
  const shooter = defending || corner ? side.pick('shot', rng, corner ? end.player : undefined) : end.player
  const play: Highlight[] = []
  if (corner) play.push(end)
  const solo = end.type === 'goal' && !end.assist
  const dispossessed = end.type === 'chance' || end.type === 'tackle' || plan === 'corner'
  const long = plan === 'longshot' || (!plan && !corner && !dispossessed && rng() < 0.3)
  if (solo) {
    play.push({ type: 'chance', team, player: shooter })
  } else {
    const provider = end.assist || (corner ? end.player : undefined)
    const wide = !provider || wideRoles.has(formations[side.xi.formation][side.xi.lineup.indexOf(provider)])
    const type = corner
      ? 'cross'
      : long
        ? 'pass'
        : plan === 'through'
          ? 'through'
          : wide && rng() < 0.28
            ? 'cross'
            : rng() < (side.style === 'counter' ? 0.72 : 0.44)
              ? 'through'
              : 'pass'
    const kind = type === 'cross' ? 'wide' : type === 'through' ? 'launch' : 'create'
    play.push({ type, team, player: provider ?? side.pick(kind, rng, shooter), target: shooter })
  }
  if (dispossessed) {
    play.push({ type: 'chance', team, player: shooter })
    play.push(
      end.type === 'tackle' ? end : { type: 'tackle', team: rival.id, player: rival.pick('recover', rng) },
    )
  } else {
    play.push({ type: long ? 'longshot' : 'shot', team, player: shooter })
    if (!corner) play.push(end)
    else if (rng() < 0.5) play.push({ type: 'save', team: rival.id, player: rival.xi.lineup[0] })
    else play.push({ type: 'miss', team, player: shooter })
  }
  return play
}

function chronological(events: Highlight[], home: Profile, away: Profile, rng: Random): MatchEvent[] {
  for (let i = events.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1))
    const item = events[i]
    events[i] = events[j]
    events[j] = item
  }
  // Keep the former one timing draw per original highlight. Extra touches use a separate
  // deterministic stream so they cannot change penalties, later games or the scorers.
  const timing = events.map(() => rng())
  let seed = timing.reduce((s, t) => Math.imul(s ^ Math.floor(t * 4294967296), 16777619), 2166136261)
  const detail = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296

  // Keep every goal in the drawn order, plus a representative mix even in a quiet 0–0.
  const selected = new Set(events.filter((e) => e.type === 'goal'))
  const featured = new Map<Highlight, 'through' | 'longshot' | 'corner'>()
  const fromDistance = detail() < 0.5 ? 'save' : 'miss'
  for (const type of ['save', 'miss', 'corner'] as const) {
    let event = events.find((e) => e.type === type)
    if (!event) {
      const side = detail() < 0.5 ? home : away
      const player =
        type === 'save' ? side.xi.lineup[0] : side.pick(type === 'miss' ? 'shot' : 'wide', detail)
      event = { type, team: side.id, player }
      events.splice(Math.floor(detail() * events.length), 0, event)
    }
    selected.add(event)
    featured.set(event, type === 'corner' ? 'corner' : type === fromDistance ? 'longshot' : 'through')
  }
  for (const event of events) {
    if (selected.size >= 20) break
    selected.add(event)
  }
  const chosen = events.filter((e) => selected.has(e))
  while (chosen.length < 15) {
    const side = detail() < 0.5 ? home : away
    const extra: Highlight =
      detail() < 0.5
        ? { type: 'save', team: side.id, player: side.xi.lineup[0] }
        : { type: 'tackle', team: side.id, player: side.pick('recover', detail) }
    chosen.splice(Math.floor(detail() * chosen.length), 0, extra)
  }
  const plays = chosen.map((e) => possession(e, home, away, detail, featured.get(e)))
  const split = Math.floor(plays.length / 2)
  const result: MatchEvent[] = []
  // Only insert gaps between attacks. A pass, shot and result must stay in the same half.
  for (const [half, batch] of [plays.slice(0, split), plays.slice(split)].entries()) {
    const gaps = 45 - batch.reduce((n, play) => n + play.length, 0)
    let cursor = 1 + 45 * half
    batch.forEach((play, i) => {
      const jitter = timing[(result.length + i) % timing.length]
      const gap = Math.floor(((i + jitter) * gaps) / batch.length)
      for (const action of play) result.push({ ...action, minute: cursor++ + gap })
    })
  }
  return result
}

function decideTie(match: Match, firstLeg: Match | undefined, rng: Random, penaltyChance: number) {
  const diff = match.hg! - match.ag! + (firstLeg?.ag ?? 0) - (firstLeg?.hg ?? 0)
  if (diff !== 0) {
    match.winner = diff > 0 ? match.home : match.away
    return
  }
  const homeWins = rng() < penaltyChance
  const winnerScore = 3 + Math.floor(rng() * 4)
  match.penalties = homeWins ? [winnerScore, winnerScore - 1] : [winnerScore - 1, winnerScore]
  match.winner = homeWins ? match.home : match.away
}

/** Freeze both starting elevens and the complete play-by-play once, before the live clock starts. */
export function simulateRound(league: League, clubs: Club[], rng: Random): void {
  const round = league.rounds.find((r) => r.playedAt === undefined)
  if (!round || league.champion || round.matches.every((m) => m.hg !== undefined && m.ag !== undefined))
    return
  const catalog = new Map(clubs.flatMap((c) => c.players.map((p) => [p.id, p] as const)))
  const sides = new Map(league.teams.map((t) => [t.clubId, profile(t, catalog)]))
  const final = round.stage === 'final'
  const previous = league.rounds[round.number - 2]
  for (const match of round.matches) {
    if (match.hg !== undefined && match.ag !== undefined) continue
    const h = sides.get(match.home)!
    const a = sides.get(match.away)!
    match.homeXI = h.xi
    match.awayXI = a.xi
    const homeRate = expectedGoals(h, a, final ? 1.39 : 1.51)
    const awayRate = expectedGoals(a, h, final ? 1.39 : 1.28)
    match.hg = goals(homeRate, rng)
    match.ag = goals(awayRate, rng)
    match.events = chronological(
      [...highlights(h, a, homeRate, match.hg, rng), ...highlights(a, h, awayRate, match.ag, rng)],
      h,
      a,
      rng,
    )
    match.goals = match.events
      .filter((e) => e.type === 'goal')
      .map(({ team, player, minute }) => ({ team, player, minute }))
    if (round === league.rounds.at(-1) && round.stage !== 'league') {
      const firstLeg = final
        ? undefined
        : previous.matches.find((m) => m.home === match.away && m.away === match.home)
      const penaltyChance = 0.5 + clamp((h.finishing - a.finishing) * 0.004, -0.12, 0.12)
      decideTie(match, firstLeg, rng, penaltyChance)
    }
  }
}

// Keep the same aggregate/penalty rules and prize pipeline as simulated fixtures.
export function finishPlayedMatches(league: League, clubs: Club[], rng: Random) {
  if (!league.plays) return
  const round = league.rounds.find((r) => r.number === league.live?.round)
  if (!round) throw Error('Rodada interativa ausente.')
  const catalog = new Map(clubs.flatMap((c) => c.players.map((p) => [p.id, p] as const)))
  for (const match of round.matches) {
    const room = league.plays[match.home]
    if (!room) continue
    const game = advance(room, LAST_TICK)
    Object.assign(match, report(game), { hg: game.score[0], ag: game.score[1] })
    delete match.winner
    delete match.penalties
    if (round === league.rounds.at(-1) && round.stage !== 'league') {
      const previous = league.rounds[round.number - 2]
      const first =
        round.stage === 'final'
          ? undefined
          : previous?.matches.find((m) => m.home === match.away && m.away === match.home)
      const finishing = (clubId: string) =>
        profile(
          league.teams.find((t) => t.clubId === clubId)!,
          catalog,
        ).finishing
      decideTie(
        match,
        first,
        rng,
        0.5 + clamp((finishing(match.home) - finishing(match.away)) * 0.004, -0.12, 0.12),
      )
    }
  }
  delete league.plays
}

/** Make the frozen result official. Only the final whistle can publish a new draw or a champion. */
export function finishRound(league: League, now: number): void {
  const round = league.rounds.find((r) => r.playedAt === undefined)
  if (!round || round.matches.some((m) => m.hg === undefined || m.ag === undefined)) return
  round.playedAt = now
  if (league.format) settleFormat(league, round, standings(league))
  else if (round === league.rounds.at(-1)) nextStage(league)
}

export function playTwo(league: League, clubs: Club[], now: number, rng: Random) {
  for (let i = 0; i < 2 && !league.champion; i++) {
    simulateRound(league, clubs, rng)
    finishRound(league, now)
  }
}
