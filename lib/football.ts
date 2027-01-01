import { randomUUID } from 'node:crypto'
import { database } from './db'
import clubs from '../data/clubs.json'
import type { Club, Position } from './types'

export const footballIds: Record<string, number> = {
  'real-madrid': 541,
  barcelona: 529,
  'man-city': 50,
  liverpool: 40,
  arsenal: 42,
  bayern: 157,
  psg: 85,
  inter: 505,
  'man-united': 33,
  chelsea: 49,
  atletico: 530,
  dortmund: 165,
  milan: 489,
  juventus: 496,
  napoli: 492,
  leverkusen: 168,
  newcastle: 34,
  'aston-villa': 66,
  tottenham: 47,
  roma: 497,
  atalanta: 499,
  villarreal: 533,
  betis: 543,
  'real-sociedad': 548,
  leipzig: 173,
  stuttgart: 172,
  marseille: 81,
  monaco: 91,
  sporting: 228,
  benfica: 211,
  porto: 212,
  galatasaray: 645,
}

type FootballPlayer = {
  id: string
  name: string
  position: Position
  number: number | null
  photo: string
  age?: number
}
type Squad = { logo: string; players: FootballPlayer[] }
type Snapshot = Squad & { fetchedAt: number }
export type FootballResult = Squad & {
  configured: boolean
  source: 'api-football' | 'local'
  fetchedAt: number | null
  stale: boolean
  warning?: string
}
const minute = 60_000
const day = minute * 1440
type CacheRow = { _id: string; until?: number; snapshot?: Snapshot; lease?: string }
export interface FootballCache {
  read(id: string): Promise<CacheRow | null>
  acquire(id: string, lease: string, now: number): Promise<boolean>
  finish(id: string, lease: string, until: number, snapshot?: Snapshot): Promise<void>
  pause(until: number): Promise<void>
}

async function mongoCache(): Promise<FootballCache> {
  const table = (await database()).collection<CacheRow>('football_squads')
  return {
    read: (id) => table.findOne({ _id: id }),
    async acquire(id, lease, now) {
      // One refresh across server instances. An interrupted lease expires by itself.
      try {
        const result = await table.updateOne(
          { _id: id, until: { $not: { $gt: now } } },
          { $set: { lease, until: now + 30_000 } },
          { upsert: true },
        )
        return !!(result.matchedCount || result.upsertedCount)
      } catch (err) {
        if ((err as { code?: number }).code === 11000) return false
        throw err
      }
    },
    async finish(id, lease, until, snapshot) {
      await table.updateOne(
        { _id: id, lease },
        { $set: snapshot ? { until, snapshot } : { until }, $unset: { lease: '' } },
      )
    },
    async pause(until) {
      await table.updateOne({ _id: 'quota' }, { $max: { until } }, { upsert: true })
    },
  }
}

const positionMap = new Map<string, Position>([
  ['goalkeeper', 'GOL'],
  ['defender', 'DEF'],
  ['midfielder', 'MEI'],
  ['attacker', 'ATA'],
  ['forward', 'ATA'],
])
function parseSquad(data: unknown, teamId: number): Squad {
  const row = Array.isArray(data) && data.length === 1 && data[0]
  if (
    row?.team?.id !== teamId ||
    !Array.isArray(row.players) ||
    !row.players.length ||
    row.players.length > 150
  ) {
    throw new Error('Elenco inválido')
  }
  const seen = new Set<number>()
  // Build only canonical CDN URLs. Never pass through an arbitrary URL from the provider.
  const media = 'https://media.api-sports.io/football/'
  const players: FootballPlayer[] = []
  for (const p of row.players) {
    const position = typeof p?.position === 'string' && positionMap.get(p.position.trim().toLowerCase())
    if (
      !position ||
      !Number.isSafeInteger(p.id) ||
      p.id < 1 ||
      seen.has(p.id) ||
      typeof p.name !== 'string' ||
      !p.name.trim() ||
      p.name.length > 120
    ) {
      throw new Error('Jogador inválido')
    }
    seen.add(p.id)
    players.push({
      id: String(p.id),
      name: p.name.trim(),
      position,
      number: Number.isInteger(p.number) && p.number > 0 && p.number < 1000 ? p.number : null,
      photo: media + 'players/' + p.id + '.png',
      age: Number.isInteger(p.age) && p.age > 0 && p.age < 100 ? p.age : undefined,
    })
  }
  return { logo: media + 'teams/' + teamId + '.png', players }
}

async function refresh(
  club: Club,
  key: string,
  cache: FootballCache,
  request: typeof fetch,
  now: () => number,
  local: FootballResult,
): Promise<FootballResult> {
  const id = club.id
  const fresh = (s: Snapshot): FootballResult => ({
    configured: true,
    source: 'api-football',
    stale: false,
    ...s,
  })
  const cached = (await cache.read(id))?.snapshot
  if (cached && cached.fetchedAt + day > now()) return fresh(cached)
  const fallback = cached
    ? { ...fresh(cached), stale: true, warning: 'Exibindo a última atualização disponível.' }
    : local
  const lease = randomUUID()
  try {
    if (((await cache.read('quota'))?.until ?? 0) > now() || !(await cache.acquire(id, lease, now())))
      return fallback
    const team = footballIds[id]
    const response = await request('https://v3.football.api-sports.io/players/squads?team=' + team, {
      headers: { 'x-apisports-key': key },
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(7000),
    })
    const data = response.ok ? await response.json() : null
    const errors = Object.keys(data?.errors ?? {})
    const limited =
      response.status === 429 ||
      response.status === 401 ||
      response.status === 403 ||
      errors.some((e) => /ratelimit|requests|quota|token|access/i.test(e))
    if (limited || response.headers.get('x-ratelimit-requests-remaining') === '0') {
      const retry = Number(response.headers.get('retry-after')) || 0
      await cache.pause(now() + Math.min(day, Math.max(60 * minute, retry * 1000)))
    }
    if (!response.ok || errors.length || data?.paging?.total > 1) throw new Error('Resposta indisponível')
    const snapshot = { ...parseSquad(data?.response, team), fetchedAt: now() }
    await cache.finish(id, lease, snapshot.fetchedAt + day, snapshot)
    return fresh(snapshot)
  } catch {
    await cache.finish(id, lease, now() + 15 * minute).catch(() => {})
    return fallback
  }
}

export function footballService(getCache = mongoCache, request: typeof fetch = fetch, now = Date.now) {
  const inFlight = new Map<string, Promise<FootballResult>>()
  return async function readSquad(id: string): Promise<FootballResult | null> {
    const club = (clubs as Club[]).find((c) => c.id === id)
    if (!club || !Object.hasOwn(footballIds, id)) return null
    const key = process.env.API_FOOTBALL_KEY?.trim()
    const local: FootballResult = {
      source: 'local',
      fetchedAt: null,
      configured: !!key,
      stale: !!key,
      logo: club.logo,
      players: club.players.map(({ id, name, position, photo, number }) => ({
        id,
        name,
        position,
        photo,
        number: number || null,
      })),
      ...(key && { warning: 'Atualização indisponível. Exibindo o catálogo local.' }),
    }
    if (!key) return local
    const pending = inFlight.get(id)
    if (pending) return pending
    const task = getCache()
      .then((cache) => refresh(club, key, cache, request, now, local))
      .catch(() => local)
      .finally(() => inFlight.delete(id))
    inFlight.set(id, task)
    return task
  }
}

export const realSquad = footballService()
