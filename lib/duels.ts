import { DT_MS, HALF_TICKS, MATCH_TICKS, substituteRunner, type Side } from './arcade'
import { advance, takeField } from './play-room'
import { arrange, formationOf } from './tactics'
import { hasManager } from './ownership'
import { check } from './game-error'
import {
  activeDuel,
  BREAK_MS,
  DUEL_PRIZES,
  INVITE_MS,
  MAX_PAUSES,
  PAUSE_MS,
  READY_MS,
  type Duel,
  type DuelAction,
  type DuelCommand,
  type DuelFrame,
  type DuelRoom,
} from './duel-types'
import type { Club, League, MatchSide, Player, Team } from './types'

const HALF_MS = HALF_TICKS * DT_MS
export const endTime = (room: DuelRoom) =>
  room.startsAt +
  MATCH_TICKS * DT_MS +
  BREAK_MS +
  room.stoppedMs +
  (room.pause ? room.pause.until - room.pause.at : 0)

function schedule(league: League) {
  let due = Infinity
  for (const duel of league.duels ?? []) {
    if (duel.status === 'pending') due = Math.min(due, duel.expiresAt)
    if (duel.status === 'playing') due = Math.min(due, endTime(league.duelRooms![duel.id]))
  }
  if (Number.isFinite(due)) league.duelDueAt = due
  else delete league.duelDueAt
}

function line(team: Team, catalog: Map<string, Player>): MatchSide {
  const formation = formationOf(team, catalog)
  const lineup = team.formation
    ? [...team.lineup]
    : arrange(
        team.lineup.map((id) => catalog.get(id)!),
        formation,
        team.lineup,
      )
  return { formation, style: team.style ?? 'balanced', lineup }
}

function begin(league: League, d: Duel, clubs: Club[], now: number, rng: () => number) {
  const home = league.teams.find((t) => t.clubId === d.home)
  let away = league.teams.find((t) => t.clubId === d.away)
  if (!away && d.ai) {
    const c = clubs.find((c) => c.id === d.away)!
    away = {
      clubId: c.id,
      manager: { id: '', name: 'IA' },
      players: c.players.map((p) => p.id),
      cash: 0,
      formation: '4-3-3',
      lineup: arrange(c.players, '4-3-3', []),
    }
  }
  check(home && away && (d.ai || hasManager(away)), 'Este adversário não está disponível.', 409)
  const catalog = new Map(clubs.flatMap((c) => c.players.map((p) => [p.id, p] as const)))
  const homeXI = line(home, catalog),
    awayXI = line(away, catalog)
  d.startsAt = now + READY_MS
  d.status = 'playing'
  const match = { home: d.home, away: d.away, homeXI, awayXI }
  const room: DuelRoom = {
    ...takeField(match, catalog, 1 + Math.floor(rng() * 2147483646), 0),
    ai: d.ai,
    startsAt: d.startsAt,
    stoppedMs: 0,
    pauses: [0, 0],
    participated: [false, false],
    bench: [
      home.players.filter((id) => !homeXI.lineup.includes(id)),
      away.players.filter((id) => !awayXI.lineup.includes(id)),
    ],
    formations: [homeXI.formation, awayXI.formation],
  }
  ;(league.duelRooms ??= {})[d.id] = room
}

export function duelAction(
  league: League,
  team: Team,
  action: DuelAction,
  clubs: Club[],
  now: number,
  rng: () => number,
) {
  const mine = team.clubId
  if (action.type === 'challenge' || action.type === 'playAI') {
    check(league.status !== 'finished', 'O campeonato terminou.', 409)
    const away = action.clubId
    const ai = action.type === 'playAI'
    check(
      away !== mine &&
        clubs.some((c) => c.id === away) &&
        (!league.allowedClubIds || league.allowedClubIds.includes(away)),
      'Escolha outro clube disponível.',
    )
    check(!activeDuel(league.duels, mine), 'Você já tem uma partida ou convite em andamento.', 409)
    if (!ai) {
      const rival = league.teams.find((t) => t.clubId === away)
      check(rival && hasManager(rival), 'O desafio precisa de outro participante deste campeonato.', 409)
      check(!activeDuel(league.duels, away), 'Este clube já está em outro desafio.', 409)
    }
    const duel: Duel = {
      id: 'd' + league.version + '-' + now,
      home: mine,
      away,
      ai,
      status: 'pending',
      expiresAt: now + INVITE_MS,
    }
    // Keep active matches and recent receipts only. Balances are persisted on the teams.
    const list = league.duels ?? []
    league.duels = [duel, ...list.filter((d, i) => i < 64 || !d.closedAt)]
    if (ai) begin(league, duel, clubs, now, rng)
  } else {
    const duel = league.duels?.find((d) => d.id === action.duelId)
    check(duel && duel.status === 'pending' && now < duel.expiresAt, 'Este convite já foi encerrado.', 409)
    const withdraw = action.type === 'withdrawChallenge'
    check((withdraw ? duel.home : duel.away) === mine, 'Este convite pertence a outro clube.', 403)
    if (action.type === 'acceptChallenge') begin(league, duel, clubs, now, rng)
    else {
      duel.status = withdraw ? 'cancelled' : 'declined'
      duel.closedAt = now
    }
  }
  schedule(league)
}

function resume(room: DuelRoom, now: number) {
  if (!room.pause) return
  room.stoppedMs += Math.min(now, room.pause.until) - room.pause.at
  delete room.pause
  room.controls = [null, null]
}

// Milliseconds come exclusively from the server. Time at halftime and during a
// shared pause is excluded exactly once, even if both clients are disconnected.
export function syncDuel(room: DuelRoom, now: number): DuelFrame {
  if (room.pause && now >= room.pause.until) resume(room, now)
  const elapsed = (room.pause?.at ?? now) - room.startsAt - room.stoppedMs
  const first = elapsed < HALF_MS
  const inBreak = !first && elapsed < HALF_MS + BREAK_MS
  const effective = first ? elapsed : Math.max(HALF_MS, elapsed - BREAK_MS)
  const target = Math.max(0, Math.min(MATCH_TICKS, Math.floor(effective / DT_MS)))
  if (room.game.tick < HALF_TICKS && target >= HALF_TICKS) {
    advance(room, HALF_TICKS)
    room.controls = [null, null]
  }
  advance(room, target)
  const pauses = room.pauses
  if (room.pause) return { phase: 'pause', pausedBy: room.pause.by, until: room.pause.until, pauses }
  if (elapsed < 0) return { phase: 'ready', until: room.startsAt, pauses }
  if (inBreak) return { phase: 'break', until: room.startsAt + room.stoppedMs + HALF_MS + BREAK_MS, pauses }
  return { phase: target >= MATCH_TICKS ? 'finished' : first ? 'first' : 'second', pauses }
}

export function substitution(
  room: DuelRoom,
  side: Side,
  cmd: DuelCommand,
  catalog: Map<string, Player>,
  now: number,
) {
  const state = syncDuel(room, now)
  if (cmd.command === 'pause') {
    check(state.phase === 'first' || state.phase === 'second', 'A partida já está parada.', 409)
    check(room.pauses[side] < MAX_PAUSES && cmd.number === room.pauses[side] + 1, 'Pausa indisponível.', 409)
    room.pauses[side]++
    room.controls = [null, null]
    room.pause = { by: side, at: now, until: now + PAUSE_MS }
    return
  }
  check(room.pause?.by === side && cmd.number === room.pauses[side], 'Você não controla esta pausa.', 409)
  if (cmd.command === 'sub') {
    const incoming = catalog.get(cmd.incoming)
    const index = room.bench[side].indexOf(cmd.incoming)
    const starter = room.game.players.find((p) => p.id === cmd.outgoing && p.side === side)
    check(starter && incoming && index >= 0, 'Escolha um titular e um reserva do seu time.')
    check(starter.depth < 0 === (incoming.position === 'GOL'), 'Troque goleiro por goleiro.')
    substituteRunner(room.game, side, cmd.outgoing, incoming, room.formations[side])
    room.bench[side].splice(index, 1)
  } else check(cmd.command === 'resume', 'Comando inválido.')
  resume(room, now)
}

export function cancelDepartures(league: League, now: number) {
  if (!league.duels) return
  const present = (id: string) => league.teams.some((t) => t.clubId === id && hasManager(t))
  for (const d of league.duels) {
    if (d.closedAt === undefined && (!present(d.home) || (!d.ai && !present(d.away)))) {
      d.status = 'cancelled'
      d.closedAt = now
      delete league.duelRooms?.[d.id]
    }
  }
  schedule(league)
}

// Called inside the league's optimistic write, together with both wallet credits.
export function settleDuels(league: League, now: number) {
  for (const d of league.duels ?? []) {
    if (d.status === 'pending' && now >= d.expiresAt) {
      d.status = 'expired'
      d.closedAt = d.expiresAt
    }
    if (d.status !== 'playing') continue
    const room = league.duelRooms![d.id]
    if (room.pause && room.pause.until <= now) resume(room, now)
    if (now < endTime(room)) continue
    syncDuel(room, now)
    d.status = 'finished'
    d.closedAt = endTime(room)
    d.score = [...room.game.score]
    d.credits = [0, 0]
    const prize = DUEL_PRIZES[d.ai ? 'ai' : 'online']
    for (const side of [0, 1] as const) {
      if ((side === 1 && d.ai) || !room.participated[side]) continue
      const team = league.teams.find((t) => t.clubId === (side ? d.away : d.home))
      if (!team) continue
      const diff = d.score[side] - d.score[side ? 0 : 1]
      d.credits[side] = diff > 0 ? prize.win : diff === 0 ? prize.draw : 0
      team.cash += d.credits[side]
    }
    delete league.duelRooms![d.id]
  }
  schedule(league)
}
