import { type NextRequest, NextResponse } from 'next/server'
import { controllerId, mode, readJson, RequestError, validId } from './auth'
import { storeFor } from './db'
import { DT_MS } from './arcade'
import { BREAK_MS } from './duel-types'
import { control } from './play-room'
import { movementSnapshot } from './play-timing'
import { readPad } from './play-server'
import { GameError } from './game-error'
import { endTime, substitution, syncDuel } from './duels'
import { refresh } from './server'
import type { DuelCommand } from './duel-types'
import type { Club } from './types'
import data from '../data/clubs.json'

const catalog = new Map((data as Club[]).flatMap((c) => c.players.map((p) => [p.id, p] as const)))
const respond = (data: object, status = 200) =>
  NextResponse.json(data, { status, headers: { 'Cache-Control': 'private, no-store' } })

export async function duel(req: NextRequest) {
  try {
    const { demo, emailAuth } = mode(req)
    if (!demo && !emailAuth) throw new RequestError('Entre para jogar.', 401)
    const body = await readJson(req, 1600)
    const { leagueId, duelId, command, device } = body
    if (
      !validId(leagueId) ||
      !validId(duelId) ||
      !/^d\d+-\d+$/.test(duelId) ||
      !validId(device) ||
      !['drive', 'release', 'pause', 'sub', 'resume', 'watch'].includes(String(command)) ||
      typeof command !== 'string'
    )
      throw new RequestError('Partida inválida.')
    const store = await storeFor(demo)
    const user = await controllerId(req)
    if (!user) throw new RequestError('Entre para jogar.', 401)
    const pad = command === 'drive' ? readPad(body.input) : null
    const held = pad?.action && body.movement !== undefined ? readPad(body.movement) : undefined
    for (let attempt = 0; attempt < 7; attempt++) {
      const league = await store.forDuel(leagueId, duelId)
      const room = league?.duelRooms?.[duelId]
      if (!league || !room) throw new RequestError('Este jogo já foi encerrado.', 410)
      const mine = league.teams.find((t) => t.manager.id === user)?.clubId
      const side = mine === room.game.teams[0] ? 0 : mine === room.game.teams[1] && !room.ai ? 1 : null
      if (side === null) throw new RequestError('Você não participa desta partida.', 403)
      const now = Date.now()
      let state = syncDuel(room, now)
      if (state.phase === 'finished') {
        await refresh(store, leagueId)
      } else {
        let write = false
        if (command === 'sub' || command === 'resume' || command === 'pause') {
          substitution(room, side, body as DuelCommand, catalog, now)
          state = syncDuel(room, now)
          write = true
        } else if (command === 'release' || (pad && (state.phase === 'first' || state.phase === 'second'))) {
          if (pad && (pad.x || pad.y || pad.action || pad.sprint)) room.participated[side] = true
          control(room, side, device, pad, held)
          write = true
        }
        if (write && !(await store.saveDuel(leagueId, duelId, league.version, room, endTime(room)))) continue
      }
      if (state.pausedBy === side) {
        state.bench = room.bench[side]
        state.starters = room.game.players.filter((p) => p.side === side).map((p) => p.id)
      }
      return respond({
        game: { ...room.game, events: room.game.events.slice(-3) },
        now,
        duel: state,
        phaseMs:
          state.phase === 'first' || state.phase === 'second'
            ? (now - room.startsAt - room.stoppedMs - (state.phase === 'second' ? BREAK_MS : 0)) % DT_MS
            : 0,
        human: room.controls.map((c) => !!c && c.until > room.game.tick),
        motion: body.compact === true ? movementSnapshot(room.controls, room.game.tick) : undefined,
      })
    }
    return respond({ error: 'Sincronizando jogo.' }, 503)
  } catch (err) {
    if (err instanceof RequestError || err instanceof GameError)
      return respond({ error: err.message }, err.status)
    return respond({ error: 'Conexão interrompida.' }, 503)
  }
}
