'use client'
import { useClubFilter } from './club-filter'
import { useEffect, useRef, useState } from 'react'
import { ChevronRight, RefreshCw } from 'lucide-react'
import {
  BadgePortrait,
  club,
  clubs,
  Crest,
  ClubLink,
  date,
  Empty,
  euros,
  normalize,
  Portrait,
  positionNames,
  SearchBox,
  snapshot,
  Tabs,
  useGame,
} from './common'
import type { FootballResult } from '@/lib/football'
import { catalogMatch, referencePhoto } from '@/lib/roster-links'
import type { Player } from '@/lib/types'

export function ClubArt({ id, list, subtitle }: { id: string; list: Player[]; subtitle: string }) {
  const top = list.filter((p) => p.cutout).slice(0, 2)
  return (
    <div className="tile-art" data-club={id}>
      <div className="tile-info">
        <Crest id={id} size={48} />
        <h3>{club[id].name}</h3>
        <small>{subtitle}</small>
      </div>
      <div className="tile-duo">
        {top.length ? (
          top.reverse().map((p) => <Portrait key={p.id} p={p} />)
        ) : (
          <BadgePortrait p={list[0]} clubId={id} />
        )}
      </div>
    </div>
  )
}

type Actual = FootballResult['players'][number]
function ReferenceRoster({ id }: { id: string }) {
  const { league, show } = useGame()
  const [response, set] = useState<FootballResult>()
  const [offline, fail] = useState(false)
  const [query, search] = useState(''),
    [filter, choose] = useState('all')
  const c = club[id]
  useEffect(() => {
    const controller = new AbortController()
    fetch('/api/football?clubId=' + encodeURIComponent(id), { signal: controller.signal, cache: 'no-store' })
      .then(async (r) => {
        if (!r.ok) throw new Error()
        return r.json()
      })
      .then(set)
      .catch(() => {
        if (!controller.signal.aborted) fail(true)
      })
    return () => controller.abort()
  }, [id])
  const local = response?.source !== 'api-football'
  const data: Actual[] = response?.players ?? c.players
  const needle = normalize(query.trim())
  const visible = data
    .map((p) => ({ p, known: catalogMatch(p, id, local) }))
    .filter(
      ({ p, known }) =>
        (filter === 'all' || p.position === filter) &&
        normalize(p.name + ' ' + (known?.name || '')).includes(needle),
    )
  const label = response?.fetchedAt
    ? 'API-Football · ' + date(response.fetchedAt)
    : 'Base local · ' + snapshot
  return (
    <section className="panel block official-squad">
      <div className="row between wrap">
        <ClubLink id={id} className="row">
          <Crest id={id} size={52} />
          <div>
            <h2>{c.name}</h2>
            <small>
              {c.country} · {needle || filter !== 'all' ? visible.length + ' de ' : ''}
              {data.length} jogadores
            </small>
          </div>
        </ClubLink>
        <span className="row source-label" role="status">
          {!response && !offline ? (
            <>
              <RefreshCw className="spin" size={14} />
              Consultando
            </>
          ) : (
            label
          )}
        </span>
      </div>
      {(offline || response?.warning) && (
        <small role="status">{response?.warning || 'Conexão indisponível. Exibindo o catálogo salvo.'}</small>
      )}
      <small>Elenco real, sem as transferências da liga. Valores em euros do jogo.</small>
      <div className="row between wrap">
        <SearchBox value={query} onChange={search} />
        <Tabs
          options={{ all: 'Todos', GOL: 'GOL', DEF: 'DEF', MEI: 'MEI', ATA: 'ATA' }}
          value={filter}
          change={choose}
        />
      </div>
      <div className="player-grid">
        {visible.map(({ p, known }) => {
          const photo = known?.photo ?? (!local ? referencePhoto(p, id) : undefined)
          const active = known && league.teams.find((team) => team.players.includes(known.id))
          const content = (
            <>
              <BadgePortrait
                p={{ ...p, photo: photo || p.photo, backup: p.photo, cutout: known?.cutout }}
                clubId={id}
                link
              />
              <span className="grow">
                <b>{known?.name || p.name}</b>
                <small>
                  {positionNames[p.position]} {p.number ? ' · #' + p.number : ''}
                  {p.age ? ' · ' + p.age + ' anos' : ''}
                </small>
              </span>
              {known && (
                <strong
                  className="reference-value"
                  title={'Valor no jogo em ' + (known.valueDate ? date(known.valueDate) : snapshot)}
                >
                  {euros(known.value)}
                </strong>
              )}
            </>
          )
          return active && known ? (
            <button
              key={p.id}
              type="button"
              className="row prow"
              title={'Ver na liga · ' + club[active.clubId].name}
              onClick={() => show({ kind: 'player', id: known.id })}
            >
              {content}
              <ChevronRight size={15} />
            </button>
          ) : (
            <div key={p.id} className="row prow">
              {content}
            </div>
          )
        })}
      </div>
      {!visible.length && <Empty>Nenhum jogador encontrado.</Empty>}
    </section>
  )
}

export function RealSquads() {
  const { mine } = useGame()
  const [id, select] = useState(mine?.clubId || clubs[0].id)
  const { filters, visible } = useClubFilter()
  const ribbon = useRef<HTMLDivElement>(null)
  const showing = visible.some((team) => team.id === id)
  useEffect(() => {
    const strip = ribbon.current
    if (!strip) return
    const active = strip.querySelector<HTMLButtonElement>('[aria-pressed=true]')
    const x = active
      ? active.getBoundingClientRect().left - strip.getBoundingClientRect().left + strip.scrollLeft
      : 0
    strip.scrollLeft = active ? x - (strip.clientWidth - active.offsetWidth) / 2 : 0
  }, [id, visible.length, showing])
  return (
    <>
      {filters}
      <div ref={ribbon} className="club-ribbon" role="group" aria-label="Escolha o elenco real">
        {visible.map((c) => (
          <button
            type="button"
            key={c.id}
            aria-label={c.name}
            title={c.name}
            aria-pressed={c.id === id}
            onClick={() => select(c.id)}
          >
            <Crest id={c.id} size={35} />
            <span>{c.code}</span>
          </button>
        ))}
      </div>
      {showing ? (
        <ReferenceRoster id={id} key={id} />
      ) : (
        visible.length > 0 && <small>Toque no escudo para ver o elenco.</small>
      )}
    </>
  )
}
