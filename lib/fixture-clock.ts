import { DT_MS, MATCH_TICKS } from './arcade'

// All games in a round kick off together. Only the fixture taken over by a
// manager switches pace. The round waits for the last pitch to finish.
export const SIMULATION_MS = 300_000
export const GAME_MS = DT_MS * MATCH_TICKS

export function fixtureClock(startsAt: number, now: number, playEndsAt?: number) {
  const duration = playEndsAt === undefined ? SIMULATION_MS : GAME_MS
  const endsAt = playEndsAt ?? startsAt + SIMULATION_MS
  const elapsed = Math.max(0, Math.min(duration, duration - (endsAt - now)))
  return {
    elapsed,
    duration,
    remaining: duration - elapsed,
    finished: now >= endsAt,
    playhead: (elapsed * 90) / duration,
  }
}

export function takeoverEndsAt(startsAt: number, now: number) {
  const remaining = fixtureClock(startsAt, now).remaining
  return now + Math.round((remaining * GAME_MS) / SIMULATION_MS)
}
