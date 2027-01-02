import type { Duel, DuelAction, DuelRoom } from './duel-types'
import type { PlayRoom } from './play-room'
export type Position = 'GOL' | 'DEF' | 'MEI' | 'ATA'
export type Player = {
  id: string
  name: string
  shortName: string
  position: Position
  number: number
  value: number
  photo: string
  rating: number
  valueDate?: string | null
  cutout?: boolean
  heightCm?: number
  weightKg?: number
  foot?: 'left' | 'right' | 'both'
}
export type Club = {
  id: string
  name: string
  code: string
  country: string
  logo: string
  players: Player[]
}
export type Manager = { id: string; name: string }
export type User = Manager & { email: string; picture?: string; admin: boolean; canCreate: boolean }
export type Style = 'balanced' | 'attack' | 'defense' | 'counter' | 'press'
export type Team = {
  ai?: boolean
  clubId: string
  manager: Manager
  cash: number
  players: string[]
  lineup: string[]
  formation?: string
  style?: Style
}
export type Goal = { team: string; player: string; minute: number }
export type MatchEvent = Goal & {
  type:
    | 'goal'
    | 'save'
    | 'miss'
    | 'corner'
    | 'tackle'
    | 'chance'
    | 'pass'
    | 'through'
    | 'longshot'
    | 'cross'
    | 'shot'
  target?: string
  assist?: string
  save?: { kind: 'catch' | 'parry'; height: number; offset: number }
}
export type MatchSide = { lineup: string[]; formation: string; style: Style }
export type Match = {
  home: string
  away: string
  interactive?: boolean
  playEndsAt?: number
  hg?: number
  ag?: number
  goals?: Goal[]
  events?: MatchEvent[]
  homeXI?: MatchSide
  awayXI?: MatchSide
  winner?: string
  penalties?: [number, number]
}
export type LeagueFormat = 'groups' | 'points'
export type Prize = { clubId: string; amount: number; reason: string }
export type Round = {
  number: number
  label: string
  stage: 'league' | 'knockout' | 'final'
  matches: Match[]
  playedAt?: number
  prizes?: Prize[]
}
export type LivePulse = {
  version: number
  serverNow: number
  round?: number
  games?: Pick<Match, 'home' | 'goals' | 'events' | 'interactive'>[]
}
export type Offer = {
  id: string
  from: string
  to: string
  give: string[]
  want: string[]
  money: number
  status: 'pending' | 'accepted' | 'declined' | 'cancelled' | 'expired' | 'countered' | 'outbid'
  createdAt: number
  updatedAt?: number
  parentId?: string
  bidId?: string
  outbidBy?: string
  notifyClubs?: string[] // Eligible third-party clubs at acceptance, absent for legacy deals.
  seenBy?: string[]
  seller?: string
}
// team references use club IDs. money > 0 means sender pays. Timestamps are epoch ms.
export type League = {
  // Seasons created before selectable formats retain the original league + playoffs.
  format?: LeagueFormat
  winPrize?: number
  drawPrize?: number
  // Missing on unrestricted leagues, including seasons created before club selection.
  allowedClubIds?: string[]
  fillAI?: boolean
  lockedClubIds?: string[] // owner-only projection for edits before kickoff
  season?: number // Starts at 1 for leagues without a recorded restart.
  restartBlocked?: boolean // Owner-only projection, never persisted.
  groups?: string[][]
  id: string
  name: string
  // ownerId holds the principal role, including in tournaments created before co-ownership.
  ownerId: string
  coOwners?: Manager[]
  removedManagerIds?: string[] // private, persisted
  joinBlocked?: boolean // viewer-specific, response only
  budget: number
  windowHours: number
  bidMinutes?: number
  createdAt: number
  status: 'lobby' | 'open' | 'closed' | 'finished'
  deadline: number | null
  teams: Team[]
  rounds: Round[]
  live?: { round: number; startsAt: number; endsAt: number; remaining: 1 | 2 }
  // An active participant keeps control until the current final whistle.
  stageEnd?: { last: number; after: 'wait' | 'play' }
  offers: Offer[]
  // Server-only state for the current round. Never sent in the league feed.
  duels?: Duel[]
  duelRooms?: Record<string, DuelRoom>
  duelDueAt?: number
  plays?: Record<string, PlayRoom>
  playRevision?: number
  champion?: string
  version: number
}
export type Action =
  | DuelAction
  | { type: 'edit'; allowedClubIds?: string[]; format: LeagueFormat; winPrize?: number; drawPrize?: number }
  | { type: 'join'; clubId: string }
  | { type: 'switch'; clubId: string }
  | { type: 'transfer'; userId: string }
  | { type: 'addParticipant'; manager: Manager; clubId: string }
  | { type: 'addOwner'; manager: Manager }
  | { type: 'removeParticipant' | 'removeOwner'; userId: string }
  | { type: 'leave' | 'start' | 'close' | 'closeMarket' | 'startGames' | 'reopen' }
  | { type: 'restart'; version: number }
  | { type: 'endStage'; scope: 'round' | 'stage'; after: 'wait' | 'play'; round: number; version: number }
  | { type: 'lineup'; players: string[]; formation?: string; style?: Style }
  | {
      type: 'offer'
      direct?: boolean
      to: string
      give: string[]
      want: string[]
      money: number
      parentId?: string
      bidId?: string
    }
  | { type: 'accept' | 'decline' | 'cancel'; offerId: string }
export type Create = {
  type: 'create'
  allowedClubIds?: string[]
  format?: LeagueFormat
  winPrize?: number
  drawPrize?: number
  name: string
  budget: number
  windowHours: number
  bidMinutes?: number
  clubId: string
}
export type RequestAction =
  | Exclude<Action, { type: 'addParticipant' | 'addOwner' }>
  | { type: 'addParticipant'; email: string; clubId: string }
  | { type: 'addOwner'; email: string }
  | { type: 'addOwner'; userId: string }
  | Create
  | { type: 'grant'; email: string }
  | { type: 'revoke'; email: string }
  | { type: 'transfer'; email: string }
  | { type: 'readAlerts'; offerIds: string[] }
export type Summary = Pick<League, 'id' | 'name' | 'status'> & { count: number; joined: boolean }
export type State = {
  serverNow?: number
  user: User | null
  league: League | null
  leagues: Summary[]
  demo: boolean
  personas?: Manager[]
  creators?: string[]
  emailAuth: boolean
  mailtrap?: boolean
}
