import { impactTime } from './playback'
import type { Match, MatchEvent } from './types'

// The feed reveals the outcome at the start of the minute. Keep the field's raw events
// for the ball trajectory, but wait for contact before updating any spectator readout.
export function liveSnapshot(match: Match, minute: number): Match {
  // In a played match the server records an outcome only after ball contact.
  if (match.interactive && match.hg === undefined) return match
  const current = Math.floor(minute)
  const prior = match.events?.find((e) => e.minute === current - 1)
  const pending = minute < current + impactTime(prior?.type === 'shot' || prior?.type === 'longshot')
  const visible = (at: number, outcome: boolean) => at < current || (at === current && (!outcome || !pending))
  const events = match.events?.filter((e) =>
    visible(e.minute, e.type === 'goal' || e.type === 'save' || e.type === 'miss'),
  )
  const goals = match.goals?.filter((g) => visible(g.minute, true))
  return events?.length === match.events?.length && goals?.length === match.goals?.length
    ? match
    : { ...match, events, goals }
}

type Play = MatchEvent['type'] | 'assist'
// Outcome and finish are distinct events. A save, miss or goal must not count
// the original shot twice in the estimate of attacking pressure.
const attack: Partial<Record<Play, number>> = {
  through: 1,
  cross: 1,
  corner: 1,
  chance: 2,
  longshot: 2,
  shot: 3,
}
const merit: Partial<Record<Play, number>> = {
  goal: 8,
  assist: 5,
  save: 4,
  tackle: 3,
  chance: 2,
  shot: 2,
  longshot: 2,
  through: 1,
  cross: 1,
}
type Performer = {
  player: string
  team: string
  points: number
  best: Play
  counts: Partial<Record<Play, number>>
}

export function matchInsights(match: Match) {
  const pressure = Array.from({ length: 18 }, () => ({ home: 0, away: 0 }))
  const ranking = new Map<string, Performer>()
  function credit(player: string, team: string, type: Play) {
    const weight = merit[type]
    if (!weight) return
    const person: Performer = ranking.get(player) ?? { player, team, points: 0, best: type, counts: {} }
    person.counts[type] = (person.counts[type] ?? 0) + 1
    person.points += weight
    if (weight > (merit[person.best] ?? 0)) person.best = type
    ranking.set(player, person)
  }
  for (const event of match.events ?? []) {
    const { team, player, minute, type, assist } = event
    const segment = pressure[Math.floor((minute - 1) / 5)]
    if (segment) segment[team === match.home ? 'home' : 'away'] += attack[type] ?? 0
    credit(player, team, type)
    if (type === 'goal' && assist) credit(assist, team, 'assist')
  }
  const [star] = [...ranking.values()].sort((a, b) => b.points - a.points)
  return { pressure, star: star?.points >= 2 ? star : undefined }
}
