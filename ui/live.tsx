'use client'
import { useEffect, useState } from 'react'
import {
  Gamepad2,
  ArrowLeft,
  ArrowRight,
  ChevronRight,
  Radio,
  Timer,
  Activity,
  Shield,
  Flag,
  Target,
  CircleDot,
  Crosshair,
  Maximize,
  Minimize,
} from 'lucide-react'
import type { Match, MatchSide, MatchEvent, League, Round } from '@/lib/types'
import { styles, formations, formationOf } from '@/lib/tactics'
import {
  BadgePortrait,
  club,
  ClubLink,
  Crest,
  euros,
  players,
  roster,
  Sheet,
  total,
  useGame,
  Tabs,
} from './common'
import { liveSnapshot, matchInsights } from '@/lib/match-insights'
import { WatchPlay } from './play-game'
import { ActionField } from './action-field'

type WindowInfo = NonNullable<League['live']>
const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n))
const catalog = new Map(Object.entries(players))
const tally = (match: Match, id: string) => match.goals?.filter((g) => g.team === id).length ?? 0
export const score = (match: Match) => tally(match, match.home) + ' – ' + tally(match, match.away)

export function groupLabel(league: League, id: string) {
  const index = league.groups?.findIndex((ids) => ids.includes(id)) ?? -1
  return index < 0 ? '' : 'Grupo ' + String.fromCharCode(65 + index)
}

export function fixtureLabel(league: League, round: Round, match: Match) {
  const group = round.stage === 'league' && league.format === 'groups' && groupLabel(league, match.home)
  return group ? group + ' · Rodada ' + round.number : round.label
}

function useTime(live: WindowInfo, offset: number) {
  const [now, set] = useState(Date.now())
  useEffect(() => {
    const interval = setInterval(() => set(Date.now()), 250)
    return () => clearInterval(interval)
  }, [])
  const duration = live.endsAt - live.startsAt
  const elapsed = clamp(now + offset - live.startsAt, 0, duration)
  const remaining = Math.ceil((duration - elapsed) / 1000)
  return {
    elapsed,
    playhead: (90 * elapsed) / duration,
    pct: (elapsed * 100) / duration,
    minute: Math.floor((90 * elapsed) / duration),
    remaining: Math.floor(remaining / 60) + ':' + String(remaining % 60).padStart(2, '0'),
  }
}

export function LiveStrip() {
  const { league, mine, go, offset, reconnecting } = useGame()
  const live = league.live!
  const round = league.rounds.find((r) => r.number === live.round)!
  const match =
    round.matches.find((m) => m.home === mine?.clubId || m.away === mine?.clubId) ?? round.matches[0]
  const clock = useTime(live, offset)
  return (
    <section className="live-strip">
      <button className="air-label" onClick={() => go('live', match.home)}>
        <i />
        {reconnecting ? 'Sincronizando' : 'Ao vivo'} · {clock.minute}′
      </button>
      <div className="live-sides">
        <ClubLink id={match.home}>
          <span>{club[match.home].code}</span>
          <Crest id={match.home} size={27} />
        </ClubLink>
        <button onClick={() => go('live', match.home)}>{score(liveSnapshot(match, clock.playhead))}</button>
        <ClubLink id={match.away}>
          <Crest id={match.away} size={27} />
          <span>{club[match.away].code}</span>
        </ClubLink>
      </div>
      <button
        className="live-follow"
        onClick={() => go('live', match.home)}
        aria-label="Acompanhar rodada ao vivo"
      >
        <Radio size={17} /> <span>Assistir à rodada</span>
        <ChevronRight size={16} />
      </button>
      <div className="live-progress" style={{ width: clock.pct + '%' }} />
    </section>
  )
}

export function ClubPreview({ id, close }: { id: string; close: () => void }) {
  const { league, visit } = useGame()
  const team = league?.teams.find((t) => t.clubId === id)
  const info = club[id]
  const list = team ? roster(team) : info.players
  const starters = team?.lineup ?? []
  const ordered = [...starters.map((key) => players[key]), ...list.filter((p) => !starters.includes(p.id))]
  return (
    <Sheet title={info.name} close={close}>
      <div className="club-preview">
        <div className="row">
          <Crest id={id} size={56} />
          <div>
            <h3>{team?.manager.name ?? info.country}</h3>
            <small>
              {team
                ? formationOf(team, catalog) + ' · ' + styles[team.style ?? 'balanced']
                : 'Elenco de referência'}
            </small>
          </div>
        </div>
        <div className="row between">
          {team && (
            <span>
              Caixa <b className="lime">{euros(team.cash)}</b>
            </span>
          )}
          <span>
            Elenco <b>{euros(team ? total(team) : list.reduce((sum, p) => sum + p.value, 0))}</b>
          </span>
        </div>
        <div className="preview-squad">
          {ordered.map((p, i) => (
            <div className="row" key={p.id}>
              <BadgePortrait p={p} clubId={id} />
              <span className="grow">
                <b>{p.name}</b>
                <small>
                  #{p.number} · {p.position}
                  {team ? (i < 11 ? ' · Titular' : ' · Reserva') : ''}
                </small>
              </span>
              <b>{euros(p.value)}</b>
            </div>
          ))}
        </div>
        {team && (
          <button className="primary full" onClick={() => visit(team)}>
            Abrir elenco <ArrowRight size={17} />
          </button>
        )}
        <button className="secondary full" onClick={close}>
          Voltar
        </button>
      </div>
    </Sheet>
  )
}

const headlines: Record<MatchEvent['type'], string> = {
  pass: 'Passe',
  through: 'Lançamento',
  longshot: 'Chute de longe',
  cross: 'Cruzamento',
  shot: 'Chute a gol',
  goal: 'Gol',
  save: 'Defesa do goleiro',
  miss: 'Finalização para fora',
  tackle: 'Desarme',
  corner: 'Escanteio',
  chance: 'Chance de gol',
}
const icons = {
  goal: CircleDot,
  save: Shield,
  miss: Crosshair,
  tackle: Activity,
  corner: Flag,
  chance: Target,
  pass: ArrowRight,
  through: ArrowRight,
  longshot: Crosshair,
  cross: Activity,
  shot: Target,
}
function EventList({ match }: { match: Match }) {
  const { show } = useGame()
  const events = [...(match.events ?? [])].reverse()
  return (
    <div className="action-log" aria-live="polite" aria-relevant="additions">
      {events.map((e) => {
        const Icon = icons[e.type]
        const player = players[e.player]
        return (
          <div className={'game-event event-' + e.type} key={e.minute + '-' + e.player + '-' + e.type}>
            <time>{e.minute}′</time>
            <button className="action-player" onClick={() => show({ kind: 'player', id: e.player })}>
              <BadgePortrait p={player} clubId={e.team} link />
              <span className="grow">
                <b>{headlines[e.type]}</b>
                <small>
                  {player.name}
                  {e.target ? ' → ' + players[e.target].shortName : ''}
                </small>
                {e.assist && <small>Assistência de {players[e.assist].shortName}</small>}
              </span>
            </button>
            <ClubLink id={e.team}>{club[e.team].code}</ClubLink>
            <Icon size={17} />
          </div>
        )
      })}
      <div className="kickoff">
        <time>0′</time> Bola rolando
      </div>
    </div>
  )
}

function LiveLineups({ match }: { match: Match }) {
  const { show } = useGame()
  return (
    <div className="live-xis">
      {[match.home, match.away].map((id, i) => {
        const xi = (i ? match.awayXI : match.homeXI)!
        return (
          <section key={id}>
            <ClubLink id={id} className="row">
              <Crest id={id} size={25} />
              {club[id].code} · {xi.formation}
            </ClubLink>
            <small>{styles[xi.style]}</small>
            {xi.lineup.map((key, j) => (
              <button key={key} onClick={() => show({ kind: 'player', id: key })}>
                <b>{formations[xi.formation][j]}</b>
                <span>{players[key].shortName}</span>
              </button>
            ))}
          </section>
        )
      })}
    </div>
  )
}

function Radar({
  match,
  live,
  offset,
  animate: autoplay,
  reconnecting,
}: {
  match: Match
  live: WindowInfo
  offset: number
  animate: boolean
  reconnecting: boolean
}) {
  const [now, set] = useState(() => Date.now())
  const [optIn, setOptIn] = useState(false)
  const animate = !reconnecting && (autoplay || optIn)
  useEffect(() => {
    if (autoplay) setOptIn(false)
  }, [autoplay])
  useEffect(() => {
    let last = 0,
      frame = 0
    const update = (stamp: number) => {
      if (stamp - last >= (animate ? 32 : 240)) {
        last = stamp
        set(Date.now())
      }
      frame = requestAnimationFrame(update)
    }
    frame = requestAnimationFrame(update)
    return () => cancelAnimationFrame(frame)
  }, [animate])
  const minute = clamp((90 * (now + offset - live.startsAt)) / (live.endsAt - live.startsAt), 0, 90)
  return (
    <ActionField
      match={match}
      minute={minute}
      motion={animate}
      onLiveMotion={
        autoplay || reconnecting || minute >= 90 ? undefined : () => setOptIn((enabled) => !enabled)
      }
      paused={reconnecting || minute >= 90}
    />
  )
}

function ClubSide({ id, xi }: { id: string; xi: MatchSide }) {
  return (
    <ClubLink id={id} className="match-club">
      <Crest id={id} size={58} />
      <b>{club[id].name}</b>
      <em>{club[id].code}</em>
      <span>
        {xi.formation} · {styles[xi.style]}
      </span>
    </ClubLink>
  )
}

const totals = {
  goal: 'Gols',
  chance: 'Chances',
  save: 'Defesas',
  miss: 'Chutes para fora',
  corner: 'Escanteios',
  tackle: 'Desarmes',
  through: 'Lançamentos',
  shot: 'Chutes a gol',
  longshot: 'Chutes de longe',
  pass: 'Passes',
  cross: 'Cruzamentos',
  assist: 'Assistências',
}

function Stats({ match, minute }: { match: Match; minute: number }) {
  const { show } = useGame()
  const { pressure, star } = matchInsights(match)
  const maxPressure = Math.max(4, ...pressure.flatMap((p) => [p.home, p.away]))
  const countBest = star?.counts[star.best] ?? 0
  const category =
    star &&
    (countBest > 1 ? totals[star.best] : star.best === 'assist' ? 'Assistência' : headlines[star.best])
  const events = match.events ?? []
  const count = (team: string, type: MatchEvent['type']) =>
    events.filter((e) => e.team === team && e.type === type).length
  const stats = [
    'goal',
    'shot',
    'longshot',
    'pass',
    'through',
    'cross',
    'chance',
    'save',
    'miss',
    'corner',
    'tackle',
  ] as const
  return (
    <div className="match-stats">
      <section className="match-momentum">
        <div className="row between">
          <ClubLink id={match.home} className="row">
            <Crest id={match.home} size={19} />
            {club[match.home].code}
          </ClubLink>
          <span>Pressão a cada 5 min</span>
          <ClubLink id={match.away} className="row">
            {club[match.away].code}
            <Crest id={match.away} size={19} />
          </ClubLink>
        </div>
        <div
          className="pressure-chart"
          role="img"
          aria-label={
            'Pressão ofensiva estimada. ' +
            club[match.home].name +
            ' acima e ' +
            club[match.away].name +
            ' abaixo.'
          }
        >
          {pressure.map(({ home, away }, index) => (
            <span
              key={index}
              data-current={Math.max(minute, 1) > index * 5 && minute <= (index + 1) * 5}
              title={index * 5 + 1 + '′ – ' + (index + 1) * 5 + '′'}
            >
              <span style={{ height: (home / maxPressure) * 48 + '%' }} />
              <span style={{ height: (away / maxPressure) * 48 + '%' }} />
            </span>
          ))}
        </div>
        <div className="row between pressure-axis">
          <span>0′</span>
          <span>45′</span>
          <span>90′</span>
        </div>
        {star && (
          <button className="live-star" onClick={() => show({ kind: 'player', id: star.player })}>
            <BadgePortrait p={players[star.player]} clubId={star.team} link />
            <span>
              <small>Craque parcial</small>
              <b>{players[star.player].shortName}</b>
            </span>
            <span>
              {countBest} {category?.toLowerCase()}
            </span>
            <ChevronRight size={16} />
          </button>
        )}
      </section>
      {stats.map((type) => {
        const a = count(match.home, type),
          b = count(match.away, type)
        if (!a && !b && type !== 'goal' && type !== 'shot') return null
        return (
          <div key={type}>
            <span className="row between">
              <b>{a}</b>
              {totals[type]}
              <b>{b}</b>
            </span>
            <div>
              <i style={{ width: (a + b ? (a * 100) / (a + b) : 50) + '%' }} />
            </div>
          </div>
        )
      })}
    </div>
  )
}

export function LiveCenter() {
  const { league, mine, tab, go, offset, reconnecting, motion, show } = useGame()
  const live = league.live!
  const round = league.rounds.find((r) => r.number === live.round)!
  const [panel, choose] = useState('events')
  const [expanded, setExpanded] = useState(false)
  useEffect(() => {
    if (!expanded) return
    function exit(event: KeyboardEvent) {
      if (event.key === 'Escape' && !document.querySelector('dialog[open]')) setExpanded(false)
    }
    window.addEventListener('keydown', exit)
    return () => window.removeEventListener('keydown', exit)
  }, [expanded])
  const featured =
    round.matches.find((m) => m.home === tab) ??
    round.matches.find((m) => m.home === mine?.clubId || m.away === mine?.clubId) ??
    round.matches[0]
  const clock = useTime(live, offset)
  const visible = liveSnapshot(featured, clock.playhead)
  const lastPointsRound = league.format === 'points' && round.number === league.rounds.at(-1)?.number
  const expandTitle = expanded ? 'Reduzir partida' : 'Ampliar partida'
  const home = featured.home,
    away = featured.away
  return (
    <div className="match-center" data-expanded={expanded}>
      <div className="match-controls">
        <button onClick={() => go('home')}>
          <ArrowLeft size={17} /> Início
        </button>
        <h2>{fixtureLabel(league, round, featured)}</h2>
        <button onClick={() => go('league', 'results')}>
          Resultados
          <ChevronRight size={16} />
        </button>
      </div>
      <div className="match-layout">
        <section className="live-panel panel">
          <div className="row between match-labels">
            <span className="air-label">
              <i />
              {reconnecting ? 'Reconectando' : 'Ao vivo'}
            </span>
            <span className="lime">{clock.minute < 45 ? '1º tempo' : '2º tempo'}</span>
            <span className="row">
              <Timer size={15} /> {clock.remaining}
              <button
                className="match-expand"
                data-back-minimize={expanded || undefined}
                aria-label={expandTitle}
                title={expandTitle}
                aria-pressed={expanded}
                onClick={() => setExpanded(!expanded)}
              >
                {expanded ? <Minimize size={19} /> : <Maximize size={19} />}
              </button>
            </span>
          </div>
          <div className="match-board">
            <ClubSide id={home} xi={featured.homeXI!} />
            <div>
              <strong key={score(visible)}>{score(visible)}</strong>
              <b>{clock.minute}′</b>
            </div>
            <ClubSide id={away} xi={featured.awayXI!} />
          </div>
          {mine && (mine.clubId === home || mine.clubId === away) && (
            <div className="pg-live">
              <span>
                <b>{featured.interactive ? 'Seu time está com a IA' : 'Simulação ativa'}</b>
                <small>Entre em campo quando quiser.</small>
              </span>
              <button
                className="primary"
                onClick={() => show({ kind: 'play', match: featured, clubId: mine.clubId, live })}
              >
                <Gamepad2 size={18} /> Jogar ao vivo
              </button>
            </div>
          )}
          {featured.interactive ? (
            <WatchPlay key={featured.home} match={featured} live={live} />
          ) : (
            <Radar
              match={featured}
              live={live}
              offset={offset}
              animate={motion && !reconnecting}
              reconnecting={reconnecting}
            />
          )}
          <div className="live-timeline">
            <span style={{ width: clock.pct + '%' }} />
            {visible.goals?.map((g, i) => (
              <i key={i} style={{ left: (g.minute * 100) / 90 + '%' }} />
            ))}
          </div>
          <div className="match-footer">
            <span>0′</span>
            <span>45′</span>
            <span>90′</span>
          </div>
          {clock.minute >= 85 && !reconnecting && round.stage !== 'final' && (
            <small className="match-caption">
              {lastPointsRound
                ? 'O campeonato termina ao apito final.'
                : live.remaining === 2
                  ? 'A próxima rodada começa em seguida.'
                  : 'O mercado reabre após o apito.'}
            </small>
          )}
        </section>
        {round.matches.length > 1 && (
          <section className="live-picker panel">
            <h2>Outros jogos</h2>
            <div>
              {round.matches.map((m) => (
                <div key={m.home} className={'picker-game' + (m.home === home ? ' watching' : '')}>
                  <ClubLink id={m.home}>
                    <b>{club[m.home].code}</b>
                    <Crest id={m.home} size={26} />
                  </ClubLink>
                  <button
                    className="picker-score"
                    onClick={() => go('live', m.home)}
                    aria-pressed={home === m.home}
                    aria-label={'Assistir ' + club[m.home].name + ' e ' + club[m.away].name}
                  >
                    {score(liveSnapshot(m, clock.playhead))}
                  </button>
                  <ClubLink id={m.away}>
                    <Crest id={m.away} size={26} />
                    <b>{club[m.away].code}</b>
                  </ClubLink>
                  <button
                    className="watch-other"
                    onClick={() => go('live', m.home)}
                    aria-label={'Acompanhar ' + club[m.home].code + ' e ' + club[m.away].code}
                  >
                    <Radio size={17} />
                  </button>
                </div>
              ))}
            </div>
          </section>
        )}
        <section className="live-actions panel">
          <Tabs
            options={{ events: 'Lances', stats: 'Estatísticas', lineups: 'Titulares' }}
            value={panel}
            change={choose}
          />
          <div className="live-scroll" key={panel + home}>
            {panel === 'events' ? (
              <EventList match={visible} />
            ) : panel === 'stats' ? (
              <Stats match={visible} minute={clock.minute} />
            ) : (
              <LiveLineups match={featured} />
            )}
          </div>
        </section>
      </div>
    </div>
  )
}
