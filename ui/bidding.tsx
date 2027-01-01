'use client'
import { PushSettings } from './push-settings'
import { dealNotices } from '@/lib/deal-notices'
import { hasManager } from '@/lib/ownership'
import { useEffect, useState } from 'react'
import { Timer, CheckCircle2, Gavel, ChevronRight, Bell, ArrowLeftRight } from 'lucide-react'
import { bidDeadline, DEFAULT_BID_MINUTES, lotOf } from '@/lib/auction'
import type { Offer } from '@/lib/types'
import { useGame, players, club, euros, ClubLink, Crest, BadgePortrait } from './common'

export const lot = (o: Offer) => lotOf(o, (id) => players[id].value)
export function leading(offers: Offer[]) {
  const leaders = new Map<string, Offer>()
  for (const offer of offers) {
    if (offer.status !== 'pending') continue
    const { key, value } = lot(offer)
    const prior = leaders.get(key)
    if (!prior || lot(prior).value < value) leaders.set(key, offer)
  }
  return leaders
}

// The visible clock and action buttons share server time. Only the digits update every second.
function useBefore(until: number, offset: number) {
  const [, tick] = useState(0)
  const before = until > Date.now() + offset
  useEffect(() => {
    if (!before) return
    const update = () => tick((n) => n + 1)
    let timer: number
    const check = () => {
      const delay = until - Date.now() - offset
      if (delay > 0) timer = window.setTimeout(check, Math.ceil(delay) + 1)
      else update()
    }
    check()
    document.addEventListener('visibilitychange', update)
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener('visibilitychange', update)
    }
  }, [until, offset, before])
  return before
}

export function useBidding(offer?: Offer) {
  const { league, mine, offset } = useGame()
  const minutes = league?.bidMinutes ?? DEFAULT_BID_MINUTES
  const available =
    !offer ||
    (offer.status === 'pending' &&
      [offer.from, offer.to].every((id) => league.teams.some((t) => t.clubId === id && hasManager(t))))
  const close = available ? (league?.deadline ?? 0) : 0
  const duration = minutes * 60000
  const until = offer?.status === 'pending' ? bidDeadline(league, offer) : 0
  const canSend = useBefore(close ? close - duration : 0, offset) && league?.status === 'open'
  const waiting = useBefore(until, offset)
  const marketOpen = useBefore(close, offset) && league?.status === 'open'
  return {
    minutes,
    waiting,
    available,
    canSend,
    canPropose: canSend && !!mine && league.teams.some((t) => t.clubId !== mine.clubId && hasManager(t)),
    canCover: waiting && canSend,
    canAccept: !!until && !waiting && marketOpen,
  }
}

export function BidClock({
  offer,
  label,
  compact = false,
}: {
  offer: Offer
  label?: string
  compact?: boolean
}) {
  const { league, offset, mine } = useGame()
  const end = bidDeadline(league, offer)
  const [, tick] = useState(0)
  const ms = Math.max(0, end - Date.now() - offset)
  const seconds = Math.ceil(ms / 1000)
  useEffect(() => {
    if (offer.status !== 'pending') return
    let timer: number | undefined
    function sync() {
      window.clearTimeout(timer)
      tick((v) => v + 1)
      const left = end - Date.now() - offset
      if (left > 0 && !document.hidden) timer = window.setTimeout(sync, ((Math.ceil(left) - 1) % 1000) + 2)
    }
    sync()
    document.addEventListener('visibilitychange', sync)
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener('visibilitychange', sync)
    }
  }, [end, offset, offer.status])
  if (offer.status !== 'pending') return null
  const recipient = mine?.clubId === offer.to
  const time = [Math.floor(seconds / 60), seconds % 60].map((n) => String(n).padStart(2, '0')).join(':')
  return (
    <div
      className={'bid-clock' + (compact ? ' compact' : '')}
      data-phase={seconds ? (seconds <= 15 ? 'last' : 'open') : 'ready'}
    >
      {seconds ? (
        <>
          <Timer size={16} aria-hidden="true" />
          <span>{label ?? (recipient ? 'Aceite liberado em' : 'Tempo para cobrir')}</span>
          <strong role="timer">{time}</strong>
          {!compact && (
            <i
              aria-hidden="true"
              style={{ width: Math.min(100, (100 * ms) / (end - offer.createdAt)) + '%' }}
            />
          )}
        </>
      ) : (
        <>
          <CheckCircle2 size={16} aria-hidden="true" />
          <span>{recipient ? 'Aceite liberado' : 'Lances encerrados'}</span>
        </>
      )}
    </div>
  )
}

export function outbidNotices(offers: Offer[], id: string) {
  // Include legacy bids whose superseding offer only held a backlink.
  const byId = new Map(offers.map((o) => [o.id, o]))
  const byPrevious = new Map(offers.filter((o) => o.bidId).map((o) => [o.bidId, o]))
  return offers
    .filter((o) => o.status === 'outbid' && (o.from === id || lot(o).buyer === id))
    .sort((a, b) => (b.updatedAt ?? b.createdAt) - (a.updatedAt ?? a.createdAt))
    .map((o) => ({
      offer: o,
      unread: !o.seenBy?.includes(id),
      replacement: byId.get(o.outbidBy ?? '') ?? byPrevious.get(o.id),
    }))
}

export function marketNotices(offers: Offer[], clubId: string) {
  return [
    ...outbidNotices(offers, clubId).map((a) => ({ ...a, kind: 'bid' as const })),
    ...dealNotices(offers, clubId).map((a) => ({ ...a, kind: 'deal' as const })),
  ].sort((a, b) => (b.offer.updatedAt ?? b.offer.createdAt) - (a.offer.updatedAt ?? a.offer.createdAt))
}

function NoticeTime({ offer }: { offer: Offer }) {
  const date = new Date(offer.updatedAt ?? offer.createdAt)
  return (
    <time dateTime={date.toISOString()}>
      {date.toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}
    </time>
  )
}

function Received({ id, ids, cash }: { id: string; ids: string[]; cash: number }) {
  const { show } = useGame()
  return (
    <div className="deal-received">
      <div className="row">
        <ClubLink id={id} className="row">
          <Crest id={id} size={25} />
          {club[id].name}
        </ClubLink>
        <small>recebe</small>
      </div>
      <div className="row wrap">
        {ids.map((pid) => (
          <button type="button" key={pid} className="row" onClick={() => show({ kind: 'player', id: pid })}>
            <BadgePortrait p={players[pid]} clubId={id} link />
            {players[pid].shortName}
          </button>
        ))}
        {cash > 0 && (
          <b className="lime">
            {ids.length > 0 && '+ '}
            {euros(cash)}
          </b>
        )}
      </div>
    </div>
  )
}

function DealEntry({ offer, unread }: ReturnType<typeof dealNotices>[number]) {
  return (
    <article className="bid-notice deal-notice" data-read={!unread}>
      <div className="row between">
        <strong className="row">
          <ArrowLeftRight size={16} /> Transferência concluída
        </strong>
        <NoticeTime offer={offer} />
      </div>
      <Received id={offer.from} ids={offer.want} cash={-offer.money} />
      <Received id={offer.to} ids={offer.give} cash={offer.money} />
    </article>
  )
}

function OutbidEntry({
  offer,
  replacement,
  unread,
  current,
}: ReturnType<typeof outbidNotices>[number] & { current?: Offer }) {
  const { show, mine, go } = useGame()
  const { canCover, canSend } = useBidding(current)
  const { ids, seller, value } = lot(offer)
  const replacementValue = replacement && lot(replacement).value
  const retry = canCover && mine && current && ![current.from, current.to].includes(mine.clubId)
  return (
    <article className="bid-notice" data-read={!unread}>
      <div className="row between">
        <strong className="row">
          <Gavel size={16} /> Oferta superada
        </strong>
        <NoticeTime offer={offer} />
      </div>
      <div className="row">
        <span className="offer-faces">
          {ids.map((id) => (
            <BadgePortrait key={id} p={players[id]} clubId={seller} link />
          ))}
        </span>
        <div className="grow">
          <b>{ids.map((id) => players[id].shortName).join(', ')}</b>
          <small>Sua oferta · {euros(value)}</small>
        </div>
      </div>
      {replacement && (
        <div className="row between">
          <ClubLink id={replacement.from} className="row">
            <Crest id={replacement.from} size={23} />
            {club[replacement.from].name}
          </ClubLink>
          <b className="lime">{euros(replacementValue!)}</b>
        </div>
      )}
      {retry && current ? (
        <>
          <BidClock offer={current} compact />
          <button className="primary full" onClick={() => show({ kind: 'offer', bid: current })}>
            Cobrir oferta{current.id !== replacement?.id ? ' · ' + euros(lot(current).value) : ''}{' '}
            <ChevronRight size={16} />
          </button>
        </>
      ) : (
        <button className="text-btn" onClick={() => go('market', 'offers')}>
          {current && canSend && current.from === mine?.clubId ? 'Ver sua proposta' : 'Ver propostas'}{' '}
          <ChevronRight size={15} />
        </button>
      )}
    </article>
  )
}

// Opening the bell only acknowledges news. Offers stay actionable until resolved.
export function OfferReminder() {
  const { mine, league, show, toast } = useGame()
  const pending = league.offers.filter((o) => o.status === 'pending' && o.to === mine?.clubId)
  const first = pending[0]
  if (!first || league.status !== 'open') return null
  const count = pending.length
  const ids = first.want.length ? first.want : first.give
  const firstPlayer = players[ids[0]]
  const codes = [...new Set(pending.map((o) => club[o.from].code))]
  const text =
    count === 1
      ? club[first.from].code +
        ' · ' +
        firstPlayer.shortName +
        (ids.length > 1 ? ' + ' + (ids.length - 1) : '') +
        (first.money ? ' · ' + euros(Math.abs(first.money)) : '')
      : codes.length === 1
        ? club[first.from].name
        : codes.join(' · ')
  return (
    <section className="offer-reminder" aria-label="Propostas pendentes" key={first.id}>
      <ClubLink id={first.from} className="reminder-face">
        {count === 1 ? (
          <BadgePortrait p={firstPlayer} clubId={first.from} />
        ) : (
          <Crest id={first.from} size={36} />
        )}
      </ClubLink>
      <button
        className="reminder-open"
        onClick={() => {
          toast('')
          show({ kind: 'inbox' })
        }}
      >
        <span className="grow">
          <strong aria-live="polite">
            {count === 1 ? 'Proposta recebida' : count + ' propostas recebidas'}
          </strong>
          <small>{text}</small>
        </span>
        {count === 1 && <BidClock offer={first} label="Aceite em" compact />}
        <span className="reminder-cta">
          Responder <ChevronRight size={15} />
        </span>
      </button>
    </section>
  )
}

export function Notifications() {
  const { mine, league, incoming, show, act, busy } = useGame()
  if (!mine) return <p>Você não comanda mais um clube nesta liga.</p>
  const alerts = marketNotices(league.offers, mine.clubId)
  const unread = alerts.filter((a) => a.unread)
  const leaders = leading(league.offers)
  return (
    <>
      {incoming > 0 && (
        <button className="row between full alert-received" onClick={() => show({ kind: 'inbox' })}>
          <Bell size={18} />
          <span className="grow">
            {incoming} {incoming === 1 ? 'proposta para responder' : 'propostas para responder'}
          </span>
          <ChevronRight size={16} />
        </button>
      )}
      <PushSettings />
      {unread.length > 0 && (
        <button
          className="text-btn"
          disabled={busy}
          onClick={() => act({ type: 'readAlerts', offerIds: unread.map((a) => a.offer.id) })}
        >
          Marcar como lidas
        </button>
      )}
      {alerts.map((a) =>
        a.kind === 'deal' ? (
          <DealEntry key={a.offer.id} {...a} />
        ) : (
          <OutbidEntry key={a.offer.id} {...a} current={leaders.get(lot(a.offer).key)} />
        ),
      )}
      {!incoming && alerts.length === 0 && <p>Você ainda não tem notificações.</p>}
    </>
  )
}
