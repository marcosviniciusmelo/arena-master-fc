import { canEditFormat, lockedClubIds } from './formats'
import { isOwner } from './ownership'
import { involved } from './duel-types'
import { randomUUID, timingSafeEqual } from 'node:crypto'
import { type NextRequest, NextResponse } from 'next/server'
import clubData from '../data/clubs.json'
import type { Action, Club, League, Offer, RequestAction, Round, State, User } from './types'
import { applyAction, createLeague, GameError, restartBlocked, tick, ROUND_MS } from './engine'
import { offerPush } from './push-offer'
import { receivesDealNotice } from './deal-notices'
import { advance, fieldTick, liveReport } from './play-room'
import { standings } from './simulation'
import {
  adminEmails,
  accountByEmail,
  currentUser,
  demoProfile,
  mode,
  personas,
  RequestError,
  normalizedEmail,
  readJson,
  setLoginCookie,
  signOut,
  validId,
} from './auth'
import { storeFor, type Store } from './db'

const clubs = clubData as Club[]
const showcaseId = 'campeoes'
const hour = 3_600_000
const conflict = () => new RequestError('O campeonato foi atualizado. Confira e tente de novo.', 409)
const json = (data: unknown, status = 200) =>
  NextResponse.json(data, { status, headers: { 'Cache-Control': 'private, no-store' } })

function failure(error: unknown) {
  if (error instanceof RequestError || error instanceof GameError) {
    return json({ error: error.message }, error.status)
  }
  // Database errors may include confidential connection details.
  console.error('Falha ao processar o campeonato:', error instanceof Error ? error.name : 'erro interno')
  return json({ error: 'Serviço indisponível. Verifique o MongoDB e tente novamente.' }, 503)
}

export function showcase(now = Date.now()) {
  const ids = ['real-madrid', 'barcelona', 'man-city', 'liverpool', 'arsenal', 'bayern', 'psg', 'inter']
  const managers = personas.map((p) => demoProfile(p.id)!)
  const owner = managers[0]
  const start = now - 57 * hour - 2 * ROUND_MS
  const draft = createLeague(
    showcaseId,
    {
      type: 'create',
      name: 'Liga dos Campeões',
      budget: 150_000_000,
      windowHours: 48,
      clubId: ids[0],
    },
    owner,
    clubs,
    start,
  )
  let lobby = draft
  for (let i = 1; i < ids.length; i++) {
    lobby = applyAction(lobby, { type: 'join', clubId: ids[i] }, managers[i], clubs, start + i)
  }
  // Fixed exhibition draw. Live games always use the engine's own RNG.
  let seed = 42
  const rng = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
  const started = applyAction(lobby, { type: 'start' }, owner, clubs, start + hour, rng)
  let open: League
  for (let i = 0; ; i++) {
    open = tick(started, clubs, now - 8 * hour, rng)
    if (
      standings(open)
        .slice(0, 3)
        .some((r) => r.clubId === ids[0]) ||
      i >= 15
    )
      break
  }
  const madrid = clubs.find((c) => c.id === ids[0])!
  const target =
    madrid.players
      .filter((p) => p.position === 'MEI' && p.value >= 1_000_000 && p.value <= 100_000_000)
      .sort((a, b) => b.value - a.value)[0] || madrid.players[0]
  return applyAction(
    open,
    {
      type: 'offer',
      to: madrid.id,
      give: [],
      want: [target.id],
      money: Math.min(140_000_000, Math.round(target.value / 1_000_000 + 5) * 1_000_000),
    },
    managers[2],
    clubs,
    now,
    rng,
  )
}

// Publish league fixtures and the return leg of an announced tie, never the next draw.
function announced(round: Round, pending?: Round) {
  if (!pending || round.number <= pending.number) return true
  if (round.stage !== pending.stage) return false
  if (pending.stage === 'league') return true
  return (
    pending.stage === 'knockout' &&
    round.number === pending.number + 1 &&
    pending.matches.length === round.matches.length &&
    round.matches.every((m) =>
      pending.matches.some((first) => first.home === m.away && first.away === m.home),
    )
  )
}

function receivesAlert(offer: Offer, clubId: string) {
  if (offer.status === 'outbid') return offer.from === clubId || offer.to === clubId
  return receivesDealNotice(offer, clubId)
}

// The deal itself is public. Neither its delivery list nor other readers' receipts are.
function visibleOffer(offer: Offer, clubId?: string | null): Offer {
  const { notifyClubs, seenBy, ...details } = offer
  const visible: Offer = details
  if (clubId && receivesAlert(offer, clubId)) {
    if (notifyClubs) visible.notifyClubs = [clubId]
    if (seenBy?.includes(clubId)) visible.seenBy = [clubId]
  }
  return visible
}

/** Shared projection for every HTTP and streaming client, including the organizer. */
export function visibleLeague(league: League, user: User | null, now = Date.now()): League {
  const club = user && league.teams.find((t) => t.manager.id === user.id)?.clubId
  const live = league.live
  const minute = live ? Math.min(90, Math.floor(((now - live.startsAt) * 90) / ROUND_MS)) : 0
  const occurred = (event: { minute: number }) => event.minute > 0 && event.minute <= minute
  const pending = league.rounds.find((r) => r.playedAt === undefined || r.playedAt > now)
  const safe: League = {
    ...league,
    coOwners: league.coOwners?.map(({ id, name }) => ({ id, name })),
    offers: league.offers.map((offer) => visibleOffer(offer, club)),
    // Negotiations are public. A manager's account fields never belong to a league response.
    teams: league.teams.map(({ manager, ...team }) => ({
      ...team,
      manager: { id: manager.id, name: manager.name },
    })),
    rounds: league.rounds
      .filter((r) => announced(r, pending))
      .map((round) => {
        if (round.playedAt !== undefined && round.playedAt <= now) return round
        // Use an allowlist: new fields added to the simulator must not leak future results.
        const playing = live?.round === round.number && now >= live.startsAt
        return {
          number: round.number,
          label: round.label,
          stage: round.stage,
          matches: round.matches.map(({ home, away, homeXI, awayXI, goals, events }) =>
            playing
              ? {
                  home,
                  away,
                  homeXI,
                  awayXI,
                  goals: goals?.filter(occurred) ?? [],
                  events: events?.filter(occurred) ?? [],
                  ...liveReport(league, home, now),
                }
              : { home, away },
          ),
        }
      }),
  }
  if (league.status !== 'lobby' && isOwner(league, user?.id) && canEditFormat(league))
    safe.lockedClubIds = [...lockedClubIds(league, clubs)]
  else delete safe.lockedClubIds
  if (isOwner(league, user?.id) && restartBlocked(league)) safe.restartBlocked = true
  else delete safe.restartBlocked
  delete safe.duelRooms
  delete safe.duelDueAt
  if (league.duels) safe.duels = club ? league.duels.filter((d) => involved(d, club)) : []
  delete safe.plays
  delete safe.playRevision
  delete safe.removedManagerIds
  if (user && league.removedManagerIds?.includes(user.id)) safe.joinBlocked = true
  else delete safe.joinBlocked
  if (pending) delete safe.champion
  return safe
}

let preview: League | undefined
function spectator(): State {
  const serverNow = Date.now()
  preview = preview ? tick(preview, clubs, serverNow) : showcase(serverNow)
  const { id, name, status, teams } = preview
  return {
    demo: false,
    emailAuth: false,
    user: null,
    serverNow,
    league: visibleLeague(preview, null, serverNow),
    leagues: [{ id, name, status, count: teams.length, joined: false }],
  }
}

// Tick independently of the command that triggered this call. Even if an
// offer arrives one second too late, the simulation must remain persisted.
type LeagueStore = Pick<Store, 'get' | 'replace'> & Partial<Pick<Store, 'savePlay'>>

export async function refresh(store: LeagueStore, id: string, now?: number) {
  for (let attempt = 0; attempt < 5; attempt++) {
    const current = await store.get(id)
    if (!current) throw new RequestError('Campeonato não encontrado.', 404)
    const next = tick(current, clubs, now ?? Date.now())
    if (next === current) {
      // Save an idle CPU game every few seconds while it has spectators. Resuming a
      // live broadcast then requires only a few steps, not the whole match.
      if (current.live && current.plays && store.savePlay) {
        for (const [home, room] of Object.entries(current.plays)) {
          const target = fieldTick(room, current.live.startsAt, now ?? Date.now())
          if (target - room.game.tick < 100) continue
          const updated = structuredClone(room)
          advance(updated, target)
          if (await store.savePlay(id, current.version, current.live.round, home, updated)) {
            current.plays[home] = { ...updated, revision: room.revision + 1 }
            current.playRevision = (current.playRevision ?? 0) + 1
          }
        }
      }
      return current
    }
    if (await store.replace(current.version, next)) return next
  }
  throw conflict()
}

export async function readAlerts(store: LeagueStore, id: string, user: User, offerIds: unknown) {
  if (!Array.isArray(offerIds) || !offerIds.length || !offerIds.every(validId)) {
    throw new RequestError('Selecione os avisos que deseja marcar como lidos.')
  }
  // Retry against the latest document but keep the exact set the user actually saw.
  const requested = new Set(offerIds)
  for (let attempt = 0; attempt < 5; attempt++) {
    const current = await refresh(store, id)
    const club = current.teams.find((t) => t.manager.id === user.id)?.clubId
    const selected = current.offers.filter((o) => requested.has(o.id))
    if (!club) throw new RequestError('Você só pode marcar os avisos do seu clube.', 403)
    if (selected.length !== requested.size) throw new RequestError('Proposta não encontrada.', 404)
    if (selected.some((o) => o.status !== 'outbid' && o.status !== 'accepted')) {
      throw new RequestError('Esta proposta não tem um aviso de leitura.', 409)
    }
    if (selected.some((o) => !receivesAlert(o, club))) {
      throw new RequestError('Você só pode marcar os avisos do seu clube.', 403)
    }
    const unread = new Set(selected.filter((o) => !o.seenBy?.includes(club)).map((o) => o.id))
    if (!unread.size) return current
    const next: League = {
      ...current,
      version: current.version + 1,
      offers: current.offers.map((o) =>
        unread.has(o.id) ? { ...o, seenBy: [...(o.seenBy ?? []), club] } : o,
      ),
    }
    if (await store.replace(current.version, next)) return next
  }
  throw conflict()
}

type Command = (RequestAction | { type: 'demo'; userId: string } | { type: 'logout' }) & { leagueId?: string }

async function readCommand(req: NextRequest): Promise<Command> {
  const body = await readJson(req)
  if (typeof body.type !== 'string') throw new RequestError('Pedido inválido.')
  return body as Command
}

// Account details in a client command are never trusted. Only resolve registered
// accounts after checking authority against the version we are about to replace.
async function resolveAction(
  body: Exclude<RequestAction, { type: 'create' | 'grant' | 'revoke' | 'readAlerts' }>,
  current: League,
  user: User,
  auth: ReturnType<typeof mode>,
): Promise<Action> {
  if (body.type !== 'transfer' && body.type !== 'addParticipant' && body.type !== 'addOwner') return body
  if (current.ownerId !== user.id && !(body.type === 'transfer' && user.admin)) {
    throw new RequestError('Só o dono principal pode gerenciar os acessos.', 403)
  }
  let manager
  if (body.type !== 'addParticipant' && 'userId' in body) {
    if (!body.userId) throw new RequestError('Escolha um participante.')
    manager = current.teams.find((t) => t.manager.id === body.userId)?.manager
    if (!manager) throw new RequestError('Escolha um participante deste campeonato.', 409)
  } else {
    const email = normalizedEmail(body.email)
    manager = auth.demo
      ? personas.find((p) => p.id.slice(5) + '@demo.local' === email)
      : await accountByEmail(email, auth.scope)
    if (!manager) throw new RequestError('Não encontramos uma conta cadastrada com este e-mail.', 404)
  }
  if (body.type === 'transfer') return { type: 'transfer', userId: manager.id }
  if (body.type === 'addOwner') return { type: 'addOwner', manager }
  return { type: 'addParticipant', manager, clubId: body.clubId }
}

export async function game(
  req: NextRequest,
  notify?: (notice: NonNullable<ReturnType<typeof offerPush>>, auth: ReturnType<typeof mode>) => void,
) {
  try {
    const auth = mode(req)
    const { emailAuth, demo, mailtrap } = auth
    const body = req.method === 'POST' ? await readCommand(req) : undefined
    if (!emailAuth && !demo) {
      if (body) throw new RequestError('Configure o acesso por e-mail para participar.', 403)
      return json(spectator())
    }
    let id = body?.leagueId ?? req.nextUrl.searchParams.get('leagueId')
    if (id && !validId(id)) throw new RequestError('Código de campeonato inválido.')
    const store = await storeFor(demo)
    if (demo && !(await store.get(showcaseId))) await store.add(showcase())
    let user = await currentUser(req, store)
    let league: League | null = null
    if (body?.type === 'logout') {
      await signOut(req)
      user = null
    } else if (body?.type === 'demo') {
      if (!demo) throw new RequestError('Demonstração desativada.', 403)
      user = demoProfile(body.userId)
      if (!user) throw new RequestError('Perfil inválido.')
      if (!user.admin) user.canCreate = await store.mayCreate(user.email)
    } else if (body) {
      if (!user) throw new RequestError('Entre para continuar.', 401)
      if (body.type === 'grant' || body.type === 'revoke') {
        if (!user.admin) throw new RequestError('Apenas para administradores.', 403)
        const email = normalizedEmail(body.email)
        if (email === user.email || (!demo && adminEmails().includes(email))) {
          throw new RequestError('Administradores já têm permissão permanente.')
        }
        await store.setCreator(email, body.type === 'grant')
      } else if (body.type === 'create') {
        if (!user.canCreate) throw new RequestError('Você precisa de permissão para criar campeonatos.', 403)
        league = createLeague(randomUUID(), body, user, clubs)
        if (!(await store.add(league))) throw conflict()
        id = league.id
      } else if (body.type === 'readAlerts') {
        if (!id) throw new RequestError('Escolha o campeonato.')
        league = await readAlerts(store, id, user, body.offerIds)
      } else {
        if (!id) throw new RequestError('Escolha o campeonato.')
        const current = await refresh(store, id)
        const action = await resolveAction(body, current, user, auth)
        league = applyAction(current, action, user, clubs)
        if (!(await store.replace(current.version, league))) throw conflict()
        if (notify && action.type === 'offer' && !demo) {
          // Only the successful writer schedules a push. Delivery must never undo a saved bid.
          try {
            const notice = offerPush(league, league.offers.at(-1)!.id)
            if (notice) notify(notice, auth)
          } catch {
            console.error('Não foi possível agendar o aviso da oferta.')
          }
        }
      }
    }
    if (!league && id) league = await refresh(store, id)
    const leagues = await store.list(user?.id)
    if (!league) {
      const selected = leagues.find((l) => l.joined) ?? leagues[0]
      if (selected) {
        league = await refresh(store, selected.id)
        selected.status = league.status
      }
    }
    const creators = user?.admin ? await store.creators() : undefined
    let serverNow = Date.now()
    if (league && league.deadline !== null && league.deadline <= serverNow) {
      // A deadline can pass while the other parts of this response are being read.
      league = await refresh(store, league.id)
      serverNow = Date.now()
      const summary = leagues.find((l) => l.id === league?.id)
      if (summary) summary.status = league.status
    }
    const state: State = {
      user,
      demo,
      emailAuth,
      mailtrap: (emailAuth && mailtrap && !user) || undefined,
      serverNow,
      leagues,
      league: league && visibleLeague(league, user, serverNow),
      personas: demo ? personas : undefined,
      creators,
    }
    const res = json(state)
    if (body?.type === 'demo' || body?.type === 'logout') setLoginCookie(req, res, user?.id || null)
    return res
  } catch (error) {
    return failure(error)
  }
}

export async function cron(req: NextRequest) {
  try {
    const secret = process.env.CRON_SECRET
    const auth = Buffer.from(req.headers.get('authorization') || '')
    const expected = Buffer.from('Bearer ' + secret)
    if (!secret || auth.length !== expected.length || !timingSafeEqual(auth, expected)) {
      throw new RequestError('Credencial inválida.', 401)
    }
    const { demo, emailAuth } = mode(req)
    if (!demo && !emailAuth) return json({ processed: 0 })
    const store = await storeFor(demo)
    const ids = await store.due(Date.now())
    for (const id of ids) await refresh(store, id)
    return json({ processed: ids.length })
  } catch (error) {
    return failure(error)
  }
}
