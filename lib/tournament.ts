import {
  CHAMPION,
  DEFAULT_DRAW_PRIZE,
  DEFAULT_WIN_PRIZE,
  GROUP_PRIZES,
  GROUP_SIZE,
  GROUP_SPOTS,
  legacyGroupDraw,
  RUNNER_UP,
  STAGES,
} from './formats'
import type { League, Match, Round } from './types'

type Row = { clubId: string; played: number; points: number; gd: number; gf: number; wins: number }

// The fixed slot faces a rotating ring. An empty slot is a bye, never a simulated game.
function homeAndAway(ids: string[]) {
  const slots: (string | undefined)[] = [...ids]
  if (slots.length % 2) slots.push(undefined)
  const first: Match[][] = []
  for (let i = 0; i < slots.length - 1; i++) {
    const games: Match[] = []
    for (let k = 0; k < slots.length / 2; k++) {
      const a = slots[k],
        b = slots[slots.length - 1 - k]
      if (a && b) games.push((k === 0 ? i : k) % 2 ? { home: b, away: a } : { home: a, away: b })
    }
    first.push(games)
    slots.splice(1, 0, slots.pop())
  }
  return [...first, ...first.map((games) => games.map(({ home, away }) => ({ home: away, away: home })))]
}

export function drawFormat(league: League, rng: () => number) {
  const ids = league.teams.map((t) => t.clubId)
  for (let i = ids.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1))
    ;[ids[i], ids[j]] = [ids[j], ids[i]]
  }
  const groups = league.format === 'groups'
  const count = groups ? Math.ceil(ids.length / GROUP_SIZE) : 1
  const pools = Array.from({ length: count }, (_, i) => ids.filter((_, k) => k % count === i))
  if (groups) league.groups = pools
  else delete league.groups
  const games = pools.map(homeAndAway)
  // The largest pool comes first. Spread the two matches of a smaller pair across both legs.
  const rounds = games[0].length
  league.rounds = Array.from({ length: rounds }, (_, i) => ({
    number: i + 1,
    label: (groups ? 'Grupos · ' : '') + 'Rodada ' + (i + 1),
    stage: 'league',
    matches: games.flatMap((pool) => {
      if (pool.length === rounds) return pool[i]
      const slot = ((i + 1) * pool.length) / rounds
      return Number.isInteger(slot) ? pool[slot - 1] : []
    }),
  }))
}

function pay(league: League, round: Round, clubId: string, amount: number, reason: string) {
  const team = league.teams.find((t) => t.clubId === clubId)!
  team.cash += amount
  ;(round.prizes ??= []).push({ clubId, amount, reason })
}

function seedGroups(league: League, rows: Row[]) {
  // Rank inside each group first. Compare rates between groups of different sizes.
  const groups = league.groups!
  const seeded = groups.flatMap((ids, group) =>
    rows.filter((r) => ids.includes(r.clubId)).map((row, place) => ({ ...row, group, place })),
  )
  return seeded.sort(
    (a, b) =>
      a.place - b.place ||
      b.points * a.played - a.points * b.played ||
      b.gd * a.played - a.gd * b.played ||
      b.gf * a.played - a.gf * b.played ||
      b.wins * a.played - a.wins * b.played ||
      a.group - b.group,
  )
}

type Seed = ReturnType<typeof seedGroups>[number]

// Prefer cross-group matches, keeping the strongest seeds at home in the second leg.
function pairSeeds(seeds: Seed[], first: boolean) {
  const half = seeds.length / 2
  const high = seeds.slice(0, half)
  const low = seeds.slice(half).reverse()
  function cross(index: number, options: Seed[]): Seed[] | undefined {
    if (index === half) return []
    for (const candidate of options) {
      if (candidate.group === high[index].group) continue
      const rest = cross(
        index + 1,
        options.filter((s) => s !== candidate),
      )
      if (rest) return [candidate, ...rest]
    }
  }
  const rivals = first ? (cross(0, low) ?? low) : low
  return high.map((seed, i) => ({ home: rivals[i].clubId, away: seed.clubId }))
}

function drawNext(league: League, round: Round, seeds: Seed[]) {
  const stage = STAGES.findLast((s) => s.size >= seeds.length)!
  const number = round.number + 1
  for (const team of seeds) pay(league, round, team.clubId, stage.amount, stage.label)
  if (seeds.length === 2) {
    league.rounds.push({
      number,
      label: 'Final',
      stage: 'final',
      matches: [{ home: seeds[0].clubId, away: seeds[1].clubId }],
    })
    return
  }
  // In incomplete brackets the highest seeds progress directly. All entrants
  // receive the stage prize once, including those exempt from playing this tie.
  const ties = pairSeeds(seeds.slice(stage.size - seeds.length), round.stage === 'league')
  league.rounds.push(
    { number, label: stage.label + ' · Ida', stage: 'knockout', matches: ties },
    {
      number: number + 1,
      label: stage.label + ' · Volta',
      stage: 'knockout',
      matches: ties.map(({ home, away }) => ({ home: away, away: home })),
    },
  )
}

/** Called by finishRound only, after the clock runs out, in the same write as playedAt. */
export function settleFormat(league: League, round: Round, rows: Row[]) {
  if (league.format === 'points') {
    for (const m of round.matches) {
      if (m.hg === m.ag) {
        for (const id of [m.home, m.away])
          pay(league, round, id, league.drawPrize ?? DEFAULT_DRAW_PRIZE, 'Empate')
      } else
        pay(league, round, m.hg! > m.ag! ? m.home : m.away, league.winPrize ?? DEFAULT_WIN_PRIZE, 'Vitória')
    }
    if (round === league.rounds.at(-1)) league.champion = rows[0].clubId
    return
  }
  if (round !== league.rounds.at(-1)) return
  if (round.stage === 'final') {
    const final = round.matches[0]
    const winner = final.winner!
    const runnerUp = winner === final.home ? final.away : final.home
    league.champion = winner
    pay(league, round, runnerUp, RUNNER_UP, 'Vice-campeão')
    pay(league, round, winner, CHAMPION, 'Campeão')
    return
  }
  const seeded = seedGroups(league, rows)
  if (round.stage === 'league') {
    for (const s of seeded) {
      pay(
        league,
        round,
        s.clubId,
        GROUP_PRIZES[s.place],
        s.place + 1 + 'º do grupo ' + String.fromCharCode(65 + s.group),
      )
    }
  }
  const eliminated = new Set(
    league.rounds.flatMap((r) =>
      r.stage === 'knockout'
        ? r.matches.filter((m) => m.winner).map((m) => (m.winner === m.home ? m.away : m.home))
        : [],
    ),
  )
  // Use the same cut on every draw so an eliminated group team can never re-enter.
  const legacy = round.stage !== 'league' && legacyGroupDraw(league)
  drawNext(
    league,
    round,
    seeded.filter((s) => (legacy || s.place < GROUP_SPOTS) && !eliminated.has(s.clubId)),
  )
}
