import type { League, Team } from './types'

export function isOwner(league: Pick<League, 'ownerId' | 'coOwners'>, userId?: string) {
  return !!userId && (league.ownerId === userId || !!league.coOwners?.some((m) => m.id === userId))
}

export function hasManager(team: Team) {
  return !!team.manager.id
}

export function canTrade(team: Team) {
  return hasManager(team) || !!team.ai
}
