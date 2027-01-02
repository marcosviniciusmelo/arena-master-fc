import { randomInt } from 'node:crypto'
import { type NextRequest, NextResponse } from 'next/server'
import { controllerId, mode, readJson, RequestError, validId } from './auth'
import { storeFor } from './db'
import { advance, elapsedTick, fieldTick, takeField, control } from './play-room'
import { movementSnapshot } from './play-timing'
import { fixtureClock, GAME_MS, takeoverEndsAt } from './fixture-clock'
import { DT_MS, type Pad } from './arcade'
import type { Club } from './types'
import data from '../data/clubs.json'

const catalog = new Map((data as Club[]).flatMap((c) => c.players.map((p) => [p.id, p] as const)))
const clubIds = new Set(data.map((c) => c.id))
const respond = (data: object, status = 200) =>
  NextResponse.json(data, { status, headers: { 'Cache-Control': 'private, no-store' } })

export function readPad(value: unknown): Pad {
  const { x, y, sprint, action, power } = (value ?? {}) as Partial<Pad>
  if (
    typeof x !== 'number' ||
    typeof y !== 'number' ||
    !Number.isFinite(x) ||
    !Number.isFinite(y) ||
    Math.abs(x) > 1 ||
    Math.abs(y) > 1 ||
    typeof sprint !== 'boolean' ||
    (action !== undefined &&
      !['pass', 'shoot', 'switch', 'tackle', 'lob', 'header', 'slide'].includes(action)) ||
    (power !== undefined && (!Number.isFinite(power) || power < 0 || power > 1))
  )
    throw new RequestError('Comando inválido.')
  const length = Math.max(1, Math.hypot(x, y))
  return {
    x: x / length,
    y: y / length,
    sprint,
    ...(action && { action }),
    ...(power !== undefined && { power }),
  }
}

export async function play(req: NextRequest) {
  try {
    const { demo, emailAuth } = mode(req)
    const { leagueId, home, round, startsAt, command, device, input, movement, compact } = await readJson(
      req,
      1600,
    )
    const watch = command === 'watch'
    if (!demo && !emailAuth) throw new RequestError('Entre para jogar.', 401)
    if (
      !validId(leagueId) ||
      !validId(home) ||
      !clubIds.has(home) ||
      typeof round !== 'number' ||
      !Number.isSafeInteger(round) ||
      typeof startsAt !== 'number' ||
      (!watch && ((command !== 'drive' && command !== 'release') || !validId(device)))
    )
      throw new RequestError('Partida inválida.')
    const pad = command === 'drive' ? readPad(input) : null
    const held = pad?.action && movement !== undefined ? readPad(movement) : undefined
    const store = await storeFor(demo)
    const user = watch ? null : await controllerId(req)
    if (!watch && !user) throw new RequestError('Entre para jogar.', 401)
    for (let attempt = 0; attempt < 6; attempt++) {
      const league = await store.forPlay(leagueId, round, home)
      const live = league?.live
      const match = league?.rounds.find((r) => r.number === round)?.matches.find((m) => m.home === home)
      const now = Date.now()
      if (
        !league ||
        !live ||
        live.round !== round ||
        startsAt !== live.startsAt ||
        now < live.startsAt ||
        now >= live.endsAt ||
        !match?.homeXI ||
        !match.awayXI
      )
        throw new RequestError('Esta partida já terminou.', 409)
      const mine = user && league.teams.find((t) => t.manager.id === user)?.clubId
      if (!watch && mine !== match.home && mine !== match.away)
        throw new RequestError('Você só pode controlar o seu clube.', 403)
      let room = league.plays?.[home]
      const clock = fixtureClock(live.startsAt, now, room?.playEndsAt)
      // Another pitch may still be active. Never reopen a finished fixture.
      if (clock.finished && !(watch && room)) throw new RequestError('Esta partida já terminou.', 409)
      if (!room) {
        if (!pad) return respond({ game: null, now })
        const end = takeoverEndsAt(live.startsAt, now)
        const startTick = elapsedTick(end - GAME_MS, now)
        room = takeField(match, catalog, randomInt(1, 2147483647), startTick, Math.floor(clock.playhead))
        room.playEndsAt = end
      }
      const tick = fieldTick(room, live.startsAt, now)
      advance(room, tick)
      if (!watch && typeof device === 'string') {
        control(room, mine === match.home ? 0 : 1, device, pad, held)
        if (!(await store.savePlay(leagueId, league.version, round, home, room))) continue
      }
      // No session identifiers, controller tokens, or future simulated events go to clients.
      // The SSE channel already carries match history. A phone needs only the most
      // recent plays for prediction, animations and the goal banner.
      const game = compact === true ? { ...room.game, events: room.game.events.slice(-3) } : room.game
      const origin = room.playEndsAt === undefined ? live.startsAt : room.playEndsAt - GAME_MS
      return respond({
        game,
        now,
        phaseMs: (now - origin) % DT_MS,
        human: room.controls.map((c) => !!c && c.until > tick),
        motion: compact === true ? movementSnapshot(room.controls, tick) : undefined,
      })
    }
    return respond({ error: 'Sincronizando controles.' }, 503)
  } catch (error) {
    if (error instanceof RequestError) return respond({ error: error.message }, error.status)
    return respond({ error: 'Conexão com a partida interrompida.' }, 503)
  }
}
