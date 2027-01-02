import { DT_MS, MATCH_TICKS, type Pad } from './arcade'

// Pace the display from a monotonic local clock, not from the arrival of HTTP responses.
// Keep a sub-frame offset, favour quick samples, and cap speculation on a stalled connection.
export const MAX_LEAD = 10

export function createPlayClock() {
  let origin: number | undefined
  let confirmed = 0
  let shown = 0
  let bestDelay = Infinity
  let limit = MATCH_TICKS
  return {
    reset() {
      origin = undefined
      bestDelay = Infinity
    },
    confirm(tick: number, phaseMs: number | undefined, sent: number, received: number, end = MATCH_TICKS) {
      const rtt = Math.max(0, received - sent)
      const phase = Math.max(0, Math.min(DT_MS - 1, phaseMs ?? DT_MS / 2))
      const candidate = received - Math.min(180, rtt / 2) - tick * DT_MS - phase
      if (origin === undefined || tick < confirmed || Math.abs(candidate - origin) > 1000) {
        shown = tick
        origin = candidate
        bestDelay = rtt
      } else {
        // A queued packet must not drag the game backwards. Refine slowly on clean samples.
        bestDelay = Math.min(rtt, bestDelay + 2)
        if (rtt <= bestDelay + 35) origin += Math.max(-2, Math.min(2, (candidate - origin) * 0.15))
      }
      confirmed = tick
      limit = Math.min(end, tick + MAX_LEAD)
    },
    target(now: number) {
      if (origin === undefined) return confirmed
      shown = Math.min(limit, Math.max(confirmed, shown, Math.floor((now - origin) / DT_MS)))
      return shown
    },
  }
}

// Moving, stopping and changing direction should be sent sooner than a held stick.
export function driveDue(previous: Pad | undefined, pad: Pad, elapsed: number) {
  if (!previous || elapsed >= 65 || pad.action) return true
  if (elapsed < 28) return false
  return (
    previous.sprint !== pad.sprint ||
    !!(previous.x || previous.y) !== !!(pad.x || pad.y) ||
    (previous.x - pad.x) ** 2 + (previous.y - pad.y) ** 2 >= 0.16
  )
}
