'use client'

import { useEffect, useMemo, useState } from 'react'
import { Pause, Play, RotateCcw, SkipForward, StepForward, StepBack, Maximize, Minimize } from 'lucide-react'
import { goalTime, matchTime, timestamp, videoTime, REPLAY_SECONDS } from '@/lib/playback'
import type { Match } from '@/lib/types'
import { club, Crest, players, Sheet, useGame, ClubLink, BadgePortrait } from './common'
import { ActionField } from './action-field'

type Props = { match: Match; label: string; close: () => void }
const duration = REPLAY_SECONDS
export function MatchReplay({ match, label, close }: Props) {
  const goals = useMemo(() => [...(match.goals ?? [])].sort((a, b) => a.minute - b.minute), [match])
  const marks = useMemo(
    () =>
      [...new Set([0, ...(match.events?.length ? match.events : goals).map((e) => e.minute), 91])].sort(
        (a, b) => a - b,
      ),
    [match, goals],
  )
  const { motion, show } = useGame()
  const [time, setTime] = useState(0)
  const [speed, setSpeed] = useState(1)
  const [paused, setPaused] = useState(!motion)
  const [expanded, expand] = useState(false)
  const [scrubbing, drag] = useState(false)
  const end = time >= duration
  const replay = () => {
    setTime(0)
    setSpeed(1)
    setPaused(false)
  }
  const toggle = () => (end ? replay() : setPaused((v) => !v))
  useEffect(() => {
    if (paused || end || scrubbing) return
    let prev = performance.now(),
      handle = 0
    function frame(now: number) {
      if (now - prev >= 1000 / 60 - 1) {
        const delta = now - prev
        prev = now
        setTime((t) => Math.min(duration, t + (delta * speed) / 1000))
      }
      handle = requestAnimationFrame(frame)
    }
    handle = requestAnimationFrame(frame)
    return () => cancelAnimationFrame(handle)
  }, [paused, end, speed, scrubbing])
  const playhead = matchTime(time)
  const minute = Math.min(90, Math.floor(playhead))
  const past = goals.filter((g) => goalTime(match, g.minute) <= time)
  const h = past.filter((g) => g.team === match.home).length
  const next = marks.find((m) => m > minute)
  const back = marks.filter((m) => m < minute).at(-1)
  // A paused jump lands on the outcome. During playback let the entire move unfold.
  const jump = (m: number) => setTime(videoTime(paused && m > 0 && m <= 90 ? m + 0.9 : m))
  return (
    <Sheet title="Rever partida" close={close}>
      <div className="arena-rp" data-expanded={expanded} data-paused={paused || end}>
        <div className="rp-caption">
          <strong>
            <i /> {label}
          </strong>
          <span>{end ? 'Fim de jogo' : (minute < 45 ? '1º tempo' : '2º tempo') + ' · ' + minute + '′'}</span>
        </div>
        <div className="rp-board">
          <div>
            <ClubLink id={match.home} className="row">
              <Crest id={match.home} size={44} />
              <b>{club[match.home].code}</b>
            </ClubLink>
          </div>
          <strong aria-live="polite">
            {end ? match.hg : h}
            <i>–</i>
            {end ? match.ag : past.length - h}
          </strong>
          <div>
            <ClubLink id={match.away} className="row">
              <b>{club[match.away].code}</b>
              <Crest id={match.away} size={44} />
            </ClubLink>
          </div>
        </div>
        <ActionField match={match} minute={playhead} motion={motion} replay onToggle={toggle} />
        <div className="rp-video-controls">
          <div className="rp-track">
            <div style={{ width: (time / duration) * 100 + '%' }} />
            <span className="rp-midpoint" />
            {goals.map((g, i) => (
              <i key={i} style={{ left: (goalTime(match, g.minute) / duration) * 100 + '%' }} />
            ))}
            <input
              type="range"
              min={0}
              max={duration}
              step={0.05}
              value={time}
              onPointerDown={(event) => {
                event.currentTarget.setPointerCapture(event.pointerId)
                drag(true)
              }}
              onLostPointerCapture={() => drag(false)}
              onPointerCancel={() => drag(false)}
              onChange={(event) => setTime(Number(event.target.value))}
              aria-label="Posição no replay"
              aria-valuetext={timestamp(time) + ' de 2:00, minuto ' + minute + ' da partida'}
            />
          </div>
          <div className="rp-time row between">
            <span>
              <b className="rp-elapsed">{timestamp(time)}</b> / 2:00
            </span>
            <span>{end ? 'Fim' : paused ? 'Pausado' : scrubbing ? 'Buscando' : 'Replay'}</span>
          </div>
          <div className="rp-controls">
            {end ? (
              <button onClick={replay}>
                <RotateCcw size={17} />
                Rever partida
              </button>
            ) : (
              <>
                <button onClick={toggle}>
                  {paused ? <Play size={16} /> : <Pause size={16} />}
                  {paused ? 'Continuar' : 'Pausar'}
                </button>
                <button
                  aria-label={'Velocidade ' + speed + '×. Alterar velocidade'}
                  onClick={() => setSpeed(speed === 4 ? 1 : speed * 2)}
                >
                  {speed}×
                </button>
                <button onClick={() => setTime(duration)}>
                  Ver final <SkipForward size={16} />
                </button>
              </>
            )}
            <button
              className="rp-expand"
              aria-label={expanded ? 'Reduzir replay' : 'Ampliar replay'}
              onClick={() => expand((v) => !v)}
            >
              {expanded ? <Minimize size={18} /> : <Maximize size={18} />}
            </button>
          </div>
          {!end && (
            <div className="rp-jumps row between">
              <button disabled={back === undefined} onClick={() => jump(back ?? 0)}>
                <StepBack size={15} />
                Anterior
              </button>
              {goals.some((g) => g.minute > minute) && (
                <button onClick={() => jump(goals.find((g) => g.minute > minute)?.minute ?? minute)}>
                  Próximo gol
                </button>
              )}
              <button disabled={next === undefined} onClick={() => jump(next ?? 91)}>
                Próximo lance
                <StepForward size={15} />
              </button>
            </div>
          )}
        </div>
        {end && match.penalties && <div className="rp-final">Pênaltis {match.penalties.join(' × ')}</div>}
        {end && (
          <div className="rp-events">
            {end && match.winner && (
              <ClubLink id={match.winner}>
                <strong>{club[match.winner].name} venceu o confronto</strong>
              </ClubLink>
            )}
            {past.length ? (
              past.map((event, i) => (
                <div key={i}>
                  <b>{event.minute}′</b>
                  <button className="row" onClick={() => show({ kind: 'player', id: event.player })}>
                    <BadgePortrait p={players[event.player]} clubId={event.team} link />
                    <span>{players[event.player]?.name || club[event.team].name}</span>
                  </button>
                  <small>
                    <ClubLink id={event.team}>{club[event.team].code}</ClubLink>
                  </small>
                </div>
              ))
            ) : (
              <span>Partida sem gols</span>
            )}
          </div>
        )}
        {!match.events?.length && !end && !expanded && (
          <small>Jogo antigo. Só os gols foram registrados.</small>
        )}
      </div>
    </Sheet>
  )
}
