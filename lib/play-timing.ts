import { DT_MS, MATCH_TICKS, type Arcade, type Pad, type Side } from './arcade'
import type { PlayRoom } from './play-room'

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

// Keep only world-space movement for short network predictions. A one-shot
// action, power and the controller's identity are private to the server.
export type Movement = [x: number, y: number, sprint: 0 | 1] | null

export function movementSnapshot(controls: PlayRoom['controls'], tick: number): Movement[] {
  return controls.map((c): Movement =>
    c && c.until > tick ? [c.pad.x, c.pad.y, c.pad.sprint ? 1 : 0] : null,
  )
}

// Freeze the movement for this snapshot. Recomputing an axis from the
// predicted velocity each tick would rapidly brake a sprint on a slow link.
export function predictionPads(
  game: Arcade,
  human: boolean[],
  motion?: Movement[],
): [Pad | null, Pad | null] {
  const read = (side: Side): Pad | null => {
    if (!human[side]) return null
    const axes = motion?.[side]
    if (axes) return { x: axes[0], y: axes[1], sprint: axes[2] === 1 }
    // A previous server version only sends the two human flags.
    const p = game.players[game.selected[side]]
    const speed = Math.hypot(p.vx, p.vy)
    const scale = Math.max(6.2, speed)
    return { x: p.vx / scale, y: p.vy / scale, sprint: speed > 6.6 }
  }
  return [read(0), read(1)]
}
