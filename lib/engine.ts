import { optimizeAI, aiOffersDue, settleAIOffers } from './ai-managers'
import { SIMULATION_MS } from './fixture-clock'
import { check, GameError } from './game-error'
import { duelAction, settleDuels, cancelDepartures } from './duels'
export { GameError } from './game-error'
import {
  bestLineup,
  drawLeague,
  finishPlayedMatches,
  finishRound,
  simulateRound,
  validLineup,
} from './simulation'
import { arrange, effectiveRating, formationOf, formations, styles, validTactics } from './tactics'
import { bidDeadline, DEFAULT_BID_MINUTES, lotOf } from './auction'
import {
  marketPaused,
  stagePlan,
  canEditFormat,
  DEFAULT_DRAW_PRIZE,
  DEFAULT_WIN_PRIZE,
  effectiveClubIds,
  lockedClubIds,
  MAX_GROUP_CLUBS,
  minimumClubs,
  MAX_PRIZE,
} from './formats'
import { drawFormat } from './tournament'
import { hasManager, isOwner } from './ownership'
import { euros } from './money'
import type { Action, Club, Create, League, Manager, Offer, Player, Team, User } from './types'

export { bestLineup, validLineup, limits, standings, strength } from './simulation'

const HOUR = 3_600_000
export const ROUND_MS = SIMULATION_MS

function validIds(ids: unknown, max: number): ids is string[] {
  return (
    Array.isArray(ids) &&
    ids.length <= max &&
    ids.every((id) => typeof id === 'string') &&
    new Set(ids).size === ids.length
  )
}

function checkUser(user: User) {
  check(
    typeof user?.id === 'string' && user.id && typeof user.name === 'string' && user.name,
    'Entre na sua conta para continuar.',
    401,
  )
}

function configureClubs(league: League, ids: string[] | undefined, clubs: Club[]) {
  if (ids !== undefined) {
    const catalog = new Set(clubs.map((c) => c.id))
    check(
      validIds(ids, catalog.size) && ids.every((id) => catalog.has(id)),
      'Selecione clubes válidos, sem repetições.',
    )
    const selected = new Set(ids)
    check(
      [...lockedClubIds(league, clubs)].every((id) => selected.has(id)),
      league.status === 'lobby'
        ? 'Não é possível desmarcar um clube que já tem treinador.'
        : 'Mantenha os clubes com treinador, negociações, amistosos ou alterações no caixa ou elenco.',
      409,
    )
    league.fillAI = true
    if (selected.size === catalog.size) delete league.allowedClubIds
    else league.allowedClubIds = clubs.filter((c) => selected.has(c.id)).map((c) => c.id)
  }
  // A format change can increase the minimum even if the list was not edited.
  const minimum = minimumClubs(league.format)
  check(
    !league.allowedClubIds || league.allowedClubIds.length >= minimum,
    `Selecione pelo menos ${minimum} clubes para esse formato.`,
  )
}

function selectClub(league: League, user: Manager, clubId: string, clubs: Club[], changing = false) {
  check(league.status === 'lobby', 'As inscrições já terminaram.', 409)
  const index = user.id ? league.teams.findIndex((t) => t.manager.id === user.id) : -1
  if (changing) check(index >= 0, 'Você precisa participar do campeonato.', 403)
  else check(index < 0, 'Você já participa deste campeonato.', 409)
  registerTeam(league, user, clubId, clubs, index)
}

function registerTeam(league: League, user: Manager, clubId: string, clubs: Club[], index = -1) {
  const club = clubs.find((c) => c.id === clubId)
  check(club, 'Escolha um dos clubes disponíveis.')
  check(
    !league.allowedClubIds || league.allowedClubIds.includes(clubId),
    'Este clube não está liberado para este campeonato.',
    403,
  )
  check(!league.teams.some((t) => t.clubId === clubId), 'Este clube já tem um treinador.', 409)
  const players = club.players.map((p) => p.id)
  const occupied = new Set(league.teams.flatMap((t, i) => (index === i ? [] : t.players)))
  check(
    players.length === new Set(players).size && players.every((p) => !occupied.has(p)),
    'Há jogadores duplicados neste elenco. Atualize o catálogo.',
    409,
  )
  const lineup = bestLineup(club.players)
  check(lineup.length === 11, 'Este clube não tem jogadores suficientes para uma escalação válida.')
  const team: Team = {
    clubId,
    manager: { id: user.id, name: user.name },
    ...(!user.id && { ai: true }),
    players,
    lineup,
    style: 'balanced',
    cash: league.budget,
  }
  team.formation = formationOf(team, new Map(club.players.map((p) => [p.id, p])))
  team.lineup = arrange(club.players, team.formation, lineup)
  if (team.ai) optimizeAI(team, new Map(club.players.map((p) => [p.id, p])))
  check(team.lineup.length === 11, 'O clube não tem uma formação válida.')
  league.teams[index >= 0 ? index : league.teams.length] = team
}

// Called only at the initial draw or after a validated selection before kickoff.
// Retain each existing squad and wallet and draw again only if the set changed.
function fillEntrants(league: League, clubs: Club[]) {
  const selected = new Set(league.allowedClubIds ?? clubs.map((club) => club.id))
  const changed =
    league.teams.length !== selected.size || league.teams.some((team) => !selected.has(team.clubId))
  league.teams = league.teams.filter((team) => selected.has(team.clubId))
  const ai = { id: '', name: 'IA' }
  for (const team of league.teams) {
    selected.delete(team.clubId)
    if (!hasManager(team) && !team.ai) {
      team.manager = { ...ai }
      team.ai = true
    }
  }
  for (const id of selected) registerTeam(league, ai, id, clubs)
  return changed
}

function configureFormat(league: League, config: Create | Extract<Action, { type: 'edit' }>) {
  check(
    config.format === 'points' || config.format === 'groups',
    'Escolha fase de grupos ou pontos corridos.',
  )
  if (config.format === 'points') {
    const defaults = league.format === 'points' ? league : undefined
    const {
      winPrize = defaults?.winPrize ?? DEFAULT_WIN_PRIZE,
      drawPrize = defaults?.drawPrize ?? DEFAULT_DRAW_PRIZE,
    } = config
    check(
      Number.isSafeInteger(winPrize) &&
        Number.isSafeInteger(drawPrize) &&
        drawPrize > 0 &&
        winPrize > drawPrize &&
        winPrize <= MAX_PRIZE,
      'O empate deve pagar mais de zero e a vitória deve pagar mais que o empate, até € 1.000 mi.',
    )
    league.winPrize = winPrize
    league.drawPrize = drawPrize
  } else {
    delete league.winPrize
    delete league.drawPrize
  }
  league.format = config.format
}

function schedule(league: League, rng: () => number) {
  check(league.teams.length >= 2, 'São necessários pelo menos dois clubes.')
  if (league.format === 'groups') {
    check(
      league.teams.length >= 4 && league.teams.length <= MAX_GROUP_CLUBS,
      `A fase de grupos requer de 4 a ${MAX_GROUP_CLUBS} clubes.`,
    )
  }
  if (league.format) drawFormat(league, rng)
  else league.rounds = drawLeague(league.teams, rng)
}

export function createLeague(
  id: string,
  config: Create,
  user: User,
  clubs: Club[],
  now = Date.now(),
): League {
  checkUser(user)
  check(user.admin || user.canCreate, 'Você precisa de autorização para criar campeonatos.', 403)
  check(typeof id === 'string' && id && config?.type === 'create', 'Campeonato inválido.')
  const { budget, windowHours, bidMinutes = DEFAULT_BID_MINUTES } = config
  const name = typeof config.name === 'string' ? config.name.trim().replace(/\s+/g, ' ') : ''
  check(name.length >= 3 && name.length <= 50, 'Use de 3 a 50 caracteres no nome do campeonato.')
  check(
    Number.isSafeInteger(budget) && budget >= 1_000_000 && budget <= 1_000_000_000,
    'Escolha um orçamento de € 1 milhão a € 1 bilhão.',
  )
  check(
    Number.isSafeInteger(windowHours) && windowHours >= 1 && windowHours <= 168,
    'Escolha uma janela de 1 a 168 horas.',
  )
  check(
    Number.isSafeInteger(bidMinutes) && bidMinutes >= 1 && bidMinutes <= 15,
    'Escolha um prazo de 1 a 15 minutos para os lances.',
  )
  const league: League = {
    id,
    name,
    ownerId: user.id,
    budget,
    windowHours,
    bidMinutes,
    createdAt: now,
    status: 'lobby',
    deadline: null,
    teams: [],
    rounds: [],
    offers: [],
    version: 0,
  }
  if (config.format !== undefined) configureFormat(league, config)
  configureClubs(league, config.allowedClubIds, clubs)
  selectClub(league, user, config.clubId, clubs)
  return league
}

function open(league: League, now: number) {
  league.status = 'open'
  league.deadline = now + league.windowHours * HOUR
  delete league.live
}

function resolve(offer: Offer, status: Offer['status'], now: number) {
  offer.status = status
  offer.updatedAt = now
}

function kickOff(league: League, clubs: Club[], startsAt: number, rng: () => number, remaining: 1 | 2) {
  const round = league.rounds.find((r) => r.playedAt === undefined)
  check(round, 'Não há rodadas pendentes.', 409)
  simulateRound(league, clubs, rng)
  league.status = 'closed'
  league.deadline = startsAt + ROUND_MS
  league.live = {
    round: round.number,
    startsAt,
    endsAt: league.deadline,
    remaining: round.stage === 'final' ? 1 : remaining,
  }
}

function closeMarket(league: League, now: number) {
  league.status = 'closed'
  league.deadline = null
  for (const offer of league.offers) {
    if (offer.status === 'pending') resolve(offer, 'expired', now)
  }
}

function startGames(league: League, clubs: Club[], now: number, rng: () => number) {
  closeMarket(league, now)
  kickOff(league, clubs, now, rng, 2)
}

// Complete only the confirmed fixtures. Never redraw a frozen live score,
// skip a second leg or award the same prize on a later clock update.
function settleStage(league: League, clubs: Club[], now: number, rng: () => number) {
  const plan = league.stageEnd!
  delete league.stageEnd
  let round = league.rounds.find((r) => r.playedAt === undefined)
  while (round && round.number <= plan.last) {
    if (league.live) {
      finishPlayedMatches(league, clubs, rng)
      delete league.live
    } else simulateRound(league, clubs, rng)
    finishRound(league, now)
    check(round.playedAt !== undefined, 'Não foi possível concluir a rodada.', 409)
    round = league.rounds.find((r) => r.playedAt === undefined)
  }
  league.deadline = null
  if (league.champion) league.status = 'finished'
  else if (plan.after === 'play') kickOff(league, clubs, now, rng, 2)
  else league.status = 'closed'
}

function fullTime(league: League, clubs: Club[], now: number, rng: () => number) {
  // Older seasons already recorded both rounds before the ten-minute break.
  const current = league.live
  if (!current) return open(league, now)
  if (league.stageEnd) return settleStage(league, clubs, now, rng)
  finishPlayedMatches(league, clubs, rng)
  finishRound(league, now)
  delete league.live
  if (league.champion) {
    league.status = 'finished'
    league.deadline = null
  } else if (current.remaining === 2) {
    kickOff(league, clubs, now, rng, 1)
  } else {
    open(league, now)
  }
}

/** Catch up missed deadlines relative to their scheduled time, independent of polling frequency. */
export function tick(league: League, clubs: Club[], now = Date.now(), rng = Math.random): League {
  if (
    (league.deadline === null || league.deadline > now) &&
    (league.duelDueAt === undefined || league.duelDueAt > now) &&
    !aiOffersDue(league, now)
  )
    return league
  const copy = structuredClone(league)
  if (copy.duelDueAt !== undefined && copy.duelDueAt <= now) settleDuels(copy, now)
  settleAIOffers(copy, clubs, now, accept)
  while (copy.deadline !== null && copy.deadline <= now) {
    if (copy.status === 'open') startGames(copy, clubs, copy.deadline, rng)
    else if (copy.status === 'closed') fullTime(copy, clubs, copy.deadline, rng)
    else break
  }
  copy.version++
  return copy
}

type Catalog = Map<string, Player>
function roster(ids: string[], catalog: Catalog) {
  return ids.map((id) => {
    const player = catalog.get(id)
    check(player, 'Jogador indisponível no catálogo.', 409)
    return player
  })
}

function pending(league: League, id: string) {
  const offer = league.offers.find((o) => o.id === id)
  check(offer?.status !== 'outbid', 'Este lance já foi coberto. Confira a proposta atual.', 409)
  check(offer?.status === 'pending', 'A proposta não está mais pendente.', 409)
  return offer
}

function transfer(team: Team, outgoing: string[], incoming: string[], cost: number, catalog: Catalog): Team {
  check(cost <= team.cash, 'Saldo insuficiente para esta negociação.', 409)
  check(
    outgoing.every((p) => team.players.includes(p)),
    'Um jogador já mudou de clube.',
    409,
  )
  const players = [...team.players.filter((p) => !outgoing.includes(p)), ...incoming]
  const available = roster(players, catalog)
  const formation = formationOf(team, catalog)
  let lineup = team.lineup
  if (!validTactics(roster(lineup, catalog), formation)) {
    // Legacy lineups could store the goalkeeper anywhere.
    lineup = arrange(available, formation, team.lineup)
  } else if (lineup.some((id) => outgoing.includes(id))) {
    // Fill only vacated slots. A manager may intentionally use a player out of position.
    const proposed = arrange(available, formation, team.lineup)
    const bench = available.filter((p) => !team.lineup.includes(p.id))
    lineup = team.lineup.map((starter, slot) => {
      if (!outgoing.includes(starter)) return starter
      const role = formations[formation][slot]
      const options = bench.filter((p) => (p.position === 'GOL') === (slot === 0))
      const selected =
        options.find((p) => p.id === proposed[slot]) ??
        options.sort((a, b) => effectiveRating(b, role) - effectiveRating(a, role))[0]
      check(selected, 'A transferência deixaria um clube sem escalação válida.', 409)
      bench.splice(bench.indexOf(selected), 1)
      return selected.id
    })
  }
  check(
    validTactics(roster(lineup, catalog), formation),
    'A transferência deixaria o clube sem titulares.',
    409,
  )
  return {
    ...team,
    cash: team.cash - cost,
    players,
    lineup,
    formation,
    style: team.style ?? 'balanced',
  }
}

function exchange(league: League, offer: Offer, catalog: Catalog) {
  const from = league.teams.find((t) => t.clubId === offer.from)
  const to = league.teams.find((t) => t.clubId === offer.to)
  check(from && to && from !== to, 'Escolha outro clube do campeonato.')
  check(hasManager(from) && (hasManager(to) || to.ai), 'Este clube está sem treinador.', 409)
  const sender = transfer(from, offer.give, offer.want, offer.money, catalog)
  const recipient = transfer(to, offer.want, offer.give, -offer.money, catalog)
  return { sender, recipient }
}

function accept(league: League, offer: Offer, catalog: Catalog, now: number) {
  check(now >= bidDeadline(league, offer), 'Aguarde o fim do prazo de lances para aceitar a proposta.', 409)
  completeTransfer(league, offer, catalog, now)
}

function completeTransfer(league: League, offer: Offer, catalog: Catalog, now: number) {
  // Compute both outcomes before applying either. Recheck balances, ownership and lineups at acceptance.
  const { sender, recipient } = exchange(league, offer, catalog)
  league.teams = league.teams.map((t) =>
    t.clubId === offer.from ? sender : t.clubId === offer.to ? recipient : t,
  )
  resolve(offer, 'accepted', now)
  // Persist the audience with the transfer. A failed or retried write cannot send a second notice.
  offer.notifyClubs = league.teams
    .filter((t) => hasManager(t) && t.clubId !== offer.from && t.clubId !== offer.to)
    .map((t) => t.clubId)
  for (const other of league.offers) {
    if (other.status !== 'pending') continue
    if (![other.from, other.to].some((id) => id === offer.from || id === offer.to)) continue
    try {
      exchange(league, other, catalog)
    } catch (error) {
      if (!(error instanceof GameError)) throw error
      resolve(other, 'expired', now)
    }
  }
}

function registerBid(
  league: League,
  offer: Offer,
  reference: Offer | undefined,
  catalog: Catalog,
  now: number,
) {
  const quote = (o: Offer) => lotOf(o, (id) => catalog.get(id)?.value ?? 0)
  const lot = quote(offer)
  if (reference) {
    const target = quote(reference)
    check(
      offer.from !== target.seller && offer.from !== target.buyer,
      'Só outro clube pode cobrir o lance.',
      403,
    )
    check(
      offer.to === target.seller && lot.key === target.key,
      'A cobertura deve pedir exatamente os mesmos jogadores ao mesmo clube.',
    )
  }
  // An owner can offer the same players for sale to multiple clubs. Only a buyer can place a bid.
  if (offer.from === lot.seller) return
  const rivals = league.offers
    .filter((o) => o.status === 'pending' && o.id !== offer.parentId)
    .map((o) => ({ offer: o, lot: quote(o) }))
    .filter((entry) => entry.lot.key === lot.key)
  if (!rivals.length) return
  // Covering a lot closes every competing offer, including any manually posted sale.
  // At the exact deadline the recipient can accept, so no bidder may replace it.
  check(
    rivals.every(({ offer }) => now < bidDeadline(league, offer)),
    'O prazo de lances para estes jogadores terminou.',
    409,
  )
  const leader = rivals.reduce((a, b) => (b.lot.value > a.lot.value ? b : a))
  check(
    leader.lot.buyer !== offer.from,
    'Seu clube já participa da proposta líder. Negocie ou retire a proposta.',
    409,
  )
  check(offer.money >= 0, 'Em uma cobertura, ofereça dinheiro ou jogadores sem pedir dinheiro em troca.')
  check(
    lot.value > leader.lot.value,
    `O total em dinheiro e jogadores deve superar ${euros(leader.lot.value)}.`,
    409,
  )
  if (!offer.parentId) offer.bidId = reference?.id ?? leader.offer.id
  for (const rival of rivals) {
    resolve(rival.offer, 'outbid', now)
    rival.offer.outbidBy = offer.id
  }
}

function propose(
  league: League,
  team: Team,
  action: Extract<Action, { type: 'offer' }>,
  catalog: Catalog,
  now: number,
) {
  const { give, want, to, money, parentId, bidId } = action
  check(parentId === undefined || bidId === undefined, 'Escolha entre contraproposta ou cobertura.')
  const reference = bidId === undefined ? undefined : pending(league, bidId)
  const parent = parentId === undefined ? undefined : pending(league, parentId)
  if (parent) check(parent.to === team.clubId && parent.from === to, 'Contraproposta inválida.', 403)
  check(validIds(give, 3) && validIds(want, 3), 'Selecione até três jogadores diferentes de cada clube.')
  check(Number.isSafeInteger(money), 'Informe o valor em euros inteiros.')
  check(give.length || want.length, 'Selecione pelo menos um jogador.')
  check((give.length || money > 0) && (want.length || money < 0), 'Os dois clubes precisam receber algo.')
  const offer: Offer = {
    // An old push or confirmation must never refer to a new offer.
    id: (league.season ? 's' + league.season + '-o' : 'o') + (league.offers.length + 1),
    from: team.clubId,
    to,
    give: [...give],
    want: [...want],
    money,
    status: 'pending',
    createdAt: now,
  }
  const seller = league.teams.find((t) => t.clubId === to)
  const direct = !!seller?.ai && !hasManager(seller) && want.length > 0
  // A stale checkout must never turn into a human bid or vice versa.
  check(
    action.direct === undefined || action.direct === direct,
    'O clube mudou de treinador. Atualize a negociação.',
    409,
  )
  if (direct) {
    check(
      !give.length && !parent && !reference,
      'Os clubes da IA vendem pelo valor de mercado, sem troca ou leilão.',
    )
    const price = roster(want, catalog).reduce((total, p) => {
      check(Number.isSafeInteger(p.value) && p.value > 0, 'Valor de mercado indisponível.', 409)
      return total + p.value
    }, 0)
    check(money === price, 'O preço de compra da IA é o valor de mercado de ' + euros(price) + '.', 409)
    // A fixed-price purchase can complete until the market itself closes.
    completeTransfer(league, offer, catalog, now)
    optimizeAI(
      league.teams.find((t) => t.clubId === to)!,
      catalog,
    )
    league.offers.push(offer)
    return
  }
  check(
    league.deadline === null || bidDeadline(league, offer) < league.deadline,
    'O mercado fecha antes que a proposta possa ser aceita. Aguarde a próxima janela.',
    409,
  )
  if (parent) {
    offer.parentId = parent.id
    // The sender reverses on a counteroffer. Keep the original lot if its players did not change.
    const original = lotOf(parent, () => 0)
    if (lotOf({ ...offer, seller: original.seller }, () => 0).key === original.key)
      offer.seller = original.seller
  }
  exchange(league, offer, catalog)
  registerBid(league, offer, reference, catalog, now)
  if (parent) resolve(parent, 'countered', now)
  league.offers.push(offer)
}

/** Apply one authenticated action to a fresh copy after the server persists any due tick. */
type MembershipAction = Extract<
  Action,
  { type: 'addOwner' | 'removeOwner' | 'addParticipant' | 'removeParticipant' }
>

function manageMembership(league: League, action: MembershipAction, clubs: Club[], now: number) {
  check(league.status !== 'finished', 'O campeonato já terminou.', 409)
  if (action.type === 'addOwner' || action.type === 'addParticipant') {
    const { id, name } = action.manager ?? {}
    check(typeof id === 'string' && id.trim() && typeof name === 'string' && name.trim(), 'Conta inválida.')
    const manager = { id, name }
    if (action.type === 'addOwner') {
      check(!isOwner(league, id), 'Esta pessoa já é dona do campeonato.', 409)
      ;(league.coOwners ??= []).push(manager)
      return
    }
    check(!league.teams.some((t) => t.manager.id === id), 'Esta pessoa já participa do campeonato.', 409)
    if (league.status === 'lobby') {
      selectClub(league, manager, action.clubId, clubs)
    } else {
      const vacant = league.teams.find((t) => t.clubId === action.clubId && !hasManager(t))
      check(vacant, 'Escolha um clube sem treinador.', 409)
      vacant.manager = manager
      delete vacant.ai
    }
    if (league.removedManagerIds) league.removedManagerIds = league.removedManagerIds.filter((v) => v !== id)
    return
  }

  const id = action.userId
  check(typeof id === 'string' && id, 'Escolha uma pessoa.')
  check(id !== league.ownerId, 'Transfira a posse antes de remover o dono principal.', 403)
  if (action.type === 'removeOwner') {
    check(isOwner(league, id), 'Esta pessoa não é dona do campeonato.', 409)
  } else {
    const team = league.teams.find((t) => t.manager.id === id)
    check(team, 'Esta pessoa não participa do campeonato.', 409)
    ;(league.removedManagerIds ??= []).push(id)
    if (league.status === 'lobby') {
      league.teams = league.teams.filter((t) => t !== team)
    } else {
      // Once drawn, the slot, squad, finances and fixtures belong to the club.
      team.manager = { id: '', name: league.fillAI ? 'IA' : 'Sem treinador' }
      if (league.fillAI) team.ai = true
      for (const offer of league.offers) {
        // A successor should not inherit the previous manager's notification inbox.
        if (offer.notifyClubs?.includes(team.clubId)) {
          offer.notifyClubs = offer.notifyClubs.filter((clubId) => clubId !== team.clubId)
          if (offer.seenBy) offer.seenBy = offer.seenBy.filter((clubId) => clubId !== team.clubId)
        }
        if (offer.from !== team.clubId && offer.to !== team.clubId) continue
        if (offer.status === 'pending') resolve(offer, 'expired', now)
        if (offer.status === 'outbid' && !offer.seenBy?.includes(team.clubId)) {
          offer.seenBy = [...(offer.seenBy ?? []), team.clubId]
        }
      }
    }
  }
  league.coOwners = league.coOwners?.filter((m) => m.id !== id) ?? []
}

// The private duel rooms are not sent to other owners. Share only the fact that
// someone is on the pitch. Unaccepted invites and simulated games can be reset.
export function restartBlocked(league: League) {
  return !!(
    (league.live && league.plays && Object.keys(league.plays).length) ||
    league.duels?.some((duel) => duel.status === 'playing')
  )
}

function restartLeague(league: League, user: User, version: number, clubs: Club[]): League {
  check(isOwner(league, user.id), 'Só os donos podem reiniciar o campeonato.', 403)
  check(league.status !== 'lobby', 'O campeonato ainda não começou.', 409)
  check(version === league.version, 'O campeonato mudou. Confira antes de reiniciar.', 409)
  check(!restartBlocked(league), 'Aguarde o fim das partidas jogadas para reiniciar.', 409)

  // Keep identity, permissions and settings only. Never copy a previous season's
  // fixtures, player ownership, awards, auctions or controller state into the lobby.
  const lobby: League = {
    id: league.id,
    name: league.name,
    createdAt: league.createdAt,
    ownerId: league.ownerId,
    ...(league.coOwners && { coOwners: structuredClone(league.coOwners) }),
    ...(league.removedManagerIds && { removedManagerIds: league.removedManagerIds.slice() }),
    ...(league.format && { format: league.format }),
    ...(league.format === 'points' && { winPrize: league.winPrize, drawPrize: league.drawPrize }),
    budget: league.budget,
    windowHours: league.windowHours,
    ...(league.bidMinutes !== undefined && { bidMinutes: league.bidMinutes }),
    season: (league.season ?? 1) + 1,
    version: league.version + 1,
    // Store.replace compares both revision counters to reject racing game commands.
    ...(league.playRevision !== undefined && { playRevision: league.playRevision }),
    status: 'lobby',
    deadline: null,
    teams: [],
    rounds: [],
    offers: [],
  }
  configureClubs(lobby, effectiveClubIds(league, clubs), clubs)
  for (const team of league.teams) {
    if (hasManager(team)) registerTeam(lobby, team.manager, team.clubId, clubs)
  }
  return lobby
}

export function applyAction(
  league: League,
  action: Action,
  user: User,
  clubs: Club[],
  now = Date.now(),
  rng = Math.random,
): League {
  checkUser(user)
  check(action && typeof action.type === 'string', 'Ação inválida.')
  check(league.deadline === null || now < league.deadline, 'O prazo terminou. Atualize o campeonato.', 409)
  if (action.type === 'restart') return restartLeague(league, user, action.version, clubs)
  const next = structuredClone(league)
  next.version++
  const team = next.teams.find((t) => t.manager.id === user.id)
  const owner = isOwner(next, user.id)
  switch (action.type) {
    case 'challenge':
    case 'playAI':
    case 'acceptChallenge':
    case 'declineChallenge':
    case 'withdrawChallenge':
      check(team, 'Escolha um clube para jogar.', 403)
      duelAction(next, team, action, clubs, now, rng)
      break
    case 'addOwner':
    case 'removeOwner':
    case 'addParticipant':
    case 'removeParticipant':
      check(next.ownerId === user.id, 'Só o dono principal pode gerenciar participantes e donos.', 403)
      manageMembership(next, action, clubs, now)
      break
    case 'transfer':
      check(
        next.ownerId === user.id || user.admin,
        'Só o organizador ou um administrador pode passar a posse.',
        403,
      )
      check(next.status !== 'finished', 'O campeonato já terminou.', 409)
      check(action.userId !== next.ownerId, 'Esta pessoa já é a responsável pelo campeonato.', 409)
      check(
        action.userId && next.teams.some((candidate) => candidate.manager.id === action.userId),
        'A pessoa precisa participar do campeonato.',
        409,
      )
      next.ownerId = action.userId
      if (next.coOwners) next.coOwners = next.coOwners.filter((m) => m.id !== action.userId)
      break
    case 'join':
    case 'switch':
      check(
        !next.removedManagerIds?.includes(user.id),
        'Peça ao dono principal para adicionar você novamente.',
        403,
      )
      selectClub(next, user, action.clubId, clubs, action.type === 'switch')
      break
    case 'leave':
      check(!owner, 'O organizador pode trocar de clube antes de iniciar o campeonato.', 403)
      check(team && next.status === 'lobby', 'Só é possível sair antes do início do campeonato.', 409)
      next.teams = next.teams.filter((t) => t !== team)
      break
    case 'edit': {
      check(owner, 'Só o organizador pode editar o campeonato.', 403)
      check(canEditFormat(next), 'O formato fica definido a partir do início dos jogos.', 409)
      const previous = next.format
      configureFormat(next, action)
      configureClubs(next, action.allowedClubIds, clubs)
      if (next.status !== 'lobby') {
        const entrantsChanged = action.allowedClubIds !== undefined && fillEntrants(next, clubs)
        if (entrantsChanged || next.format !== previous) schedule(next, rng)
      }
      break
    }
    case 'start':
      check(owner, 'Só o organizador pode iniciar o campeonato.', 403)
      check(next.status === 'lobby', 'O campeonato já começou.', 409)
      if (next.fillAI) fillEntrants(next, clubs)
      schedule(next, rng)
      open(next, now)
      break
    case 'endStage': {
      check(owner, 'Só os donos podem encerrar fases.', 403)
      check(
        action.scope === 'stage' || (action.scope === 'round' && next.format === 'points'),
        'Etapa inválida.',
      )
      check(action.after === 'wait' || action.after === 'play', 'Escolha como continuar.')
      const plan = stagePlan(next, action.scope)
      check(
        plan && !next.stageEnd && action.version === league.version && action.round === plan.first,
        'A competição mudou. Confira a fase atual antes de confirmar.',
        409,
      )
      check(!plan.closing || action.after === 'wait', 'Esta é a última fase do campeonato.', 409)
      next.stageEnd = { last: plan.last, after: action.after }
      // Scheduled user games must keep both halves and the authoritative
      // score. Other simulated matches already have their outcomes stored.
      if (next.live && next.plays && Object.keys(next.plays).length) break
      closeMarket(next, now)
      settleStage(next, clubs, now, rng)
      break
    }
    case 'closeMarket':
      check(owner, 'Só o organizador pode fechar o mercado.', 403)
      check(next.status === 'open' && !next.live, 'O mercado já está fechado.', 409)
      closeMarket(next, now)
      break
    case 'close': // Older clients combine closing the market with starting the games.
    case 'startGames':
      check(owner, 'Só o organizador pode iniciar as rodadas.', 403)
      check(
        !next.live && (next.status === 'open' || (action.type === 'startGames' && marketPaused(next))),
        'Não é possível iniciar jogos agora.',
        409,
      )
      startGames(next, clubs, now, rng)
      break
    case 'reopen':
      check(owner, 'Só o organizador pode reabrir o mercado.', 403)
      check(!next.live, 'Aguarde o fim das partidas para negociar.', 409)
      check(next.status === 'closed', 'Não é possível reabrir o mercado agora.', 409)
      open(next, now)
      break
    case 'lineup': {
      check(team, 'Você precisa participar do campeonato.', 403)
      check(next.status === 'open' || next.status === 'lobby', 'As escalações estão bloqueadas.', 409)
      const ids = action.players
      check(
        validIds(ids, 11) && ids.every((id) => team.players.includes(id)),
        'Escolha jogadores do seu elenco.',
      )
      const catalog = new Map(clubs.flatMap((c) => c.players.map((p) => [p.id, p] as const)))
      const selected = roster(ids, catalog)
      const style = action.style === undefined ? (team.style ?? 'balanced') : action.style
      check(typeof style === 'string' && Object.hasOwn(styles, style), 'Estilo de jogo inválido.')
      const sameXI = ids.length === 11 && ids.every((id, i) => team.lineup[i] === id)
      let formation = action.formation === undefined && sameXI ? team.formation : action.formation
      let lineup = [...ids]
      if (formation === undefined) {
        // Legacy requests contained an unordered list of starters only.
        check(validLineup(selected), 'Escale 1 goleiro, 3–5 defensores, 2–5 meias e 1–3 atacantes.')
        formation = formationOf({ ...team, formation: undefined, lineup }, catalog)
        lineup = arrange(selected, formation, lineup)
      }
      check(typeof formation === 'string' && Object.hasOwn(formations, formation), 'Formação inválida.')
      check(validTactics(roster(lineup, catalog), formation), 'Confira as posições dos onze titulares.')
      team.lineup = lineup
      team.style = style
      team.formation = formation
      break
    }
    case 'offer':
    case 'accept':
    case 'decline':
    case 'cancel': {
      check(team, 'Você precisa participar do campeonato.', 403)
      check(next.status === 'open', 'O mercado está fechado.', 409)
      const catalog = new Map(clubs.flatMap((c) => c.players.map((p) => [p.id, p] as const)))
      if (action.type === 'offer') {
        propose(next, team, action, catalog, now)
        break
      }
      const offer = pending(next, action.offerId)
      const actor = action.type === 'cancel' ? offer.from : offer.to
      check(actor === team.clubId, 'Você não pode alterar esta proposta.', 403)
      if (action.type === 'accept') accept(next, offer, catalog, now)
      else resolve(offer, action.type === 'decline' ? 'declined' : 'cancelled', now)
      break
    }
    default:
      throw new GameError('Ação inválida.')
  }
  if (action.type === 'switch' || action.type === 'leave' || action.type === 'removeParticipant')
    cancelDepartures(next, now)
  return next
}
