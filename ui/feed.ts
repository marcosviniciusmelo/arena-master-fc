'use client'
import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react'
import type { State, LivePulse } from '@/lib/types'

// EventSource sends only public match updates. On a new league version (including a
// kickoff or the final whistle), reload the full, viewer-specific state with its offers.
export function useLeagueFeed(
  state: State | null,
  setState: Dispatch<SetStateAction<State | null>>,
  reload: (id?: string, action?: undefined, background?: boolean) => Promise<boolean>,
  offset: number,
) {
  const [reconnecting, disconnect] = useState(false)
  const id = state?.league?.id
  const version = state?.league?.version
  const status = state?.league?.status
  const live = state?.league?.live
  const deadline = state?.league?.deadline
  const playing = !!state?.league?.duels?.some((d) => d.status === 'playing')
  const active = !!state
  const connected = !!(state?.emailAuth || state?.demo)
  const lastMessage = useRef(0)
  const drift = useRef(offset)
  useEffect(() => {
    drift.current = offset
  }, [offset])
  useEffect(() => {
    if (!active) return
    let stream: EventSource | undefined
    let stopped = false
    let pending = false
    let check: ReturnType<typeof setTimeout> | undefined
    const read = async () => {
      if (stopped || pending || document.hidden) return
      pending = true
      const ok = await reload(id, undefined, true)
      pending = false
      if (!stopped) disconnect(!ok)
    }
    function open() {
      if (
        stopped ||
        document.hidden ||
        !id ||
        !connected ||
        status === 'finished' ||
        typeof EventSource === 'undefined'
      )
        return
      const source = new EventSource('/api/live?leagueId=' + encodeURIComponent(id))
      stream = source
      source.onmessage = ({ data }) => {
        if (stopped || source !== stream) return
        const pulse: LivePulse = JSON.parse(data)
        lastMessage.current = Date.now()
        disconnect(false)
        if (pulse.version !== (version ?? 0)) {
          if (pulse.version > (version ?? 0)) void read()
          return
        }
        if (!pulse.games || pulse.round !== live?.round) return
        // Ignore a buffered SSE message arriving after a newer HTTP snapshot.
        setState((prev) => {
          const league = prev?.league
          if (
            !prev ||
            !league ||
            league.id !== id ||
            league.version !== pulse.version ||
            league.live?.round !== pulse.round ||
            (prev.serverNow ?? 0) > pulse.serverNow
          )
            return prev
          const rounds = league.rounds.map((r) =>
            r.number !== pulse.round
              ? r
              : {
                  ...r,
                  matches: r.matches.map((m) => {
                    const update = pulse.games?.find((g) => g.home === m.home)
                    return update
                      ? { ...m, events: update.events, goals: update.goals, interactive: update.interactive }
                      : m
                  }),
                },
          )
          return { ...prev, serverNow: pulse.serverNow, league: { ...league, rounds } }
        })
      }
      source.onerror = () => {
        if (!stopped && stream === source && live) disconnect(true)
      }
    }
    function resume() {
      stream?.close()
      stream = undefined
      lastMessage.current = 0
      if (!document.hidden) {
        void read()
        open()
      }
    }
    open()
    const timer = setInterval(
      () => {
        const age = Date.now() - lastMessage.current
        if ((!live && !playing) || age > 5300) void read()
      },
      live ? 1800 : 12000,
    )
    if (deadline)
      check = setTimeout(() => void read(), Math.max(25, deadline - Date.now() - drift.current + 60))
    document.addEventListener('visibilitychange', resume)
    window.addEventListener('online', resume)
    return () => {
      stopped = true
      stream?.close()
      clearInterval(timer)
      clearTimeout(check)
      document.removeEventListener('visibilitychange', resume)
      window.removeEventListener('online', resume)
    }
  }, [active, id, version, status, live?.round, playing, deadline, connected, reload, setState])
  // Periodic resynchronization also covers unusual device clocks and buffering proxies.
  useEffect(() => {
    if (!live) return
    const timer = setInterval(() => {
      if (!document.hidden) void reload(id, undefined, true)
    }, 30000)
    return () => clearInterval(timer)
  }, [id, live?.round, reload])
  return reconnecting
}
