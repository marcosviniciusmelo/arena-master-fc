'use client'
import { isOwner } from '@/lib/ownership'
import { ArrowRight, ChevronRight, Settings2, UserPlus } from 'lucide-react'
import {
  club,
  players,
  euros,
  roster,
  total,
  Head,
  Crest,
  ClubLink,
  Print,
  Portrait,
  useGame,
  BadgePortrait,
} from './common'
import { Upcoming, Table } from './competition'
import { ReplayRail } from './broadcast'
import { BidClock } from './bidding'
import { formatLabel, marketPaused } from '@/lib/formats'
import type { Player, Team } from '@/lib/types'

export function PlayerCard({ p, team }: { p: Player; team: Team }) {
  const { show } = useGame()
  return (
    <button
      onClick={() => show({ kind: 'player', id: p.id })}
      className="player-card"
      data-club={team.clubId}
      title={p.name + ' · ' + club[team.clubId].name}
      aria-label={
        p.name +
        ' · ' +
        club[team.clubId].name +
        ' · ' +
        p.position +
        ' · camisa ' +
        p.number +
        ' · ' +
        euros(p.value)
      }
    >
      <div className={p.cutout ? 'card-photo' : 'card-photo round-portrait'}>
        <Portrait p={p} />
      </div>
      <div className="card-top row between">
        <div>
          <b>{p.rating}</b>
          <span>{p.position}</span>
        </div>
        <div className="card-club">
          <ClubLink inline id={team.clubId}>
            <Crest id={team.clubId} size={32} />
          </ClubLink>
          <span>#{p.number}</span>
        </div>
      </div>
      <div className="card-bottom">
        <b className={p.shortName.length > 10 ? 'long-name' : ''}>{p.shortName}</b>
        <span>{p.value ? euros(p.value) : '—'}</span>
      </div>
    </button>
  )
}
function Hero() {
  const { team, visit, mine } = useGame()
  const c = club[team.clubId]
  const stars = roster(team)
  const useArt = c.id === 'real-madrid' && ['342229', '371998'].every((id) => team.players.includes(id))
  const art = stars.filter((p) => p.cutout).slice(0, 2)
  return (
    <section data-club={c.id} className={'hero panel ' + (useArt ? 'madrid' : '')}>
      {!useArt && (
        <div className="duo">
          {art.length ? (
            art.reverse().map((p) => <Portrait p={p} key={p.id} />)
          ) : (
            <div className="backup-star">
              <BadgePortrait p={stars[0]} clubId={team.clubId} />
            </div>
          )}
        </div>
      )}
      <div className="hero-content">
        <ClubLink id={c.id} className="row hero-title">
          <Crest id={c.id} size={68} />
          <div>
            <span className="kicker">{mine ? 'Meu clube' : team.manager.name}</span>
            <h1 className={c.name.length > 13 ? 'long' : ''}>{c.name}</h1>
          </div>
        </ClubLink>
        <div className="hero-stats row">
          <div>
            <span>Caixa</span>
            <b className="lime" title={euros(team.cash)}>
              {euros(team.cash)}
            </b>
          </div>
          <div>
            <span>Valor do elenco</span>
            <b>{euros(total(team))}</b>
          </div>
        </div>
        <div className="row">
          <button className="primary" onClick={() => visit(team)}>
            {mine ? 'Gerenciar elenco' : 'Ver elenco'}
            <ArrowRight size={18} />
          </button>
          <Print team={team} />
        </div>
      </div>
    </section>
  )
}
export function Home() {
  const { mine, league, team, show, state, go, incoming } = useGame()
  const lobby = league.status === 'lobby'
  const owner = isOwner(league, state.user?.id)
  const needed = (league.format === 'groups' ? 4 : 2) - league.teams.length
  const cards = roster(team).slice(0, 4)
  const offer =
    league.status === 'open' && league.offers.find((o) => o.to === mine?.clubId && o.status === 'pending')
  return (
    <>
      {lobby && (
        <div className="notice row between wrap lobby-info">
          <div>
            <b>{formatLabel(league)}</b>
            <small>
              {needed > 0
                ? needed === 1
                  ? 'Falta 1 clube para começar'
                  : 'Faltam ' + needed + ' clubes para começar'
                : 'Caixa inicial de ' + euros(league.budget) + ' por clube'}
            </small>
          </div>
          <div className="row wrap">
            {league.joinBlocked && <small>Peça ao dono principal para adicionar você novamente.</small>}
            {!mine && !league.joinBlocked && (
              <button className="primary" onClick={() => show({ kind: state.user ? 'join' : 'profile' })}>
                <UserPlus size={17} />
                Participar
              </button>
            )}
            {mine && (
              <button className="secondary" onClick={() => show({ kind: 'join' })}>
                Trocar clube
              </button>
            )}
            {owner && (
              <button className="primary" onClick={() => show({ kind: 'control' })}>
                <Settings2 size={16} /> Gerenciar liga
              </button>
            )}
          </div>
        </div>
      )}
      {marketPaused(league) ? (
        <div className="notice row between wrap">
          <div>
            <b>Mercado fechado</b>
            <small>Aguardando o organizador iniciar os jogos ou reabrir o mercado.</small>
          </div>
          {owner && (
            <button className="primary" onClick={() => show({ kind: 'control' })}>
              <Settings2 size={16} />
              Gerenciar liga
            </button>
          )}
        </div>
      ) : (
        league.status === 'closed' &&
        !league.live && (
          <button className="notice row between full" onClick={() => go('league', 'results')}>
            <b>Ver resultados</b>
            <ChevronRight size={18} />
          </button>
        )
      )}
      {offer && (
        <section className="panel block home-offer">
          <button className="row full inbox" onClick={() => go('market', 'offers')}>
            <div className="offer-faces">
              {(offer.want.length ? offer.want : offer.give).map((id) => (
                <BadgePortrait p={players[id]} key={id} clubId={offer.want.length ? offer.to : offer.from} />
              ))}
            </div>
            <div className="grow">
              <b className="origin">
                <ClubLink inline id={offer.from} className="row">
                  <Crest id={offer.from} size={20} /> {club[offer.from].name}
                </ClubLink>{' '}
                enviou uma proposta
              </b>
              <small>
                {offer.want.length
                  ? 'Interesse em ' + offer.want.map((id) => players[id]?.shortName).join(', ')
                  : 'Oferta de ' + offer.give.map((id) => players[id]?.shortName).join(', ')}
              </small>
            </div>
            <span className="count">{incoming}</span>
            <ChevronRight size={19} />
          </button>
          <BidClock offer={offer} compact />
        </section>
      )}
      <div className="columns main-grid">
        <Hero />
        <Upcoming />
        {!lobby && !league.live && <ReplayRail />}
        <section className="stars" style={lobby ? { gridColumn: '1 / -1' } : undefined}>
          <Head title="Destaques" />
          <div className="card-grid">
            {cards.map((p) => (
              <PlayerCard key={p.id} p={p} team={team} />
            ))}
          </div>
        </section>
        {!lobby && <Table mini />}
      </div>
    </>
  )
}
