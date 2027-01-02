import { GAME_MS } from './fixture-clock'
import { DT_MS, MATCH_TICKS, startArcade, stepArcade, type Arcade, type Pad, type Side } from './arcade'
import type { Match, League, Player } from './types'

export const STEP_MS = DT_MS
export const LAST_TICK = MATCH_TICKS
type Control = { pad: Pad; actions?: Pad[]; until: number; device: string }
export type PlayRoom = {
  revision: number
  game: Arcade
  playEndsAt?: number
  controls: [Control | null, Control | null]
}

export function elapsedTick(startsAt: number, now: number) {
  return Math.max(0, Math.min(LAST_TICK, Math.floor((now - startsAt) / STEP_MS)))
}

export function fieldTick(room: PlayRoom, startsAt: number, now: number) {
  const origin = room.playEndsAt !== undefined ? room.playEndsAt - GAME_MS : startsAt
  return elapsedTick(origin, now)
}

export function takeField(
  match: Match,
  catalog: Map<string, Player>,
  seed: number,
  tick: number,
  // Preserve the exact broadcast minute even on the boundary between physics steps.
  minute = Math.floor((tick * 90) / LAST_TICK),
): PlayRoom {
  // Discard the simulator's unrevealed future, including shootouts. Keep everything the crowd has seen.
  const occurred = (e: { minute: number }) => e.minute > 0 && e.minute <= minute
  const { home, away, homeXI, awayXI } = match
  const kickoff: Match = {
    home,
    away,
    homeXI,
    awayXI,
    goals: match.goals?.filter(occurred) ?? [],
    events: match.events?.filter(occurred) ?? [],
  }
  return { revision: 0, game: startArcade(kickoff, catalog, seed, tick), controls: [null, null] }
}

// The server advances the clock BEFORE accepting new input. An action applies once.
// Missing heartbeat (backgrounded tab or dropped connection) returns control to the CPU.
export function advance(room: PlayRoom, target: number) {
  const { game, controls } = room
  const input: [Pad | null, Pad | null] = [null, null]
  while (game.tick < Math.min(target, LAST_TICK)) {
    for (const side of [0, 1] as const) {
      const held = controls[side]
      if (held && held.until <= game.tick) controls[side] = null
      const live = controls[side]
      if (!live) input[side] = null
      else if (live.pad.action) {
        // Resume a room persisted by an older server.
        input[side] = live.pad
        live.pad = movement(live.pad)
      } else input[side] = live.actions?.shift() ?? live.pad
    }
    stepArcade(game, input)
  }
  return game
}

function movement({ x, y, sprint }: Pad): Pad {
  return { x, y, sprint }
}

export function control(room: PlayRoom, side: Side, device: string, pad: Pad | null, held?: Pad) {
  const current = room.controls[side]
  if (pad) {
    // Fast taps and a new stick sample can all arrive within 50 ms. Keep
    // their original aim and leave the request untouched for a database retry.
    const same = current?.device === device && current.until > room.game.tick
    const actions = same ? (current.actions?.slice() ?? (current.pad.action ? [current.pad] : [])) : []
    if (pad.action && actions.length < 3) actions.push({ ...pad })
    room.controls[side] = {
      pad: movement(held ?? pad),
      ...(actions.length ? { actions } : {}),
      device,
      until: room.game.tick + 20,
    }
  } else if (current?.device === device) room.controls[side] = null
}

export function report(game: Arcade) {
  const goals = game.events
    .filter((e) => e.type === 'goal')
    .map(({ team, player, minute }) => ({ team, player, minute }))
  return { interactive: true, goals, events: game.events }
}

export function liveReport(league: League, home: string, now: number) {
  const room = league.plays?.[home]
  if (!room || !league.live) return
  return {
    ...report(advance(structuredClone(room), fieldTick(room, league.live.startsAt, now))),
    playEndsAt: room.playEndsAt,
  }
}
