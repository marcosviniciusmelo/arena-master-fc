'use client'

import { memo, useEffect, useMemo, useRef, useState, useLayoutEffect } from 'react'
import { broadcastCamera, cameraFocus, clamp, perspectives, type CameraMode } from '@/lib/camera'
import { makePitch } from '@/lib/pitch-motion'
import { uniforms } from './footballer'
import { createStadium } from './stadium'
import { openStadiumAudio } from './crowd'
import {
  Camera,
  Volume2,
  VolumeX,
  ArrowRight,
  Goal,
  Target,
  ShieldCheck,
  Flag,
  Footprints,
  Crosshair,
  MoveUpRight,
  Swords,
  Route,
  Zap,
} from 'lucide-react'
import type { Match, MatchEvent, Player } from '@/lib/types'
import { BadgePortrait, club, ClubLink, Crest, players, useGame } from './common'

const catalogue = new Map(Object.entries(players))
const captions = {
  pass: ['Passe', ArrowRight],
  through: ['Lançamento', MoveUpRight],
  longshot: ['Chute de longe', Zap],
  cross: ['Cruzamento', Route],
  shot: ['Chute a gol', Crosshair],
  goal: ['Gol!', Goal],
  miss: ['Para fora', MoveUpRight],
  save: ['Defesa', ShieldCheck],
  tackle: ['Desarme', Swords],
  chance: ['Chance de gol', Footprints],
  corner: ['Escanteio', Flag],
} as const

type Token = { id: string; team: string }
function TokenButton({ token, assist = false }: { token: Token; assist?: boolean }) {
  const { show } = useGame()
  const p: Player | undefined = players[token.id]
  if (!p)
    return (
      <ClubLink className="af-person" id={token.team}>
        <Crest id={token.team} />
        {club[token.team]?.code}
      </ClubLink>
    )
  return (
    <button
      type="button"
      className="af-person"
      title={p.name}
      onClick={() => show({ kind: 'player', id: p.id })}
    >
      <BadgePortrait p={p} clubId={token.team} link />
      <span>
        <small>
          {assist ? 'Assist.' : club[token.team]?.code} · #{p.number}
        </small>
        <b>{p.shortName}</b>
      </span>
    </button>
  )
}

const ActionStrip = memo(
  function ActionStrip({
    event,
    first,
    second,
    illustration,
  }: {
    event: MatchEvent
    first: Token
    second?: Token
    illustration: boolean
  }) {
    const [title, Icon] = captions[event.type] ?? ['Lance', Target]
    const goal = event.type === 'goal'
    return (
      <div
        className="af-action"
        data-action={event.type}
        data-pair={!!second}
        data-illustration={illustration}
      >
        <TokenButton token={first} />
        <div className="af-what">
          <span>
            <time>{event.minute}′</time>
            <Icon size={15} />
          </span>
          <strong>{title}</strong>
        </div>
        {second && <TokenButton token={second} assist={goal} />}
      </div>
    )
  },
  (a, b) =>
    a.event.minute === b.event.minute &&
    a.event.type === b.event.type &&
    a.first.team === b.first.team &&
    a.first.id === b.first.id &&
    a.second?.id === b.second?.id &&
    a.second?.team === b.second?.team &&
    a.illustration === b.illustration,
)

export function ActionField({
  match,
  minute,
  motion,
  paused = false,
  onToggle,
}: {
  match: Match
  minute: number
  motion: boolean
  replay?: boolean
  paused?: boolean
  onToggle?: () => void
}) {
  const { league, systemReduced, toast } = useGame()
  const home = league.teams.find((t) => t.clubId === match.home)
  const away = league.teams.find((t) => t.clubId === match.away)
  const sample = useMemo(() => makePitch(match, home, away, catalogue, club), [match, home, away])
  const kits = useMemo(() => uniforms(match.home, match.away), [match.home, match.away])
  const canvas = useRef<HTMLCanvasElement>(null)
  const stadium = useRef<ReturnType<typeof createStadium>>(undefined)
  const redraw = useRef<() => void>(() => {})
  const audio = useRef<ReturnType<typeof openStadiumAudio> | null>(null)
  const [sound, setSound] = useState(false)
  const [choice, choose] = useState<CameraMode | null>(null)
  const mode = choice ?? (systemReduced ? 'Tática' : 'TV')
  const next = perspectives[(perspectives.indexOf(mode) + 1) % perspectives.length]
  const changeCamera = () => {
    choose(next)
    try {
      localStorage.setItem('arena-camera', next)
    } catch {}
  }
  const toggleSound = () => {
    const off = () => {
      audio.current?.close()
      audio.current = null
      setSound(false)
    }
    if (sound) return off()
    const fail = () => {
      off()
      toast('Som indisponível neste navegador.')
    }
    try {
      const source = openStadiumAudio()
      audio.current = source
      setSound(true)
      void source.resume().catch(() => {
        if (audio.current === source) fail()
      })
    } catch {
      fail()
    }
  }
  useEffect(() => {
    try {
      const saved = localStorage.getItem('arena-camera')
      const preset = perspectives.find((m) => m === saved)
      if (preset) choose(preset)
    } catch {}
    return () => {
      audio.current?.close()
      audio.current = null
    }
  }, [])
  useEffect(() => {
    const source = audio.current
    if (!source || !sound) return
    const sync = () =>
      source.play(
        !paused &&
          !document.hidden &&
          (!document.querySelector('dialog[open]') || !!canvas.current?.closest('dialog[open]')),
      )
    sync()
    const observer = new MutationObserver(sync)
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['open'],
    })
    document.addEventListener('visibilitychange', sync)
    return () => {
      observer.disconnect()
      document.removeEventListener('visibilitychange', sync)
    }
  }, [sound, paused])
  useLayoutEffect(() => {
    const el = canvas.current
    if (!el) return
    const scene = createStadium(el)
    stadium.current = scene
    const resize = () => {
      scene?.size()
      redraw.current()
    }
    const ro = new ResizeObserver(resize)
    ro.observe(el)
    scene?.size()
    return () => {
      ro.disconnect()
      stadium.current = undefined
    }
  }, [])
  const time = clamp(Number.isFinite(minute) ? minute : 0, 0, 91)
  const raw = sample(time)
  const { event, actors, source, target, impact } = raw
  const after = time >= event.minute + impact
  const finish = ['goal', 'save', 'miss'].includes(event.type)
  const before = finish && !after
  const scored = event.type === 'goal' && after
  const first = before && event.type === 'save' && target >= 0 ? target : source
  const displayed: MatchEvent = before ? { ...event, type: 'shot' } : event
  const showTime = motion && !systemReduced ? time : event.minute + (finish && !after ? impact * 0.7 : 0.9)
  useLayoutEffect(() => {
    const frame = showTime === time ? raw : sample(showTime)
    const focus = mode === 'Tática' ? frame.ball : cameraFocus(sample, showTime, frame)
    const project = broadcastCamera(mode, focus)
    const draw = () => stadium.current?.render(frame, showTime, project, mode, kits, players)
    redraw.current = draw
    draw()
    audio.current?.update(raw, time)
  })
  return (
    <div className="af-root" data-side={actors[first].dir === 1 ? 'home' : 'away'}>
      <div className="af-pitch" data-camera={mode} onClick={onToggle}>
        <canvas
          ref={canvas}
          role="img"
          aria-label={
            'Campo · ' +
            club[match.home].name +
            ' e ' +
            club[match.away].name +
            ' · ' +
            captions[displayed.type][0]
          }
        />
        <div className="af-colors" aria-hidden="true">
          {[match.home, match.away].map((id, i) => (
            <span key={id}>
              <i style={{ background: kits[i].shirt, borderBottomColor: kits[i].stripe || kits[i].shorts }} />
              {club[id].code}
            </span>
          ))}
        </div>
        <div className="af-tools" onClick={(e) => e.stopPropagation()}>
          <button
            type="button"
            onClick={changeCamera}
            aria-label={'Câmera ' + mode + ' · mudar para ' + next}
            title={'Mudar para ' + next}
          >
            <Camera size={16} aria-hidden="true" />
            {mode}
          </button>
          <button
            type="button"
            onClick={toggleSound}
            aria-pressed={sound}
            aria-label="Som do estádio"
            title={sound ? 'Silenciar estádio' : 'Ouvir estádio'}
          >
            {sound ? <Volume2 size={16} /> : <VolumeX size={16} />}
          </button>
        </div>
        {scored && (
          <div className="af-goal" role="status">
            GOL!
          </div>
        )}
      </div>
      <ActionStrip
        event={displayed}
        first={actors[first]}
        second={before ? undefined : actors[target]}
        illustration={raw.illustration}
      />
    </div>
  )
}
