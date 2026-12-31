import type { League, Offer } from './types'

export const DEFAULT_BID_MINUTES = 2

export function bidDeadline(league: Pick<League, 'bidMinutes'>, offer: Pick<Offer, 'createdAt'>) {
  return offer.createdAt + (league.bidMinutes ?? DEFAULT_BID_MINUTES) * 60_000
}

/** Quotes are net euros received by the seller, including the market value of incoming players. */
export function lotOf(o: Offer, valueOf: (id: string) => number) {
  const selling = o.seller ? o.seller === o.from : !o.want.length
  const seller = selling ? o.from : o.to
  const buyer = selling ? o.to : o.from
  const ids = selling ? o.give : o.want
  const payment = selling ? o.want : o.give
  const value = payment.reduce((sum, id) => sum + valueOf(id), selling ? -o.money : o.money)
  return { seller, buyer, ids: [...ids], value, key: JSON.stringify([seller, ...[...ids].sort()]) }
}
