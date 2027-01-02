'use client'

import { memo, useEffect, useMemo, useRef, useState, useLayoutEffect } from 'react'
import { broadcastCamera, cameraFocus, clamp, type CameraMode } from '@/lib/camera'
import { angles, initialOrbit, type Angle } from '@/lib/camera3d'
import type { createMatchScene } from './match-view3d'
import { makePitch } from '@/lib/pitch-motion'
import { uniforms } from './footballer'
import { useVideoFullscreen } from './video-fullscreen'
import { createStadium } from './stadium'
import { openStadiumAudio } from './crowd'
import {
  Camera,
  Maximize,
  Minimize,
  Play,
  Pause,
  RotateCcw,
  Box,
  MoveHorizontal,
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
          <strong>
            {event.save?.kind === 'parry' ? 'Espalmada' : event.save?.kind === 'catch' ? 'Encaixe' : title}
          </strong>
        </div>
        {second && <TokenButton token={second} assist={goal} />}
      </div>
    )
  },
  (a, b) =>
    a.event.minute === b.event.minute &&
    a.event.type === b.event.type &&
    a.event.save?.kind === b.event.save?.kind &&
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
  replay = false,
  onLiveMotion,
  paused = false,
  onReady,
  onToggle,
}: {
  match: Match
  minute: number
  motion: boolean
  replay?: boolean
  onLiveMotion?: () => void
  onReady?: (ready: boolean) => void
  paused?: boolean
  onToggle?: () => void
}) {
  const { league, toast } = useGame()
  const home = league.teams.find((t) => t.clubId === match.home)
  const away = league.teams.find((t) => t.clubId === match.away)
  const sample = useMemo(() => makePitch(match, home, away, catalogue, club), [match, home, away])
  const kits = useMemo(() => uniforms(match.home, match.away), [match.home, match.away])
  const video = useVideoFullscreen()
  const canvas = useRef<HTMLCanvasElement>(null)
  const label = useRef<HTMLSpanElement>(null)
  const scene3d = useRef<ReturnType<typeof createMatchScene> | null>(null)
  const orbit = useRef(initialOrbit())
  const [turned, setTurned] = useState(false)
  const [status, setStatus] = useState<'loading' | '3d' | '2d'>('loading')
  const compatibility = status === '2d'
  const drag = useRef<{ id: number; x: number; y: number; yaw: number; lift: number } | null>(null)
  const moved = useRef(false)
  const stadium = useRef<ReturnType<typeof createStadium>>(undefined)
  const redraw = useRef<() => void>(() => {})
  const audio = useRef<ReturnType<typeof openStadiumAudio> | null>(null)
  const [sound, setSound] = useState(false)
  const [mode, choose] = useState<Angle>('TV 3D')
  const next = angles[(angles.indexOf(mode) + 1) % angles.length]
  const reset = () => {
    orbit.current = { ...initialOrbit(), goal: orbit.current.goal }
    setTurned(false)
    redraw.current()
  }
  const changeCamera = () => {
    orbit.current = { ...initialOrbit(), goal: raw.ball.x < 52.5 ? -1 : 1 }
    setTurned(false)
    choose(next)
    try {
      localStorage.setItem('arena-camera-3d', next === 'Gol' ? 'TV 3D' : next)
    } catch {}
  }
  const turn = (yaw: number, lift: number, zoom: number) => {
    const view = orbit.current
    view.yaw = yaw
    view.lift = clamp(lift, -0.26, 1.15)
    view.zoom = clamp(zoom, 0.65, 1.65)
    setTurned(true)
    redraw.current()
  }
  const tap = () => {
    if (!moved.current) {
      if (video.active) video.reveal()
      else onToggle?.()
    }
    moved.current = false
  }
  const retry = () => {
    setStatus('loading')
    onReady?.(false)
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
      const saved = localStorage.getItem('arena-camera-3d')
      const preset = angles.find((m) => m === saved && m !== 'Gol')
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
    const tag = label.current
    if (!el || !tag) return
    let active = true
    const resize = () => {
      scene3d.current?.size()
      stadium.current?.size()
      redraw.current()
    }
    const ro = new ResizeObserver(resize)
    ro.observe(el)
    const recover = () => {
      if (active) {
        setTurned(false)
        setStatus('2d')
      }
    }
    el.addEventListener('webglcontextlost', recover)
    if (compatibility) {
      stadium.current = createStadium(el)
      tag.hidden = true
      resize()
      onReady?.(true)
    } else {
      void import('./match-view3d')
        .then(({ createMatchScene }) => {
          if (!active) return
          scene3d.current = createMatchScene(el, tag)
          redraw.current()
          setStatus('3d')
          onReady?.(true)
        })
        .catch(recover)
    }
    return () => {
      active = false
      el.removeEventListener('webglcontextlost', recover)
      ro.disconnect()
      scene3d.current?.dispose()
      stadium.current = undefined
      scene3d.current = null
    }
  }, [compatibility, onReady])
  const time = clamp(Number.isFinite(minute) ? minute : 0, 0, 91)
  const raw = sample(time)
  const { event, actors, source, target, impact } = raw
  const after = time >= event.minute + impact
  const finish = ['goal', 'save', 'miss'].includes(event.type)
  const before = finish && !after
  const scored = event.type === 'goal' && after
  const first = before && event.type === 'save' && target >= 0 ? target : source
  const displayed: MatchEvent = before ? { ...event, type: 'shot', save: undefined } : event
  // Reduced motion prevents autoplay. A user-controlled replay still needs
  // every frame on playback and while scrubbing, even when the clock is paused.
  const showTime = replay || motion ? time : event.minute + (finish && !after ? impact * 0.7 : 0.9)
  useLayoutEffect(() => {
    const frame = showTime === time ? raw : sample(showTime)
    const focus = mode === 'Tática' ? frame.ball : cameraFocus(sample, showTime, frame)
    const draw = () => {
      if (scene3d.current) scene3d.current.render(frame, showTime, focus, mode, orbit.current, kits, players)
      else if (stadium.current) {
        const simple: CameraMode = mode === 'TV 3D' || mode === 'Gol' ? 'TV' : mode
        stadium.current.render(
          frame,
          showTime,
          broadcastCamera(simple, focus),
          simple,
          kits,
          players,
          !video.active,
        )
      }
    }
    redraw.current = draw
    draw()
    audio.current?.update(raw, time)
  })
  return (
    <div className="af-root" data-side={actors[first].dir === 1 ? 'home' : 'away'}>
      <div
        className="af-pitch"
        ref={video.pitch}
        data-full-video={video.active || undefined}
        tabIndex={-1}
        data-camera={mode}
        data-render={status}
        data-orbit={turned}
        onClick={tap}
        onPointerMove={(e) => {
          if (video.active && e.pointerType === 'mouse' && !e.buttons) video.reveal()
        }}
        onKeyDown={(e) => {
          if (video.active && e.target === e.currentTarget && (e.key === ' ' || e.key === 'Enter')) {
            e.preventDefault()
            ;(onToggle ?? onLiveMotion)?.()
            video.reveal()
          }
        }}
      >
        <canvas
          ref={canvas}
          key={compatibility ? 'plan' : 'world'}
          tabIndex={compatibility ? -1 : 0}
          title={
            video.active
              ? undefined
              : compatibility
                ? 'Campo 2D'
                : 'Arraste para girar a câmera. Use as setas para girar e + ou − para ajustar a distância.'
          }
          onPointerDown={(e) => {
            if (!e.isPrimary || e.button !== 0) return
            moved.current = false
            if (status !== '3d') return
            e.currentTarget.setPointerCapture(e.pointerId)
            drag.current = {
              id: e.pointerId,
              x: e.clientX,
              y: e.clientY,
              yaw: orbit.current.yaw,
              lift: orbit.current.lift,
            }
          }}
          onPointerMove={(e) => {
            const start = drag.current
            if (!start || start.id !== e.pointerId) return
            const dx = e.clientX - start.x,
              dy = e.clientY - start.y
            if (!moved.current && Math.hypot(dx, dy) < 5) return
            moved.current = true
            turn(
              start.yaw - (dx * 2 * Math.PI) / e.currentTarget.clientWidth,
              start.lift + (dy * 1.8) / e.currentTarget.clientHeight,
              orbit.current.zoom,
            )
          }}
          onLostPointerCapture={(e) => {
            if (drag.current?.id === e.pointerId) drag.current = null
          }}
          onKeyDown={(e) => {
            if (status !== '3d') return
            const { yaw, lift, zoom } = orbit.current
            switch (e.key) {
              case 'ArrowLeft':
                turn(yaw + 0.19, lift, zoom)
                break
              case 'ArrowRight':
                turn(yaw - 0.19, lift, zoom)
                break
              case 'ArrowUp':
                turn(yaw, lift + 0.09, zoom)
                break
              case 'ArrowDown':
                turn(yaw, lift - 0.09, zoom)
                break
              case '+':
              case '=':
                turn(yaw, lift, zoom * 0.88)
                break
              case '-':
                turn(yaw, lift, zoom * 1.12)
                break
              case 'Home':
                reset()
                break
              case ' ':
              case 'Enter':
                ;(onToggle ?? onLiveMotion)?.()
                if (video.active) video.reveal()
                break
              default:
                return
            }
            e.preventDefault()
          }}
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
        <span className="af-name" ref={label} aria-hidden="true" />
        {status === 'loading' && (
          <div className="af-wait" role="status">
            <Box size={21} /> Preparando estádio 3D…
          </div>
        )}
        {status === '3d' && paused && !turned && !scored && (
          <span className="af-swipe">
            <MoveHorizontal size={16} />
            Arraste para girar
          </span>
        )}
        {compatibility && (
          <button
            type="button"
            className="af-compat"
            title="3D indisponível neste navegador"
            onClick={(e) => {
              e.stopPropagation()
              retry()
            }}
          >
            Modo 2D · Tentar 3D
          </button>
        )}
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
            disabled={status !== '3d'}
            onClick={changeCamera}
            aria-label={'Câmera ' + mode + ' · mudar para ' + next}
            title={'Mudar para ' + next}
          >
            <Camera size={16} aria-hidden="true" />
            {compatibility ? '2D' : mode}
          </button>
          {onLiveMotion && (
            <button
              type="button"
              onClick={onLiveMotion}
              aria-label={motion ? 'Reduzir movimento' : 'Assistir em movimento'}
              title={motion ? 'Reduzir movimento' : 'Assistir em movimento'}
            >
              {motion ? <Pause size={16} /> : <Play size={16} />}
            </button>
          )}
          {turned && !compatibility && (
            <button type="button" aria-label="Restaurar câmera" title="Restaurar câmera" onClick={reset}>
              <RotateCcw size={15} />
            </button>
          )}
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
        <button
          type="button"
          className="af-full"
          title="Tela cheia · só o vídeo"
          aria-label="Tela cheia"
          disabled={status === 'loading'}
          onClick={(e) => {
            e.stopPropagation()
            video.enter()
          }}
        >
          <Maximize size={16} aria-hidden="true" /> Tela cheia
        </button>
        {video.active && (
          <div
            className="af-video-controls"
            data-visible={video.visible}
            onClick={(e) => e.stopPropagation()}
            onFocus={video.reveal}
          >
            {(onToggle || onLiveMotion) && (
              <button
                type="button"
                aria-label={(onToggle ? paused : !motion) ? 'Reproduzir' : 'Pausar'}
                onClick={() => {
                  ;(onToggle ?? onLiveMotion)?.()
                  video.reveal()
                }}
              >
                {(onToggle ? paused : !motion) ? <Play size={20} /> : <Pause size={20} />}
              </button>
            )}
            <button type="button" aria-label="Sair da tela cheia" data-exit-video onClick={video.leave}>
              <Minimize size={20} />
            </button>
          </div>
        )}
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
