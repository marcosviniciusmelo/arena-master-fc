import type { Offer } from './types'

export function receivesDealNotice(offer: Offer, clubId: string) {
  return (
    offer.status === 'accepted' &&
    offer.from !== clubId &&
    offer.to !== clubId &&
    !!offer.notifyClubs?.includes(clubId)
  )
}

export function dealNotices(offers: Offer[], clubId: string) {
  return offers
    .filter((offer) => receivesDealNotice(offer, clubId))
    .sort((a, b) => (b.updatedAt ?? b.createdAt) - (a.updatedAt ?? a.createdAt))
    .map((offer) => ({ offer, unread: !offer.seenBy?.includes(clubId) }))
}
