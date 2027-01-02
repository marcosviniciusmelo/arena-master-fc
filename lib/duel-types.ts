import type { Side } from './arcade'
import type { PlayRoom } from './play-room'

export const INVITE_MS = 300_000
export const READY_MS = 5_000
export const BREAK_MS = 10_000
export const PAUSE_MS = 45_000
export const MAX_PAUSES = 3
export const DUEL_PRIZES = {
  online: { win: 5_000_000, draw: 2_000_000 },
  ai: { win: 2_000_000, draw: 1_000_000 },
}
export type DuelAction =
  | { type: 'challenge'; clubId: string }
  | { type: 'playAI'; clubId: string }
  | { type: 'acceptChallenge' | 'declineChallenge' | 'withdrawChallenge'; duelId: string }
export type Duel = {
  id: string
  home: string
  away: string
  ai: boolean
  status: 'pending' | 'playing' | 'finished' | 'declined' | 'expired' | 'cancelled'
  expiresAt: number
  startsAt?: number
  closedAt?: number
  score?: [number, number]
  credits?: [number, number]
}
export type DuelRoom = PlayRoom & {
  ai: boolean
  startsAt: number
  stoppedMs: number
  pause?: { by: Side; at: number; until: number }
  pauses: [number, number]
  bench: [string[], string[]]
  formations: [string, string]
  participated: [boolean, boolean]
}
export type DuelFrame = {
  phase: 'ready' | 'first' | 'break' | 'second' | 'pause' | 'finished'
  until?: number
  pausedBy?: Side
  pauses: [number, number]
  bench?: string[]
  starters?: string[]
}
export type DuelCommand =
  | { command: 'pause'; number: number }
  | { command: 'resume'; number: number }
  | { command: 'sub'; number: number; outgoing: string; incoming: string }

export function involved(d: Duel, id: string) {
  return d.home === id || (!d.ai && d.away === id)
}
export function activeDuel(list: Duel[] | undefined, id: string) {
  return list?.find((d) => (d.status === 'pending' || d.status === 'playing') && involved(d, id))
}
