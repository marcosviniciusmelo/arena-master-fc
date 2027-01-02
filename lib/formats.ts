import type { League, LeagueFormat } from './types'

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
