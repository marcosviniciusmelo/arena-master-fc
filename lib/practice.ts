import { simulateRound } from './simulation'
import type { Club, League, Match, Team } from './types'

type PracticeFixture = { rival: Team; away: boolean }

// Respect the next venue, skipping byes. In the lobby there is no draw yet.
export function practiceFixture(league: League, clubId: string): PracticeFixture | undefined {
  for (const round of league.rounds) {
    if (round.playedAt !== undefined) continue
    const game = round.matches.find(
      (m) => m.hg === undefined && m.ag === undefined && (m.home === clubId || m.away === clubId),
    )
    if (!game) continue
    const away = game.away === clubId
    const rival = league.teams.find((t) => t.clubId === (away ? game.home : game.away))
    if (rival) return { rival, away }
  }
  const rival = league.teams.find((t) => t.clubId !== clubId)
  if (rival) return { rival, away: false }
}

// simulateRound fills a fixture in place. Give it a private one-match league
// with copies of both teams, completely separate from the official schedule.
export function simulatePractice(
  preview: Team,
  { rival, away }: PracticeFixture,
  clubs: Club[],
  rng = Math.random,
): Match {
  const teams = structuredClone(away ? [rival, preview] : [preview, rival])
  const match: Match = { home: teams[0].clubId, away: teams[1].clubId }
  const practice: League = {
    id: 'practice',
    name: 'Treino',
    ownerId: '',
    budget: 0,
    windowHours: 0,
    createdAt: 0,
    status: 'closed',
    deadline: null,
    teams,
    rounds: [{ number: 1, stage: 'league', label: 'Treino', matches: [match] }],
    offers: [],
    version: 0,
  }
  simulateRound(practice, clubs, rng)
  return match
}
