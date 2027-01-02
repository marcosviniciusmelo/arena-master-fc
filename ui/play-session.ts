'use client'
import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { DuelCommand, DuelFrame } from '@/lib/duel-types'
import type { League, Match } from '@/lib/types'
import { HALF_TICKS, startArcade, stepArcade, type Arcade, type Pad, type Side } from '@/lib/arcade'
import { STEP_MS, LAST_TICK } from '@/lib/play-room'
import { createPlayClock, driveDue, predictionPads, type Movement } from '@/lib/play-timing'
import { createPlayInput } from '@/lib/play-input'
import { players } from './common'

const catalog = new Map(Object.entries(players))
type Session = {
  duelId?: string
  match: Match
  side: Side
  live?: League['live']
  leagueId: string
  watch?: boolean
  paused?: boolean
}
type Frame = {
  tick: number
  score: number[]
  possession: Side
  aerial: boolean
  runner: string
  stamina: number
  goal?: string
  rival: boolean
}
type Snapshot = {
  duel?: DuelFrame
  game: Arcade
  human: boolean[]
  motion?: Movement[]
  now: number
  phaseMs?: number
}

function frame(g: Arcade, side: Side, rival: boolean): Frame {
  const actor = g.players[g.selected[side]]
  return {
    tick: g.tick,
    score: [...g.score],
    possession: g.possession,
    aerial: !!g.aerial,
    runner: actor.id,
    stamina: Math.round(actor.stamina * 100) / 100,
    goal: g.restart > 0 ? g.events.findLast((e) => e.type === 'goal')?.player : undefined,
    rival,
  }
}

// A local friendly runs the same fixed-step engine as the league. In official games
// draw a short prediction between server snapshots, never submit a position or score.
export function usePlaySession({
  duelId,
  match,
  side,
  live,
  leagueId,
  watch = false,
  paused = false,
}: Session) {
  const input = useMemo(() => createPlayInput(side), [side])
  const game = useRef<Arcade | null>(null)
  const [duel, setDuel] = useState<DuelFrame>()
  const pending = useRef<DuelCommand | undefined>(undefined)
  const [working, wait] = useState(false)
  const request = (cmd: DuelCommand) => {
    if (working || pending.current) return
    input.clear()
    pending.current = cmd
    wait(true)
  }
  const [hud, setHud] = useState<Frame>()
  const [warning, warn] = useState('')
  const [started, start] = useState(false)
  const [ended, finish] = useState(false)
  const status = useRef({ paused })
  useLayoutEffect(() => {
    status.current = { paused }
  }, [paused])
  const initial = useRef(match)
  const { home } = match
  const round = live?.round,
    startsAt = live?.startsAt
  // Register the fixed-step update before the field starts painting frames.
  useLayoutEffect(() => {
    const device = Array.from(crypto.getRandomValues(new Uint32Array(3))).join('-')
    const official = round !== undefined || !!duelId
    let frozen = !!duelId
    const info = { leagueId, duelId, round, home, startsAt, device, compact: true }
    const rival = side === 1 ? 0 : 1
    let closed = false,
      last = performance.now(),
      accumulated = 0,
      raf = 0
    let lastSend = -Infinity,
      sending = false,
      hadControl = false,
      remote = false,
      previousPad: Pad | undefined
    let projected: [Pad | null, Pad | null] = [null, null]
    const pads: [Pad | null, Pad | null] = [null, null]
    let generation = 0
    const clock = createPlayClock()
    let correction: Arcade | undefined
    let running = official
    let shownHud: Frame | undefined
    let phase: DuelFrame | undefined
    let controller: AbortController | undefined
    const publish = (state: Arcade) => {
      if (watch) return
      const next = frame(state, side, remote)
      // Positions go straight to the renderer. React only needs visible HUD changes.
      if (
        !shownHud ||
        Math.floor((next.tick * STEP_MS) / 1000) !== Math.floor((shownHud.tick * STEP_MS) / 1000) ||
        next.runner !== shownHud.runner ||
        next.goal !== shownHud.goal ||
        next.rival !== shownHud.rival ||
        next.stamina !== shownHud.stamina ||
        next.possession !== shownHud.possession ||
        next.aerial !== shownHud.aerial ||
        next.score[0] !== shownHud.score[0] ||
        next.score[1] !== shownHud.score[1]
      ) {
        shownHud = next
        setHud(next)
      }
      if (state.tick >= LAST_TICK) finish(true)
    }
    game.current = null
    if (!official) {
      const { home, away, homeXI, awayXI } = initial.current
      game.current = startArcade(
        { home, away, homeXI, awayXI },
        catalog,
        Math.floor(Math.random() * 2147483646) + 1,
      )
      publish(game.current)
    }
    const post = (command: string, pad?: Pad, signal?: AbortSignal, operation?: DuelCommand) =>
      fetch(duelId ? '/api/duel' : '/api/play', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...info,
          command,
          input: pad,
          movement: pad?.action ? input.axes : undefined,
          ...operation,
        }),
        keepalive: command === 'release',
        signal,
      })
    function release() {
      if (!hadControl || !running) return
      hadControl = false
      previousPad = undefined
      void post('release').catch(() => {})
    }
    async function sync() {
      if (closed || sending || document.hidden || !running) return
      sending = true
      const sent = performance.now()
      lastSend = sent
      const epoch = generation
      const stale = () => closed || epoch !== generation
      const operation = pending.current
      pending.current = undefined
      const passive = watch || status.current.paused || frozen
      const entry = passive ? undefined : input.pending(sent)
      if (entry) entry.sent = true
      const pad = entry?.pad ?? input.axes
      if (!passive) {
        hadControl = true
        previousPad = { ...input.axes }
      }
      const abort = new AbortController()
      // Pause, substitute or resume may have already committed on the server.
      // Only cancel ordinary drive/watch requests on visibility changes.
      controller = operation ? undefined : abort
      const timeout = setTimeout(() => abort.abort(), 2400)
      try {
        const response = await post(
          passive ? 'watch' : 'drive',
          passive ? undefined : pad,
          abort.signal,
          operation,
        )
        if (stale()) return
        if (operation && (response.status === 409 || response.status === 400)) {
          const { error } = await response.json()
          if (!stale()) warn(error)
          return
        }
        if (response.status === 410 || response.status === 409) {
          running = false
          finish(true)
          return
        }
        if (response.status === 401 || response.status === 403) {
          running = false
          warn('Você não está mais no comando deste clube.')
          return
        }
        if (!response.ok) throw Error()
        const snap: Snapshot = await response.json()
        if (stale() || !snap.game) return
        warn('')
        if (snap.duel) {
          if (
            !phase ||
            phase.phase !== snap.duel.phase ||
            phase.until !== snap.duel.until ||
            phase.pausedBy !== snap.duel.pausedBy ||
            phase.pauses[0] !== snap.duel.pauses[0] ||
            phase.pauses[1] !== snap.duel.pauses[1]
          ) {
            phase = snap.duel
            setDuel(phase)
          }
          frozen = snap.duel.phase !== 'first' && snap.duel.phase !== 'second'
          if (frozen) {
            input.clear()
            previousPad = undefined
          }
          if (snap.duel.phase === 'finished') running = false
        }
        projected = predictionPads(snap.game, snap.human, snap.motion)
        remote = snap.human[rival]
        if (snap.game.tick >= LAST_TICK) running = false
        publish(snap.game)
        if (frozen || !running) {
          correction = undefined
          clock.reset()
          game.current = snap.game
        } else {
          clock.confirm(
            snap.game.tick,
            snap.phaseMs,
            sent,
            performance.now(),
            snap.duel?.phase === 'first' ? HALF_TICKS : LAST_TICK,
          )
          // Rebase before the next paint. A packet is captured immediately before its
          // input takes effect on the server, so replay a pending touch on that step.
          correction = snap.game
          input.confirm(snap.game.tick, entry)
        }
      } catch {
        if (!stale()) warn('Reconectando… A IA assume se a conexão cair.')
      } finally {
        if (entry && entry.at === undefined) input.discard(entry)
        if (operation && !closed) wait(false)
        clearTimeout(timeout)
        controller = undefined
        sending = false
        // Flush taps that arrived while the previous drive was in flight.
        if (!stale() && !frozen && !status.current.paused && input.pending(performance.now())) void sync()
      }
    }
    if (official && !watch)
      input.listen(() => {
        if (!status.current.paused && !frozen && !sending) void sync()
      })
    function update(now: number) {
      if (closed) return
      raf = requestAnimationFrame(update)
      const dt = Math.max(0, Math.min(500, now - last))
      last = now
      if (document.hidden) return
      const passive = status.current.paused || watch
      if (passive && hadControl) release()
      const pad = input.axes
      if (!official && !running && !passive && (pad.x || pad.y || pad.sprint || input.pending(now))) {
        running = true
        start(true)
      }
      if (!running) return
      if (official) {
        const elapsed = now - lastSend
        const due = frozen ? elapsed >= 155 : passive ? elapsed >= 245 : driveDue(previousPad, pad, elapsed)
        if (!sending && (pending.current || due || (!passive && !frozen && input.pending(now)))) void sync()
        if (frozen) return
      } else if (passive) return
      const g = correction ?? game.current
      if (!g) return
      correction = undefined
      if (!official) accumulated += dt
      const target = official
        ? clock.target(now)
        : Math.min(LAST_TICK, g.tick + Math.floor(accumulated / STEP_MS))
      const stepped = g.tick < target
      while (g.tick < target) {
        pads[rival] = projected[rival]
        pads[side] = passive ? projected[side] : input.step(g.tick + 1, official, now)
        stepArcade(g, pads)
        if (!official) accumulated -= STEP_MS
      }
      game.current = g
      if (!official && stepped) {
        publish(g)
        if (g.tick >= LAST_TICK) running = false
      }
    }
    const visibility = () => {
      last = performance.now()
      lastSend = -Infinity
      if (document.hidden) {
        generation++
        controller?.abort()
        release()
        input.clear()
        correction = undefined
        clock.reset()
      }
    }
    document.addEventListener('visibilitychange', visibility)
    window.addEventListener('pagehide', release)
    raf = requestAnimationFrame(update)
    return () => {
      closed = true
      input.listen()
      input.clear()
      controller?.abort()
      cancelAnimationFrame(raf)
      release()
      document.removeEventListener('visibilitychange', visibility)
      window.removeEventListener('pagehide', release)
    }
  }, [leagueId, duelId, round, startsAt, home, side, watch, input])
  return { game, input, hud, warning, started, ended, duel, request, working }
}
