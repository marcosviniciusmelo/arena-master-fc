'use client'

import { useEffect, useState } from 'react'
import { ChevronRight, Coins, Eye, EyeOff, Pause, Play, Trophy, TvMinimalPlay } from 'lucide-react'
import { club, euros, Crest, ClubLink, Sheet, useGame, type RoundSummary } from './common'
import type { Match } from '@/lib/types'

function hasClub(m: Match, id: string) {
  return m.home === id || m.away === id
}

function capacity() {
  if (typeof window === 'undefined') return 1
  return innerWidth >= 1220 ? 4 : innerWidth >= 980 ? 3 : innerWidth >= 705 ? 2 : 1
}

function Pair({ game, hide = false }: { game: Match; hide?: boolean }) {
  return (
    <span className="broadcast-pair">
      <ClubLink inline id={game.home}>
        <b>{club[game.home].code}</b>
        <Crest id={game.home} size={26} />
      </ClubLink>
      <strong key={String(hide)}>{hide ? 'VS' : game.hg + ' – ' + game.ag}</strong>
      <ClubLink inline id={game.away}>
        <Crest id={game.away} size={26} />
        <b>{club[game.away].code}</b>
      </ClubLink>
    </span>
  )
}

export function ReplayRail() {
  const { league, team, show, motion } = useGame()
  const round = league.rounds.filter((r) => r.playedAt).at(-1)
  const [index, select] = useState(0)
  const [paused, pause] = useState(false)
  const [size, resize] = useState(capacity)
  useEffect(() => {
    const measure = () => resize(capacity())
    measure()
    window.addEventListener('resize', measure)
    return () => window.removeEventListener('resize', measure)
  }, [])
  useEffect(() => {
    select(0)
  }, [round?.number, team.clubId])
  if (!round?.matches.length) return null
  const games = [...round.matches].sort(
    (a, b) => Number(hasClub(b, team.clubId)) - Number(hasClub(a, team.clubId)),
  )
  const canPage = games.length > size
  const step = () => select((i) => (i + 1) % games.length)
  const visible = canPage ? Array.from({ length: size }, (_, j) => games[(index + j) % games.length]) : games
  return (
    <section className="replay-rail" aria-label={'Melhores momentos · ' + round.label}>
      <div className="rail-tag">
        <TvMinimalPlay size={23} strokeWidth={2.3} />
        <div>
          <b>Replays</b>
          <small>{round.label}</small>
        </div>
      </div>
      <div className="rail-row">
        {visible.map((m) => (
          <button
            key={m.home}
            className="rail-game"
            onClick={() => show({ kind: 'replay', match: m, label: round.label })}
            aria-label={
              'Ver lances de ' + club[m.home].name + ' ' + m.hg + ' a ' + m.ag + ' ' + club[m.away].name
            }
          >
            <Pair game={m} />
            <span className="watch-icon">
              <Play size={11} fill="currentColor" />
            </span>
          </button>
        ))}
      </div>
      {canPage && (
        <div className="rail-controls">
          {motion && (
            <button aria-label={paused ? 'Retomar rotação' : 'Pausar rotação'} onClick={() => pause(!paused)}>
              {paused ? <Play size={14} fill="currentColor" /> : <Pause size={14} fill="currentColor" />}
            </button>
          )}
          <button onClick={step} aria-label="Próxima partida">
            <ChevronRight size={19} />
          </button>
        </div>
      )}
      {canPage && motion && (
        <span
          aria-hidden="true"
          className="rail-progress"
          style={{ animationPlayState: paused ? 'paused' : undefined }}
          key={round.number + '-' + index}
          onAnimationEnd={step}
        />
      )}
    </section>
  )
}

export function RoundShowcase({ summary }: { summary: RoundSummary }) {
  const { league, mine, show, go, motion } = useGame()
  const rounds = league.rounds.filter((r) => r.playedAt).slice(summary.first)
  const reward = rounds
    .flatMap((r) => r.prizes ?? [])
    .reduce((sum, p) => sum + (p.clubId === mine?.clubId ? p.amount : 0), 0)
  const [revealed, reveal] = useState(summary.revealed ?? !motion)
  return (
    <Sheet title={league.champion ? 'Decisão da taça' : 'Fim dos jogos'} close={() => show(null)}>
      <div className="round-showcase">
        <div className="round-head">
          <Trophy size={33} />
          <div className="kicker">{league.name}</div>
          <h2>{rounds.length === 1 ? 'Partida simulada' : rounds.length + ' rodadas simuladas'}</h2>
        </div>
        {rounds.map((round) => {
          const game = round.matches.find((m) => mine && hasClub(m, mine.clubId)) ?? round.matches[0]
          if (!game) return null
          return (
            <button
              key={round.number}
              className="round-play"
              onClick={() =>
                show({ kind: 'replay', label: round.label, match: game, back: { ...summary, revealed } })
              }
            >
              <span className="round-name">{round.label}</span>
              <Pair hide={!revealed} game={game} />
              <span className="row">
                <Play size={13} fill="currentColor" />
                Ver lances
              </span>
            </button>
          )
        })}
        {revealed && reward > 0 && (
          <div className="payout-bonus">
            <Coins size={19} className="lime" />
            <span>Prêmios no caixa</span>
            <strong>+ {euros(reward)}</strong>
          </div>
        )}
        {revealed && league.champion && (
          <div className="round-cup row">
            <ClubLink id={league.champion} className="row">
              <Crest id={league.champion} size={38} />
              {club[league.champion].name} conquistou a taça!
            </ClubLink>
          </div>
        )}
        <button className="text-btn" onClick={() => reveal(!revealed)}>
          {revealed ? <EyeOff size={16} /> : <Eye size={16} />}
          {revealed ? 'Ocultar placares' : 'Revelar placares'}
        </button>
        <button className="primary full" onClick={() => go('league', 'results')}>
          Todos os resultados <ChevronRight size={17} />
        </button>
      </div>
    </Sheet>
  )
}
