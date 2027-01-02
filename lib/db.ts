import type { DuelRoom } from './duel-types'
import { MongoClient, MongoServerError, type Db } from 'mongodb'
import { mkdir, open, readFile, rename, unlink } from 'node:fs/promises'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
import type { PlayRoom } from './play-room'
import { isOwner } from './ownership'
import type { League, Summary } from './types'

type Connection = { client: MongoClient; db: Db }
const shared = globalThis as typeof globalThis & {
  arenaConnection?: Promise<Connection>
  arenaDemoStore?: Promise<Store>
}
const uri = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/?directConnection=true'

async function connect(): Promise<Connection> {
  const client = new MongoClient(uri, {
    serverSelectionTimeoutMS: process.env.MONGODB_URI ? 8000 : 1600,
    maxPoolSize: 15,
  })
  try {
    await client.connect()
    const db = client.db(process.env.MONGODB_DB || 'arena_futebol')
    await Promise.all([
      db.collection('sessions').createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
      db.collection('sessions').createIndex({ 'profile.email': 1 }),
      db.collection('push_devices').createIndex({ userId: 1, scope: 1 }),
      db.collection('push_devices').createIndex({ sessionId: 1 }),
      db.collection('login_codes').createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
      db.collection('login_limits').createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
      db.collection('leagues').createIndex({ deadline: 1 }),
      db.collection('leagues').createIndex({ duelDueAt: 1 }, { sparse: true }),
      db.collection('leagues').createIndex({ createdAt: -1 }),
    ])
    return { client, db }
  } catch (error) {
    await client.close()
    throw error
  }
}

export async function database() {
  shared.arenaConnection ??= connect().catch((error) => {
    delete shared.arenaConnection
    throw error
  })
  return (await shared.arenaConnection).db
}

export async function disconnect() {
  const connection = await shared.arenaConnection
  delete shared.arenaConnection
  delete shared.arenaDemoStore
  await connection?.client.close()
}

// One complete league per document. Both squads, both balances and the
// accepted offer are committed together, even on a standalone MongoDB.
type LeagueDoc = League & { _id: string }
type Grant = { _id: string }
type Local = { leagues: League[]; creators: string[] }
const localDir = path.resolve('.arena')
const localPath = path.join(localDir, 'demo.json')

async function readLocal(): Promise<Local> {
  try {
    return JSON.parse(await readFile(localPath, 'utf8'))
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { leagues: [], creators: [] }
    throw error
  }
}

// This path only runs for local demos without an explicit MongoDB URI.
async function writeLocal<T>(mutate: (data: Local) => T) {
  await mkdir(localDir, { recursive: true })
  const lockName = localPath + '.lock'
  for (let tries = 0; tries < 80; tries++) {
    const lock = await open(lockName, 'wx').catch((error) => {
      if (error.code !== 'EEXIST') throw error
    })
    if (!lock) {
      await delay(25)
      continue
    }
    try {
      const data = await readLocal()
      const value = mutate(data)
      const tmp = path.join(localDir, randomUUID() + '.tmp')
      await open(tmp, 'wx').then(async (file) => {
        try {
          await file.writeFile(JSON.stringify(data))
        } finally {
          await file.close()
        }
      })
      await rename(tmp, localPath)
      return value
    } finally {
      await lock.close()
      await unlink(lockName)
    }
  }
  throw new Error('Demonstração ocupada.')
}

export class Store {
  private readonly leagues
  private readonly grants

  constructor(db: Db | null, demo: boolean) {
    if (!db && !demo) throw new Error('MongoDB obrigatório.')
    this.leagues = db?.collection<LeagueDoc>(demo ? 'demo_leagues' : 'leagues')
    this.grants = db?.collection<Grant>(demo ? 'demo_creators' : 'creators')
  }

  async get(id: string): Promise<League | null> {
    if (!this.leagues) return (await readLocal()).leagues.find((l) => l.id === id) || null
    return this.leagues.findOne<League>({ _id: id }, { projection: { _id: 0 } })
  }

  async add(league: League) {
    if (!this.leagues)
      return writeLocal((data) => {
        if (data.leagues.some((l) => l.id === league.id)) return false
        data.leagues.unshift(league)
        return true
      })
    try {
      await this.leagues.insertOne({ ...league, _id: league.id })
      return true
    } catch (error) {
      if (error instanceof MongoServerError && error.code === 11000) return false
      throw error
    }
  }

  async replace(version: number, league: League) {
    if (!this.leagues)
      return writeLocal((data) => {
        const index = data.leagues.findIndex(
          (l) => l.id === league.id && l.version === version && l.playRevision === league.playRevision,
        )
        if (index < 0) return false
        data.leagues[index] = league
        return true
      })
    const result = await this.leagues.replaceOne(
      { _id: league.id, version, playRevision: league.playRevision ?? { $exists: false } },
      league,
    )
    return result.matchedCount === 1
  }

  // Only read the live fixture and one pitch on the hot path. Do not fetch league history or offers.
  async forPlay(id: string, round: number, home: string) {
    if (!this.leagues) return this.get(id)
    return this.leagues.findOne<Pick<League, 'version' | 'live' | 'plays' | 'teams' | 'rounds'>>(
      { _id: id },
      {
        projection: {
          _id: 0,
          version: 1,
          live: 1,
          'teams.clubId': 1,
          'teams.manager.id': 1,
          rounds: { $elemMatch: { number: round } },
          ['plays.' + home]: 1,
        },
      },
    )
  }

  // Other fixtures can progress concurrently. A final whistle or change of managers wins
  // over stale input. Incrementing a private revision keeps pads out of the public SSE clock.
  async savePlay(id: string, version: number, round: number, home: string, room: PlayRoom) {
    const prior = room.revision
    const next = { ...room, revision: prior + 1 }
    // Publish the new clock once. Managers on other pitches keep independent
    // end times and normal input packets never invalidate the public feed.
    const end = prior === 0 ? room.playEndsAt : undefined
    if (!this.leagues)
      return writeLocal((data) => {
        const league = data.leagues.find(
          (l) => l.id === id && l.version === version && l.live?.round === round,
        )
        if (!league || (league.plays?.[home]?.revision ?? 0) !== prior) return false
        ;(league.plays ??= {})[home] = next
        league.playRevision = (league.playRevision ?? 0) + 1
        if (end !== undefined && league.live) {
          league.deadline = league.live.endsAt = Math.max(league.live.endsAt, end)
          league.version++
        }
        return true
      })
    const key = 'plays.' + home
    const result = await this.leagues.updateOne(
      {
        _id: id,
        version,
        'live.round': round,
        [key + '.revision']: prior || { $exists: false },
      },
      {
        $set: { [key]: next },
        $inc: { playRevision: 1, ...(end !== undefined && { version: 1 }) },
        ...(end !== undefined && { $max: { 'live.endsAt': end, deadline: end } }),
      },
    )
    return result.matchedCount === 1
  }

  async forDuel(id: string, key: string) {
    if (!this.leagues) return this.get(id)
    return this.leagues.findOne<Pick<League, 'version' | 'duelRooms' | 'teams'>>(
      { _id: id },
      {
        projection: { _id: 0, version: 1, 'teams.manager.id': 1, 'teams.clubId': 1, ['duelRooms.' + key]: 1 },
      },
    )
  }

  // Heartbeats update one pitch, without invalidating every participant's league feed.
  async saveDuel(id: string, key: string, version: number, room: DuelRoom, deadline: number) {
    const next = { ...room, revision: room.revision + 1 }
    if (!this.leagues)
      return writeLocal((data) => {
        const league = data.leagues.find((l) => l.id === id && l.version === version)
        if (!league?.duelRooms || league.duelRooms[key]?.revision !== room.revision) return false
        league.duelRooms[key] = next
        league.duelDueAt = Math.min(league.duelDueAt ?? Infinity, deadline)
        league.playRevision = (league.playRevision ?? 0) + 1
        return true
      })
    const path = 'duelRooms.' + key
    const result = await this.leagues.updateOne(
      { _id: id, version, [path + '.revision']: room.revision },
      { $set: { [path]: next }, $inc: { playRevision: 1 }, $min: { duelDueAt: deadline } },
    )
    return result.matchedCount === 1
  }

  async list(userId?: string): Promise<Summary[]> {
    const leagues = this.leagues
      ? await this.leagues
          .find(
            {},
            {
              projection: { id: 1, name: 1, status: 1, ownerId: 1, 'coOwners.id': 1, 'teams.manager.id': 1 },
              sort: { createdAt: -1 },
            },
          )
          .toArray()
      : (await readLocal()).leagues
    return leagues.map(({ id, name, status, teams, ownerId, coOwners }) => ({
      id,
      name,
      status,
      count: teams.length,
      joined: isOwner({ ownerId, coOwners }, userId) || teams.some((t) => t.manager.id === userId),
    }))
  }

  async due(now: number) {
    if (!this.leagues) {
      return (await readLocal()).leagues
        .filter(
          (l) =>
            (l.deadline !== null && l.deadline <= now) || (l.duelDueAt !== undefined && l.duelDueAt <= now),
        )
        .map((l) => l.id)
    }
    const docs = await this.leagues
      .find({ $or: [{ deadline: { $lte: now } }, { duelDueAt: { $lte: now } }] }, { projection: { _id: 1 } })
      .toArray()
    return docs.map((doc) => doc._id)
  }

  async setCreator(email: string, granted: boolean) {
    if (!this.grants)
      return writeLocal((data) => {
        data.creators = data.creators.filter((c) => c !== email)
        if (granted) data.creators.push(email)
      })
    if (granted)
      await this.grants.updateOne({ _id: email }, { $setOnInsert: { _id: email } }, { upsert: true })
    else await this.grants.deleteOne({ _id: email })
  }

  async creators(): Promise<string[]> {
    if (!this.grants) return (await readLocal()).creators.sort()
    return (await this.grants.find().sort({ _id: 1 }).toArray()).map((g) => g._id)
  }

  async mayCreate(email: string) {
    if (!this.grants) return (await readLocal()).creators.includes(email)
    return !!(await this.grants.findOne({ _id: email }))
  }
}

export function storeFor(demo: boolean) {
  if (!demo) return database().then((db) => new Store(db, false))
  shared.arenaDemoStore ??= database()
    .then((db) => new Store(db, true))
    .catch((error) => {
      if (process.env.MONGODB_URI) {
        delete shared.arenaDemoStore
        throw error
      }
      console.warn('MongoDB indisponível. Demonstração local em .arena/demo.json.')
      return new Store(null, true)
    })
  return shared.arenaDemoStore
}
