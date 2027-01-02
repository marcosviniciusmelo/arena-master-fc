'use client'
import type { useOfferPush } from './push-settings'
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import {
  ArrowRight,
  Camera,
  ChevronRight,
  Search,
  X,
  Check,
  LoaderCircle,
  UserRound,
  Shirt,
  LayoutGrid,
  List,
} from 'lucide-react'
import type {
  Club,
  League,
  Manager,
  Match,
  Player,
  Position,
  RequestAction,
  State,
  Team,
  Offer,
} from '@/lib/types'
import data from '@/data/clubs.json'
import sync from '@/data/sync.json'
import media from '@/data/media.json'
import { euros } from '@/lib/money'

export const clubs = data as Club[]
export const club: Record<string, Club> = Object.fromEntries(clubs.map((c) => [c.id, c]))
export const players: Record<string, Player> = Object.fromEntries(
  clubs.flatMap((c) => c.players.map((p) => [p.id, p])),
)
export const positions: Position[] = ['GOL', 'DEF', 'MEI', 'ATA']
export const positionNames = { GOL: 'Goleiro', DEF: 'Defensor', MEI: 'Meio-campista', ATA: 'Atacante' }
export const leagueStatus = {
  lobby: 'Inscrições abertas',
  open: 'Mercado aberto',
  closed: 'Mercado fechado',
  finished: 'Encerrado',
}
export const roster = (t: Team) =>
  t.players
    .map((id) => players[id])
    .filter(Boolean)
    .sort((a, b) => b.rating - a.rating || b.value - a.value)
export const total = (t: Team) => roster(t).reduce((s, p) => s + p.value, 0)
export const date = (d: Date | number | string) =>
  new Date(d).toLocaleDateString('pt-BR', { timeZone: 'UTC' })
export const snapshot = date(sync.snapshotDate)
export const initials = (m: Manager) =>
  m.name
    .split(/\s+/)
    .slice(0, 2)
    .map((n) => n[0])
    .join('')
    .toUpperCase()
export { euros }
export type View = 'home' | 'squad' | 'market' | 'league' | 'clubs' | 'live'
export type RoundSummary = { kind: 'rounds'; first: number; revealed?: boolean }
export type Modal =
  | { kind: 'play'; duelId?: string; match: Match; clubId: string; live?: League['live'] }
  | RoundSummary
  | { kind: 'replay'; match: Match; label: string; back?: RoundSummary; practice?: boolean }
  | {
      kind:
        | 'friendly'
        | 'profile'
        | 'leagues'
        | 'create'
        | 'join'
        | 'rules'
        | 'control'
        | 'members'
        | 'invite'
        | 'admin'
        | 'notifications'
    }
  | { kind: 'inbox'; offerId?: string }
  | { kind: 'player'; id: string }
  | { kind: 'offer'; target?: string; give?: string; want?: string; counter?: Offer; bid?: Offer }
  | { kind: 'print'; team: Team }
export type Command = RequestAction | { type: 'demo'; userId: string } | { type: 'logout' }
export type Game = {
  push: ReturnType<typeof useOfferPush>
  state: State
  league: League
  mine?: Team
  team: Team
  busy: boolean
  incoming: number
  offset: number
  reconnecting: boolean
  inspect: (id: string) => void
  motion: boolean
  systemReduced: boolean
  setMotion: (enabled: boolean) => void
  tab: string
  go: (view: View, tab?: string) => void
  show: (modal: Modal | null) => void
  visit: (team: Team) => void
  toast: (message: string) => void
  act: (action: Command, msg?: string) => Promise<boolean>
  switchLeague: (id: string) => void
}
export const Context = createContext<Game | null>(null)
export const useGame = () => useContext(Context)!

// Club names and badges are separate targets even inside a player card or a replay control.
export function ClubLink({
  id,
  children,
  className = '',
  inline = false,
}: {
  id: string
  children: ReactNode
  className?: string
  inline?: boolean
}) {
  const { inspect } = useGame()
  const label = 'Ver clube · ' + club[id].name
  const attrs = { className: 'club-link ' + className, 'aria-label': label, title: label }
  if (inline)
    return (
      <span
        {...attrs}
        role="link"
        tabIndex={0}
        onClick={(e) => {
          e.stopPropagation()
          e.preventDefault()
          inspect(id)
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.stopPropagation()
            e.preventDefault()
            inspect(id)
          }
        }}
      >
        {children}
      </span>
    )
  return (
    <button type="button" {...attrs} onClick={() => inspect(id)}>
      {children}
    </button>
  )
}
const alternate = media as Record<string, string>
type Photo = Pick<Player, 'name' | 'photo' | 'cutout'> & { backup?: string; number?: number | null }
function ImageWithBackup({
  src,
  backup,
  name,
  size,
  crest = false,
  code,
  shirt,
}: {
  src: string
  backup?: string
  name: string
  size?: number
  crest?: boolean
  code?: string
  shirt?: number | null
}) {
  const [index, setIndex] = useState(0)
  const url = [...new Set([src, backup, alternate[src], backup && alternate[backup]].filter(Boolean))][index]
  if (!url)
    return crest ? (
      <span role="img" aria-label={name} className="crest crest-text">
        {code}
      </span>
    ) : (
      <span role="img" aria-label={name + ' · Foto indisponível'} className="portrait silhouette">
        {shirt ? (
          <>
            <Shirt strokeWidth={1.35} fill="currentColor" />
            <b>{shirt}</b>
          </>
        ) : (
          <UserRound />
        )}
      </span>
    )
  return (
    <img
      alt={name}
      width={size}
      height={size}
      className={crest ? 'crest' : 'portrait'}
      referrerPolicy="no-referrer"
      src={url}
      decoding="async"
      loading={crest ? 'eager' : 'lazy'}
      onError={() => setIndex(index + 1)}
    />
  )
}
export function Crest({ id, size = 36, src }: { id: string; size?: number; src?: string }) {
  const c = club[id]
  return c ? (
    <ImageWithBackup
      key={src || c.logo}
      name={c.name}
      code={c.code}
      crest
      src={src || c.logo}
      backup={c.logo}
      size={size}
    />
  ) : null
}
export function Portrait({ p }: { p: Photo }) {
  return (
    <ImageWithBackup key={p.photo + p.name} name={p.name} src={p.photo} backup={p.backup} shirt={p.number} />
  )
}
export function BadgePortrait({
  p,
  clubId,
  logo,
  link = false,
}: {
  p: Photo
  clubId: string
  logo?: string
  link?: boolean
}) {
  return (
    <span className="badge-portrait" data-club={clubId}>
      <span className={p.cutout ? 'face zoom-portrait' : 'face'}>
        <Portrait p={p} />
      </span>
      {link ? (
        <ClubLink inline id={clubId} className="badge-icon">
          <Crest id={clubId} size={23} src={logo} />
        </ClubLink>
      ) : (
        <span className="badge-icon">
          <Crest id={clubId} size={23} src={logo} />
        </span>
      )}
    </span>
  )
}
export function ViewChoice({ grid, change }: { grid: boolean; change: (grid: boolean) => void }) {
  return (
    <div className="view-choice" role="group" aria-label="Visualização">
      <button
        aria-label="Ver em cartões"
        title="Ver em cartões"
        aria-pressed={grid}
        onClick={() => change(true)}
      >
        <LayoutGrid size={17} />
      </button>
      <button
        aria-label="Ver em lista"
        title="Ver em lista"
        aria-pressed={!grid}
        onClick={() => change(false)}
      >
        <List size={19} />
      </button>
    </div>
  )
}
export function Print({ team }: { team: Team }) {
  const { show } = useGame()
  return (
    <button
      className="icon-btn"
      title="Salvar imagem da escalação"
      aria-label="Salvar imagem da escalação"
      onClick={() => show({ kind: 'print', team })}
    >
      <Camera size={19} />
    </button>
  )
}
export function Head({
  title,
  link,
  onClick,
  children,
}: {
  title: string
  link?: string
  onClick?: () => void
  children?: ReactNode
}) {
  return (
    <div className="row between head">
      <h2>{title}</h2>
      {link && (
        <button className="text-btn" onClick={onClick}>
          {link}
          <ArrowRight size={16} />
        </button>
      )}
      {children}
    </div>
  )
}
export function Empty({ children }: { children: ReactNode }) {
  return <div className="empty">{children}</div>
}
export function SearchBox({
  value,
  onChange,
  placeholder = 'Buscar jogador',
}: {
  value: string
  onChange: (v: string) => void
  placeholder?: string
}) {
  return (
    <label className="search row">
      <Search size={18} />
      <input
        type="search"
        aria-label={placeholder}
        placeholder={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </label>
  )
}
export const normalize = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
export function Tabs({
  options,
  value,
  change,
}: {
  options: Record<string, string>
  value: string
  change: (key: string) => void
}) {
  return (
    <div className="tabs row">
      {Object.entries(options).map(([key, text]) => (
        <button key={key} onClick={() => change(key)} aria-pressed={key === value}>
          {text}
        </button>
      ))}
    </div>
  )
}
export function Sheet({
  title,
  children,
  close,
  onBack,
}: {
  title: string
  children: ReactNode
  close: () => void
  onBack?: () => void
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const d = ref.current!
    d.showModal()
    document.body.style.overflow = 'hidden'
    return () => {
      d.close()
      if (!document.querySelector('dialog[open]')) document.body.style.overflow = ''
    }
  }, [])
  return (
    <dialog
      ref={ref}
      onCancel={(event) => {
        if (onBack && event.cancelable) {
          event.preventDefault()
          onBack()
        } else close()
      }}
      aria-label={title}
      onClick={(e) => {
        if (e.target === ref.current) close()
      }}
    >
      <div className="sheet">
        <div className="row between sheet-title">
          <h2>{title}</h2>
          <button aria-label="Fechar" className="icon-btn" onClick={close}>
            <X size={19} />
          </button>
        </div>
        <div className="sheet-body stack">{children}</div>
      </div>
    </dialog>
  )
}
export function PlayerRow({
  p,
  team,
  selected,
  onClick,
  selectable = false,
}: {
  p: Player
  team: Team
  selected?: boolean
  onClick?: () => void
  selectable?: boolean
}) {
  const { show } = useGame()
  return (
    <button
      className={'prow row ' + (selected ? 'selected' : '')}
      onClick={onClick ?? (() => show({ kind: 'player', id: p.id }))}
    >
      <span className="rating">{p.rating}</span>
      <BadgePortrait p={p} clubId={team.clubId} link={!selectable} />
      <span className="grow">
        <b>{p.name}</b>
        <small>
          {p.position} <i>·</i> {p.number ? '#' + p.number : 'Sem nº'}
          {' · '}
          {selectable ? (
            club[team.clubId].code
          ) : (
            <ClubLink inline id={team.clubId}>
              {club[team.clubId].code}
            </ClubLink>
          )}
        </small>
      </span>
      <strong>{p.value ? euros(p.value) : '—'}</strong>
      {selectable ? (
        <span className="box">{selected && <Check size={15} />}</span>
      ) : (
        <ChevronRight className="muted" size={16} />
      )}
    </button>
  )
}
export function Wait() {
  return <LoaderCircle size={20} className="spin" />
}
