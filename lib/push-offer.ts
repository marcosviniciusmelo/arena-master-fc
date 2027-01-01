import clubs from '../data/clubs.json'
import { euros } from './money'
import { hasManager } from './ownership'
import type { League } from './types'

const clubNames = new Map(clubs.map((club) => [club.id, club.name]))
const players = new Map(clubs.flatMap((club) => club.players.map((p) => [p.id, p.shortName] as const)))

function terms(ids: string[], money: number) {
  const parts: string[] = []
  if (ids.length) {
    const first = players.get(ids[0]) || '1 jogador'
    parts.push(ids.length === 1 ? first : `${first} e mais ${ids.length - 1}`)
  }
  if (money > 0) parts.push(euros(money))
  return parts.join(' + ')
}

export function offerPush(league: League, offerId: string, now = Date.now()) {
  if (league.status !== 'open' || league.live || league.deadline === null || league.deadline <= now) return
  const offer = league.offers.find((item) => item.id === offerId)
  if (!offer || offer.status !== 'pending' || !Number.isSafeInteger(offer.money)) return

  const sender = league.teams.find((team) => team.clubId === offer.from)
  const recipient = league.teams.find((team) => team.clubId === offer.to)
  if (!sender || !recipient || !hasManager(sender) || !hasManager(recipient)) return
  if (sender.manager.id === recipient.manager.id) return

  const from = clubNames.get(offer.from)
  const to = clubNames.get(offer.to)
  const give = terms(offer.give, offer.money)
  const want = terms(offer.want, -offer.money)
  if (!from || !to || !give || !want) return

  const kind = offer.parentId ? 'Contraproposta' : offer.bidId ? 'Novo lance' : 'Nova oferta'
  return {
    userId: recipient.manager.id,
    ttl: Math.min(3600, Math.floor((league.deadline - now) / 1000)),
    payload: {
      title: `${kind} para ${to}`,
      body: `${from} oferece ${give} por ${want} · ${league.name}`,
      leagueId: league.id,
      offerId: offer.id,
    },
  }
}
