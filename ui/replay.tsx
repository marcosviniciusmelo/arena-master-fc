'use client'

import { useEffect, useMemo, useState } from 'react'
import {
  Pause,
  Play,
  RotateCcw,
  SkipForward,
  StepForward,
  StepBack,
  Maximize,
  Minimize,
  Clapperboard,
  Film,
  CirclePlay,
} from 'lucide-react'
import { goalTime, matchTime, timestamp, videoTime } from '@/lib/playback'
import { durationOf, frameAt, highlights, railTime, seekGoal, wholeMatch } from '@/lib/replay-highlights'
import type { Match } from '@/lib/types'
import { club, Crest, players, Sheet, useGame, ClubLink, BadgePortrait } from './common'
import { ActionField } from './action-field'

type Props = { practice?: boolean; match: Match; label: string; close: () => void }
const speeds = [1, 2, 4, 0.5]
export function MatchReplay({ practice = false, match, label, close }: Props) {
  const goals = useMemo(
    () =>
      [...(match.goals?.length ? match.goals : (match.events?.filter((e) => e.type === 'goal') ?? []))]
        .sort((a, b) => a.minute - b.minute)
        .map((g) => ({ ...g, at: goalTime(match, g.minute) })),
    [match],
  )
  const cuts = useMemo(() => highlights(match), [match])
  const [short, setShort] = useState(practice && cuts.length > 0)
  const clips = short && cuts.length ? cuts : wholeMatch
  const duration = durationOf(clips)
  const marks = useMemo(
    () =>
      [...new Set([0, ...(match.events?.length ? match.events : goals).map((e) => e.minute), 91])].sort(
        (a, b) => a - b,
      ),
    [match, goals],
  )
  const { motion, show } = useGame()
  const [ready, setReady] = useState(false)
  const [time, setTime] = useState(0)
  const [speed, setSpeed] = useState(1)
  const [paused, setPaused] = useState(!motion)
  const [expanded, expand] = useState(false)
  const [scrubbing, drag] = useState(false)
  const end = time >= duration
  const stopped = !ready || paused || end || scrubbing
  const source = frameAt(clips, time)
  const speedLabel = String(speed).replace('.', ',') + '×'
  const switchMode = (value: boolean) => {
    if (value === short) return
    setShort(value)
    setTime(value || end ? 0 : source.time)
    drag(false)
  }
  const replay = () => {
    setTime(0)
    setSpeed(1)
    setPaused(false)
  }
  const toggle = () => (end ? replay() : setPaused((v) => !v))
  useEffect(() => {
    if (stopped) return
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
  }, [stopped, speed, duration])
  const playhead = matchTime(source.time)
  const minute = Math.min(90, Math.floor(playhead))
  const past = goals.filter((g) => g.at <= source.time)
  const nextGoal = goals[past.length]
  const h = past.filter((g) => g.team === match.home).length
  const actionTime = (m?: number) =>
    m === undefined ? undefined : videoTime(paused && m > 0 && m < 91 ? m + 0.9 : m)
  const next = short ? clips[source.index + 1]?.offset : actionTime(marks.find((m) => m > minute))
  const back = short ? clips[source.index - 1]?.offset : actionTime(marks.filter((m) => m < minute).at(-1))
  const jumpGoal = (at: number) => {
    setTime(railTime(clips, seekGoal(at, source.time, paused)))
  }
  return (
    <Sheet
      title={practice ? 'Treino' : 'Rever partida'}
      close={close}
      onBack={expanded ? () => expand(false) : undefined}
    >
      <div className="arena-rp" data-expanded={expanded} data-paused={stopped}>
        {cuts.length > 0 && (
          <div role="group" className="rp-modes" aria-label="Modo do replay">
            <button type="button" aria-pressed={!short} onClick={() => switchMode(false)}>
              <Film size={15} aria-hidden="true" /> Jogo completo
            </button>
            <button type="button" aria-pressed={short} onClick={() => switchMode(true)}>
              <Clapperboard size={15} aria-hidden="true" /> Melhores lances
            </button>
          </div>
        )}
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
            {end ? (match.hg ?? h) : h}
            <i>–</i>
            {end ? (match.ag ?? past.length - h) : past.length - h}
          </strong>
          <div>
            <ClubLink id={match.away} className="row">
              <b>{club[match.away].code}</b>
              <Crest id={match.away} size={44} />
            </ClubLink>
          </div>
        </div>
        <div className="rp-screen">
          <ActionField
            match={match}
            minute={playhead}
            motion={motion}
            paused={stopped}
            onReady={setReady}
            replay
            onToggle={toggle}
          />
          {motion && !stopped && source.shade > 0 && (
            <div aria-hidden="true" className="rp-fade" style={{ opacity: source.shade * 0.68 }} />
          )}
        </div>
        <div className="rp-video-controls">
          <div className="rp-track">
            <div style={{ width: (time / duration) * 100 + '%' }} />
            {short ? (
              clips
                .slice(1)
                .map((c) => (
                  <span
                    key={c.offset}
                    className="rp-midpoint"
                    style={{ left: (c.offset / duration) * 100 + '%' }}
                  />
                ))
            ) : (
              <span className="rp-midpoint" />
            )}
            {goals.map((g, i) => (
              <i key={i} style={{ left: (railTime(clips, g.at) / duration) * 100 + '%' }} />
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
              aria-valuetext={
                timestamp(time) + ' de ' + timestamp(duration) + ', minuto ' + minute + ' da partida'
              }
            />
          </div>
          <div className="rp-time row between">
            <span>
              <b className="rp-elapsed">{timestamp(time)}</b> / {timestamp(duration)}
            </span>
            <span>
              {end
                ? 'Fim'
                : scrubbing
                  ? 'Buscando'
                  : paused
                    ? 'Pausado'
                    : short
                      ? 'Lance ' + (source.index + 1) + ' de ' + clips.length
                      : 'Replay'}
            </span>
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
                  aria-live="polite"
                  aria-label={'Velocidade ' + speedLabel + '. Alterar velocidade'}
                  title="Velocidade do replay · 1×, 2×, 4× ou 0,5×"
                  onClick={() => setSpeed((s) => speeds[(speeds.indexOf(s) + 1) % speeds.length])}
                >
                  {speedLabel}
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
              <button disabled={back === undefined} onClick={() => setTime(back ?? 0)}>
                <StepBack size={15} />
                Anterior
              </button>
              {nextGoal && <button onClick={() => jumpGoal(nextGoal.at)}>Próximo gol</button>}
              <button disabled={next === undefined} onClick={() => setTime(next ?? duration)}>
                Próximo lance
                <StepForward size={15} />
              </button>
            </div>
          )}
        </div>
        {end && match.penalties && <div className="rp-final">Pênaltis {match.penalties.join(' × ')}</div>}
        {end && (
          <div className="rp-events">
            {match.winner && (
              <ClubLink id={match.winner}>
                <strong>{club[match.winner].name} venceu o confronto</strong>
              </ClubLink>
            )}
            {past.length ? (
              past.map((event, i) => (
                <div key={i}>
                  <button
                    className="rp-watch-goal"
                    aria-label={'Rever gol aos ' + event.minute + ' minutos'}
                    onClick={() => {
                      setTime(railTime(clips, Math.max(0, event.at - 3)))
                      setPaused(false)
                      setSpeed(1)
                    }}
                  >
                    <CirclePlay size={17} aria-hidden="true" />
                    <b>{event.minute}′</b>
                  </button>
                  {players[event.player] ? (
                    <button className="row" onClick={() => show({ kind: 'player', id: event.player })}>
                      <BadgePortrait p={players[event.player]} clubId={event.team} link />
                      <span>{players[event.player].name}</span>
                    </button>
                  ) : (
                    <ClubLink id={event.team} className="row">
                      <Crest id={event.team} size={28} />
                      {club[event.team].name}
                    </ClubLink>
                  )}
                  <small>
                    <ClubLink id={event.team}>{club[event.team].code}</ClubLink>
                  </small>
                </div>
              ))
            ) : (
              <span>{match.hg || match.ag ? 'Gols sem registro de lance' : 'Partida sem gols'}</span>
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
