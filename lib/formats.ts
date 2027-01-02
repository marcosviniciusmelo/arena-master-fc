import { hasManager } from './ownership'
import type { Club, League, LeagueFormat } from './types'

export const DEFAULT_WIN_PRIZE = 5_000_000
export const DEFAULT_DRAW_PRIZE = 2_000_000
export const MAX_PRIZE = 1_000_000_000

export const GROUP_SPOTS = 2
export const GROUP_PRIZES = [25_000_000, 20_000_000, 15_000_000, 10_000_000] as const
export const STAGES = [
  { size: 16, label: 'Oitavas de final', amount: 20_000_000 },
  { size: 8, label: 'Quartas de final', amount: 25_000_000 },
  { size: 4, label: 'Semifinal', amount: 40_000_000 },
  { size: 2, label: 'Final', amount: 50_000_000 },
] as const
export const GROUP_SIZE = GROUP_PRIZES.length
export const MAX_GROUP_CLUBS = (STAGES[0].size / GROUP_SPOTS) * GROUP_SIZE
export const RUNNER_UP = 65_000_000
export const CHAMPION = 100_000_000

export function minimumClubs(format?: LeagueFormat) {
  return format === 'groups' ? GROUP_SIZE : 2
}

// An unrestricted legacy lobby could draw just the entrants who signed up.
// After the draw the actual entrants, not the whole catalog, are the selection.
export function effectiveClubIds(league: League, clubs: Club[]): string[] {
  return league.status === 'lobby'
    ? (league.allowedClubIds ?? clubs.map((club) => club.id))
    : league.teams.map((team) => team.clubId)
}

export function lockedClubIds(league: League, clubs: Club[]): Set<string> {
  const locked = new Set(league.teams.filter(hasManager).map((team) => team.clubId))
  if (league.status === 'lobby') return locked

  const entrants = new Set(league.teams.map((team) => team.clubId))
  function protect(a: string, b: string) {
    // Older leagues can play against an AI club outside the draw.
    if (entrants.has(a)) locked.add(a)
    if (entrants.has(b)) locked.add(b)
  }
  for (const offer of league.offers) {
    if (offer.status === 'pending' || offer.status === 'accepted') protect(offer.from, offer.to)
  }
  for (const duel of league.duels ?? []) {
    if (duel.status === 'pending' || duel.status === 'playing' || duel.credits?.some((amount) => amount > 0))
      protect(duel.home, duel.away)
  }
  const catalog = new Map(clubs.map((club) => [club.id, club.players]))
  for (const team of league.teams) {
    if (locked.has(team.clubId)) continue
    const original = catalog.get(team.clubId)
    const players = new Set(team.players)
    if (
      team.cash !== league.budget ||
      !original ||
      original.length !== team.players.length ||
      !original.every((player) => players.has(player.id))
    )
      locked.add(team.clubId)
  }
  return locked
}

// Only brackets already awarded under the old rules keep their original entries.
// The last group round records both the place prize and the first stage reached.
export function legacyGroupDraw(league: League) {
  if (league.format !== 'groups' || !league.groups?.length) return false
  const last = league.rounds.findLast((r) => r.stage === 'league')
  const entries = last?.prizes?.filter((p) => STAGES.some((s) => s.label === p.reason))
  return (entries?.length ?? 0) > GROUP_SPOTS * league.groups.length
}

export function formatLabel(league: Pick<League, 'format'>) {
  return league.format === 'groups'
    ? 'Fase de grupos'
    : league.format === 'points'
      ? 'Pontos corridos'
      : 'Fase de liga'
}

// A closed market with no timer and no live game is waiting for its owner.
// Older seasons may also have a timed, closed interval with no live game.
export function marketPaused(league: League) {
  return league.status === 'closed' && !league.live && league.deadline === null
}

export function canEditFormat(league: League) {
  return (
    (league.status === 'lobby' || league.status === 'open' || marketPaused(league)) &&
    !league.live &&
    !league.champion &&
    !league.rounds.some(
      (r) => r.playedAt !== undefined || r.matches.some((m) => m.hg !== undefined || m.ag !== undefined),
    )
  )
}

// Only the current bracket is drawn. Calculate its boundary before the
// final whistle can append the next fixtures. Points leagues also support
// advancing just one matchday instead of settling the entire season.
export function stagePlan(league: League, scope: 'round' | 'stage' = 'stage') {
  if (league.champion || league.status === 'lobby' || league.status === 'finished') return
  const rounds = league.rounds.filter((r) => r.playedAt === undefined)
  const first = rounds[0]
  if (!first) return
  const points = league.format === 'points'
  const last = scope === 'round' ? first : rounds.at(-1)!
  const closing = first.stage === 'final' || (points && last === rounds.at(-1))
  const title =
    scope === 'round'
      ? first.label
      : first.stage === 'league'
        ? formatLabel(league)
        : first.label.split(' · ')[0]
  return { first: first.number, last: last.number, count: last.number - first.number + 1, title, closing }
}
