'use client'
import { useEffect, type RefObject, useState } from 'react'
import { Bot, Check, Gamepad2, Swords, Timer, X } from 'lucide-react'
import { activeDuel, DUEL_PRIZES } from '@/lib/duel-types'
import { hasManager } from '@/lib/ownership'
import { prefetchField } from './arcade-field'
import { practiceFixture } from '@/lib/practice'
import { club, clubs, Crest, euros, useGame, type Modal } from './common'

export function DuelPicker() {
  const { mine, league, busy, act } = useGame()
  const [ai, mode] = useState(true)
  const [picked, choose] = useState('')
  useEffect(prefetchField, [])
  if (!mine) return null
  const rivals = league.teams.filter((t) => t.clubId !== mine.clubId && hasManager(t))
  const options = ai
    ? clubs
        .filter(
          (c) => c.id !== mine.clubId && (!league.allowedClubIds || league.allowedClubIds.includes(c.id)),
        )
        .map((c) => c.id)
    : rivals.map((t) => t.clubId)
  const preferred = practiceFixture(league, mine.clubId)?.rival.clubId
  const id = options.includes(picked)
    ? picked
    : preferred && options.includes(preferred)
      ? preferred
      : options[0]
  const prizes = DUEL_PRIZES[ai ? 'ai' : 'online']
  const occupied = !!activeDuel(league.duels, mine.clubId)
  return (
    <div className="du-picker">
      <div className="du-tabs">
        <button aria-pressed={ai} onClick={() => mode(true)}>
          <Bot size={20} />
          Contra IA
        </button>
        <button aria-pressed={!ai} onClick={() => mode(false)}>
          <Swords size={19} />
          Desafiar
        </button>
      </div>
      {id ? (
        <>
          <div className="du-faceoff">
            <div>
              <Crest id={mine.clubId} size={57} />
              <strong>{club[mine.clubId].name}</strong>
            </div>
            <div>
              <em>VS</em>
              <small>2 × 5 min</small>
            </div>
            <div>
              <Crest id={id} size={57} />
              <strong>{club[id].name}</strong>
            </div>
          </div>
          <label>
            Adversário
            <select value={id} onChange={(e) => choose(e.target.value)}>
              {options.map((i) => (
                <option key={i} value={i}>
                  {club[i].name}
                  {!ai && ' · ' + rivals.find((t) => t.clubId === i)?.manager.name}
                </option>
              ))}
            </select>
          </label>
          <div className="du-pay">
            <span>
              Vitória <b>+ {euros(prizes.win)}</b>
            </span>
            <span>
              Empate <b>+ {euros(prizes.draw)}</b>
            </span>
          </div>
          <small>
            {ai
              ? 'Controle seu time para disputar o prêmio.'
              : '5 min para aceitar · 3 pausas por time. Controle seu time para disputar o prêmio.'}
          </small>
          <button
            className="primary full"
            disabled={busy || occupied}
            onClick={() => void act({ type: ai ? 'playAI' : 'challenge', clubId: id })}
          >
            {ai ? <Gamepad2 size={20} /> : <Swords size={20} />} {ai ? 'Jogar contra IA' : 'Enviar desafio'}
          </button>
        </>
      ) : (
        <p>Convide outro participante para a liga ou jogue contra a IA.</p>
      )}
    </div>
  )
}

export function DuelBanner({ modal, launched }: { modal: Modal | null; launched: RefObject<string> }) {
  const { league, mine, show, act, offset, busy } = useGame()
  const [hidden, dismiss] = useState('')
  const [now, update] = useState(Date.now)
  const id = mine!.clubId
  const d = activeDuel(league.duels, id) ?? league.duels?.[0]
  const pending = d?.status === 'pending',
    playing = d?.status === 'playing'
  useEffect(() => {
    if (pending) prefetchField()
  }, [pending])
  const open = () => {
    if (!d || !playing) return
    launched.current = d.id
    show({ kind: 'play', clubId: id, duelId: d.id, match: { home: d.home, away: d.away } })
  }
  useEffect(() => {
    if (
      playing &&
      d &&
      launched.current !== d.id &&
      !modal &&
      Date.now() + offset - (d.startsAt ?? 0) < 30000
    )
      open()
  }, [playing, d?.id, modal, offset])
  useEffect(() => {
    update(Date.now())
    if (!pending) return
    const clock = setInterval(() => update(Date.now()), 300)
    return () => clearInterval(clock)
  }, [pending, d?.id, d?.status])
  if (!d || (!pending && !playing && (hidden === d.id || Date.now() + offset - (d.closedAt ?? 0) > 300_000)))
    return null
  const side = id === d.home ? 0 : 1
  const rival = side === 0 ? d.away : d.home
  const left = Math.max(0, Math.ceil((d.expiresAt - now - offset) / 1000))
  const stamp = Math.floor(left / 60) + ':' + String(left % 60).padStart(2, '0')
  const title = playing
    ? 'Partida em andamento'
    : pending
      ? !left
        ? 'Convite expirado'
        : side
          ? 'Desafio recebido'
          : 'Aguardando resposta'
      : d.status === 'finished'
        ? 'Fim de jogo'
        : d.status === 'declined'
          ? 'Desafio recusado'
          : d.status === 'expired'
            ? 'Tempo esgotado · desafio recusado'
            : 'Desafio cancelado'
  const award = d.credits?.[side]
  return (
    <section className="du-alert" aria-label={title}>
      <Crest id={rival} size={38} />
      <div>
        <b>{title}</b>
        <small>
          {club[rival].name} {d.ai && '· IA'}
          {d.score && ' · ' + d.score[side] + ' × ' + d.score[1 - side]}
          {!!award && <strong> + {euros(award)}</strong>}
        </small>
      </div>
      {pending && (
        <time>
          <Timer size={15} />
          {stamp}
        </time>
      )}
      {pending && left > 0 ? (
        <div className="du-actions">
          <button
            className="secondary"
            disabled={busy}
            onClick={() => void act({ type: side ? 'declineChallenge' : 'withdrawChallenge', duelId: d.id })}
          >
            {side ? 'Recusar' : 'Cancelar desafio'}
          </button>
          {!!side && (
            <button
              className="primary"
              disabled={busy}
              onClick={() => void act({ type: 'acceptChallenge', duelId: d.id })}
            >
              <Check size={16} />
              Aceitar
            </button>
          )}
        </div>
      ) : playing ? (
        <button className="primary" onClick={open}>
          Entrar no jogo
        </button>
      ) : (
        !pending && (
          <button className="icon-btn" aria-label="Dispensar aviso" onClick={() => dismiss(d.id)}>
            <X size={17} />
          </button>
        )
      )}
    </section>
  )
}
