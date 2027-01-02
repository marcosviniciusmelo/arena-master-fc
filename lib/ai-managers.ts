import { bidDeadline, lotOf } from './auction'
import { GameError } from './game-error'
import { bestLineup } from './simulation'
import { formationOf } from './tactics'
import type { Club, League, Offer, Player, Team } from './types'

type Catalog = Map<string, Player>
type Accept = (league: League, offer: Offer, catalog: Catalog, now: number) => void

// Keep a real reserve in each line and a backup keeper.
const depth = { GOL: 2, DEF: 4, MEI: 3, ATA: 2 } as const

function starters(ids: string[], catalog: Catalog) {
  const players = ids.flatMap((id) => catalog.get(id) ?? [])
  return bestLineup(players).map((id) => catalog.get(id)!)
}

export function optimizeAI(team: Team, catalog: Catalog) {
  if (!team.ai) return
  const eleven = starters(team.players, catalog)
  if (eleven.length !== 11) return
  team.lineup = eleven.map((p) => p.id)
  team.formation = formationOf({ ...team, formation: undefined }, catalog)
  const average = (pos: Player['position']) => {
    const line = eleven.filter((p) => p.position === pos)
    return line.reduce((sum, p) => sum + p.rating, 0) / line.length
  }
  const back = average('DEF'),
    middle = average('MEI'),
    front = average('ATA')
  if (front >= back + 3) team.style = 'attack'
  else if (back >= front + 3) team.style = 'defense'
  else if (middle >= Math.max(back, front) + 1) team.style = 'press'
  else if (middle <= Math.min(back, front) - 1) team.style = 'counter'
  else team.style = 'balanced'
}

function worthwhile(team: Team, offer: Offer, catalog: Catalog) {
  // All proposals evaluated here are addressed to the AI. Positive money comes in.
  const players = [...team.players.filter((id) => !offer.want.includes(id)), ...offer.give]
  if (players.length < 16 || -offer.money > team.cash) return false
  const roster = players.flatMap((id) => catalog.get(id) ?? [])
  if (roster.length !== players.length || new Set(players).size !== players.length) return false
  for (const [pos, min] of Object.entries(depth)) {
    if (roster.filter((p) => p.position === pos).length < min) return false
  }
  const before = starters(team.players, catalog)
  const after = starters(players, catalog)
  if (before.length !== 11 || after.length !== 11) return false
  const score = (xi: Player[]) => xi.reduce((sum, p) => sum + p.rating, 0)
  const loss = score(before) - score(after)
  // Only spend the club's cash on a stronger XI. Surplus reserves are worth
  // less in a swap, and replacing a starter with a weaker backup costs extra.
  if (offer.money < 0 && loss >= 0) return false
  const proceeds = offer.give.reduce((sum, id) => {
    const value = catalog.get(id)!.value
    return sum + (after.some((p) => p.id === id) ? value : value * 0.8)
  }, offer.money)
  const price = offer.want.reduce((sum, id) => {
    const value = catalog.get(id)?.value ?? Infinity
    const premium = loss > 0 && before.some((p) => p.id === id) ? Math.min(30, 8 + 2 * loss) : 0
    return sum + (value * (100 + premium)) / 100
  }, 0)
  return proceeds >= price
}

function due(league: League, offer: Offer, now: number) {
  if (offer.status !== 'pending') return false
  const at = bidDeadline(league, offer)
  return (
    at <= now &&
    (league.deadline === null || at < league.deadline) &&
    league.teams.some((t) => t.clubId === offer.to && t.ai && !t.manager.id)
  )
}

export function aiOffersDue(league: League, now: number) {
  return league.status === 'open' && league.offers.some((o) => due(league, o, now))
}

export function settleAIOffers(league: League, clubs: Club[], now: number, accept: Accept) {
  if (!aiOffersDue(league, now)) return
  const catalog = new Map(clubs.flatMap((c) => c.players.map((p) => [p.id, p] as const)))
  const quote = (o: Offer) => lotOf(o, (id) => catalog.get(id)?.value ?? 0).value
  // registerBid already marks losing bids as outbid. Process outstanding
  // lots chronologically, with the best quote first on simultaneous deadlines.
  const offers = league.offers
    .filter((o) => due(league, o, now))
    .sort((a, b) => a.createdAt - b.createdAt || quote(b) - quote(a))
  for (const offer of offers) {
    // A previous transfer may have replaced teams and expired other lots.
    if (offer.status !== 'pending') continue
    const team = league.teams.find((t) => t.clubId === offer.to)!
    const at = bidDeadline(league, offer)
    if (!worthwhile(team, offer, catalog)) {
      offer.status = 'declined'
      offer.updatedAt = at
      continue
    }
    try {
      // Same atomic transfer, validation and notifications as a human's acceptance.
      accept(league, offer, catalog, at)
    } catch (error) {
      if (!(error instanceof GameError)) throw error
      offer.status = 'expired'
      offer.updatedAt = at
      continue
    }
    optimizeAI(
      league.teams.find((t) => t.clubId === offer.to)!,
      catalog,
    )
  }
}
