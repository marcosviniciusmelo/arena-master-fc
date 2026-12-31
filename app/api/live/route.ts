import type { NextRequest } from 'next/server'
import { mode, validId } from '@/lib/auth'
import { storeFor } from '@/lib/db'
import { refresh, visibleLeague } from '@/lib/server'
import type { League, LivePulse } from '@/lib/types'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

type Listener = (chunk: Uint8Array | null) => void
type Room = { listeners: Set<Listener>; timer?: ReturnType<typeof setTimeout>; current?: League }
const rooms = new Map<string, Room>()
const encoder = new TextEncoder()

// One clock per watched league per instance. MongoDB is the authority across instances.
// A match is immutable from kickoff until the deadline, so no per-viewer database polling.
async function broadcast(key: string, room: Room, id: string, demo: boolean) {
  let wait = 1500
  try {
    const last = room.current
    const league =
      last?.live && Date.now() < last.live.endsAt ? last : await refresh(await storeFor(demo), id)
    if (rooms.get(key) !== room) return
    room.current = league
    const now = Date.now()
    const pulse: LivePulse = { version: league.version, serverNow: now }
    if (league.live) {
      const { round, startsAt, endsAt } = league.live
      const current = visibleLeague(league, null, now).rounds.find((r) => r.number === round)
      pulse.round = round
      pulse.games = current?.matches.map(({ home, goals, events }) => ({ home, goals, events }))
      const duration = endsAt - startsAt
      const minute = Math.floor(((now - startsAt) * 90) / duration)
      wait = Math.max(25, Math.min(endsAt, startsAt + Math.ceil(((minute + 1) * duration) / 90)) - now)
    } else if (league.deadline) {
      wait = Math.min(wait, Math.max(25, league.deadline - now))
    }
    const chunk = encoder.encode('data: ' + JSON.stringify(pulse) + '\n\n')
    for (const send of room.listeners) send(chunk)
    if (league.status === 'finished') {
      for (const send of room.listeners) send(null)
      return
    }
  } catch {
    // The client automatically reconnects. Never stream server errors or the private league document.
    for (const send of room.listeners) send(null)
    return
  }
  if (rooms.get(key) === room) room.timer = setTimeout(() => void broadcast(key, room, id, demo), wait)
}

export function GET(req: NextRequest) {
  const { demo, emailAuth } = mode(req)
  const id = req.nextUrl.searchParams.get('leagueId')
  if ((!demo && !emailAuth) || !validId(id) || req.headers.get('sec-fetch-site') === 'cross-site')
    return new Response(null, { status: 204 })
  const key = (demo ? 'demo:' : 'game:') + id
  let dispose = () => {}
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      let closed = false
      const existing = rooms.get(key)
      const room: Room = existing || { listeners: new Set() }
      const send: Listener = (chunk) => {
        if (closed) return
        if (!chunk || (controller.desiredSize ?? 0) < -4) {
          dispose()
          return
        }
        try {
          controller.enqueue(chunk)
        } catch {
          dispose()
        }
      }
      dispose = () => {
        if (closed) return
        closed = true
        room.listeners.delete(send)
        req.signal.removeEventListener('abort', dispose)
        if (!room.listeners.size && rooms.get(key) === room) {
          clearTimeout(room.timer)
          rooms.delete(key)
        }
        try {
          controller.close()
        } catch {}
      }
      if (req.signal.aborted) {
        dispose()
        return
      }
      req.signal.addEventListener('abort', dispose, { once: true })
      room.listeners.add(send)
      send(encoder.encode('retry: 2000\n\n'))
      if (!existing) {
        rooms.set(key, room)
        void broadcast(key, room, id, demo)
      }
    },
    cancel() {
      dispose()
    },
  })
  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-store, no-transform',
      'X-Accel-Buffering': 'no',
    },
  })
}
