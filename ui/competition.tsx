'use client'
import { isOwner } from '@/lib/ownership'
import { activeDuel } from '@/lib/duel-types'
import { practiceFixture, simulatePractice } from '@/lib/practice'
import {
  Gamepad2,
  CalendarDays,
  ChevronRight,
  CircleHelp,
  Play,
  Settings2,
  Trophy,
  Users,
} from 'lucide-react'
import { useState } from 'react'
import { formatLabel, GROUP_SPOTS, legacyGroupDraw, STAGES } from '@/lib/formats'
import { LeaguePrizes } from './prizes'
import { standings } from '@/lib/simulation'
import { fixtureLabel, groupLabel, score } from './live'
import {
  useGame,
  Head,
  club,
  clubs,
  players,
  Tabs,
  Crest,
  ClubLink,
  Empty,
  euros,
  roster,
  BadgePortrait,
  Portrait,
} from './common'
import type { League, Match, Round, Team } from '@/lib/types'

export function nextFixture(league: League, team: Team) {
  const scheduled = league.rounds.filter((r) => !r.playedAt && r.number !== league.live?.round)
  const hasTeam = (m: Match) => [m.home, m.away].includes(team.clubId)
  const round = scheduled.find((r) => r.matches.some(hasTeam)) ?? scheduled[0]
  const match = round?.matches.find(hasTeam) ?? round?.matches[0]
  return { round, match }
}
function Duel({ id }: { id: string }) {
  const { league, visit } = useGame()
  const team = league.teams.find((t) => t.clubId === id)!
  const list = roster(team).filter((p) => team.lineup.includes(p.id))
  const star = list.find((p) => p.cutout) ?? list[0]
  return (
    <button
      className="duel"
      data-club={id}
      onClick={() => visit(team)}
      aria-label={'Ver elenco do ' + club[id].name}
    >
      <span className={'duel-player' + (!star.cutout ? ' inset-face' : '')}>
        <Portrait p={star} />
        <Crest id={id} size={47} />
      </span>
      <b>{club[id].name}</b>
    </button>
  )
}
export function Upcoming() {
  const { league, team, go, show, mine, state } = useGame()
  const { round, match } = nextFixture(league, team)
  const label = round && match ? fixtureLabel(league, round, match) : undefined
  const winner = league.champion
  const lobby = league.status === 'lobby'
  const practice = mine && !league.live ? practiceFixture(league, mine.clubId) : undefined
  const active = mine && activeDuel(league.duels, mine.clubId)
  const canPlay = mine && !active && league.status !== 'finished'
  function train() {
    if (!practice || !mine) return
    const match = simulatePractice(mine, practice, clubs)
    show({ kind: 'replay', match, label: 'Treino · sem pontos', practice: true })
  }
  const lobbyAction = mine ? 'invite' : state.user ? 'join' : 'profile'
  return (
    <section className={'fixture panel ' + (round ? 'scheduled' : '')}>
      <div className="row between">
        <h2>
          {winner
            ? 'Campeão'
            : lobby
              ? 'Participantes'
              : !match && league.live
                ? 'Na disputa'
                : match && mine && ![match.home, match.away].includes(mine.clubId)
                  ? 'Em destaque'
                  : 'Próximo jogo'}
        </h2>
        {round && (
          <button
            className="calendar-link text-btn"
            title="Ver calendário"
            aria-label="Ver calendário"
            onClick={() => go('league', 'games')}
          >
            <CalendarDays size={16} />
            <span>{label}</span>
            <ChevronRight size={14} />
          </button>
        )}
      </div>
      {match ? (
        <div className="versus">
          <Duel id={match.home} />
          <em>VS</em>
          <Duel id={match.away} />
        </div>
      ) : winner ? (
        <div className="center stack">
          <Duel id={winner} />
        </div>
      ) : (
        <div className="center stack">
          <div className="offer-faces">
            {league.teams.slice(0, 5).map((t) => (
              <ClubLink key={t.clubId} id={t.clubId}>
                <BadgePortrait p={roster(t)[0]} clubId={t.clubId} />
              </ClubLink>
            ))}
          </div>
          <b>{league.teams.length} na disputa</b>
        </div>
      )}
      {(canPlay || practice) && (
        <div className="pg-choice">
          <small>
            Amistoso <span>sem pontos</span>
          </small>
          {canPlay && (
            <button className="primary" onClick={() => show({ kind: 'friendly' })}>
              <Gamepad2 size={21} /> Jogar
            </button>
          )}
          {practice && (
            <button className="secondary" onClick={train}>
              <Play size={17} fill="currentColor" /> Simular
            </button>
          )}
        </div>
      )}
      {!round && !(lobby && league.joinBlocked) && (
        <button
          className="full glass row"
          onClick={() => (lobby ? show({ kind: lobbyAction }) : go('league', winner ? 'results' : 'games'))}
        >
          {lobby ? <Users size={17} /> : <CalendarDays size={17} />}
          {lobby
            ? mine
              ? 'Convidar amigos'
              : 'Escolher clube'
            : winner
              ? 'Ver resultados'
              : 'Ver calendário'}
          <ChevronRight size={17} />
        </button>
      )}
    </section>
  )
}
function directPlace(league: League, id: string) {
  if (league.format !== 'groups') return
  const first = league.rounds.find((r) => r.stage === 'knockout')
  if (!first || first.matches.some((m) => m.home === id || m.away === id)) return
  // Only clubs that entered this stage without a fixture have a bye.
  const initial = league.rounds
    .findLast((r) => r.stage === 'league')
    ?.prizes?.find((p) => p.clubId === id && STAGES.some((s) => s.label === p.reason))
  if (!initial) return
  return initial.reason === STAGES[0].label ? 'Direto às quartas' : 'Direto à semifinal'
}

export function Table({ mini = false }: { mini?: boolean }) {
  const { league, mine, visit, go } = useGame()
  const [selected, select] = useState<number>()
  const groups = league.format === 'groups' ? (league.groups ?? []) : []
  const ownGroup = groups.findIndex((ids) => ids.includes(mine?.clubId ?? ''))
  const index = !mini && selected !== undefined && groups[selected] ? selected : Math.max(0, ownGroup)
  const group = groups[index]
  const topTwo = !!group && !legacyGroupDraw(league)
  const settled = league.rounds.some((r) => r.stage !== 'league')
  const rank = standings(league)
  const rows = group ? rank.filter((row) => group.includes(row.clubId)) : rank
  const title =
    group && (mini || groups.length === 1)
      ? groupLabel(league, group[0])
      : league.format === 'points'
        ? 'Pontos corridos'
        : 'Classificação'

  if (league.format === 'groups' && league.status === 'lobby')
    return (
      <section className="panel block">
        <Head title="Fase de grupos" />
        <small>Os grupos serão sorteados no início. Só o 1º e o 2º de cada grupo avançam.</small>
        <div className="group-entries">
          {league.teams.map(({ clubId }) => (
            <ClubLink key={clubId} id={clubId} className="row">
              <Crest id={clubId} size={24} />
              {club[clubId].name}
            </ClubLink>
          ))}
        </div>
      </section>
    )

  return (
    <section className={'panel table-card ' + (mini ? 'mini' : '')}>
      <Head title={title} link={mini ? 'Ver tudo' : undefined} onClick={() => go('league')} />
      {!mini && groups.length > 1 && (
        <div className="group-picker" role="group" aria-label="Escolher grupo">
          {groups.map((ids, i) => (
            <button key={ids[0]} aria-pressed={index === i} onClick={() => select(i)}>
              {groupLabel(league, ids[0])}
              {ownGroup === i && <i aria-label="Seu grupo" />}
            </button>
          ))}
        </div>
      )}
      <div className="table-scroll">
        <table aria-label={group ? groupLabel(league, group[0]) : title}>
          <thead>
            <tr>
              <th>#</th>
              <th>Clube</th>
              <th>J</th>
              {!mini && (
                <>
                  <th>V</th>
                  <th>E</th>
                  <th>D</th>
                  <th className="wide-only">GP</th>
                  <th className="wide-only">GC</th>
                </>
              )}
              <th>SG</th>
              <th>PTS</th>
            </tr>
          </thead>
          <tbody>
            {rows.slice(0, mini ? 5 : undefined).map((r, i) => {
              const team = league.teams.find((t) => t.clubId === r.clubId)!
              const place = !mini && directPlace(league, r.clubId)
              return (
                <tr
                  key={r.clubId}
                  data-qualified={(topTwo && i < GROUP_SPOTS) || undefined}
                  className={r.clubId === mine?.clubId ? 'own' : ''}
                  onClick={() => visit(team)}
                >
                  <td>{i + 1}</td>
                  <td>
                    <button className="row">
                      <Crest id={r.clubId} size={23} />
                      <span>
                        {club[r.clubId].name}
                        {place && <small className="direct-place">{place}</small>}
                      </span>
                    </button>
                  </td>
                  <td>{r.played}</td>
                  {!mini && (
                    <>
                      <td>{r.wins}</td>
                      <td>{r.draws}</td>
                      <td>{r.losses}</td>
                      <td className="wide-only">{r.gf}</td>
                      <td className="wide-only">{r.ga}</td>
                    </>
                  )}
                  <td>
                    {r.gd > 0 ? '+' : ''}
                    {r.gd}
                  </td>
                  <td>{r.points}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      {topTwo && (
        <small className="group-cut">
          <i aria-hidden="true" />
          {settled ? 'Classificados na fase de grupos' : '1º e 2º de cada grupo avançam'}
        </small>
      )}
      {!mini && (
        <details className="hint">
          <summary>Critérios de desempate</summary>
          Saldo de gols, gols marcados, vitórias e ordem do sorteio.
        </details>
      )}
    </section>
  )
}

function Games({ round }: { round: Round }) {
  const { mine, show, league, go } = useGame()
  const live = league.live?.round === round.number
  const absent = mine && !round.matches.some((m) => m.home === mine.clubId || m.away === mine.clubId)
  const first = league.rounds.find((r) => r.stage === 'knockout')
  const bye =
    mine &&
    absent &&
    league.format &&
    (round.stage === 'league'
      ? 'Folga nesta rodada'
      : first && round.number <= first.number + 1 && directPlace(league, mine.clubId))
  return (
    <section className="panel block">
      <Head title={round.label}>
        <span className={live ? 'lime' : 'muted'}>
          {live ? 'Ao vivo' : round.playedAt ? 'Encerrada' : 'A disputar'}
        </span>
      </Head>
      {mine && bye && (
        <ClubLink id={mine.clubId} className="row round-bye">
          <Crest id={mine.clubId} size={24} />
          <b>{club[mine.clubId].name}</b>
          <span>{bye}</span>
        </ClubLink>
      )}
      {round.matches.map((m) => (
        <div
          className={'game ' + ([m.home, m.away].includes(mine?.clubId ?? '') ? 'mygame' : '')}
          key={m.home}
        >
          {round.stage === 'league' && league.format === 'groups' && (
            <small className="game-group">{groupLabel(league, m.home)}</small>
          )}
          <div className="scores">
            <ClubLink className="fixture-club" id={m.home}>
              <span>{club[m.home].name}</span>
              <Crest id={m.home} size={29} />
            </ClubLink>
            <strong>{live ? score(m) : m.hg !== undefined ? m.hg + ' – ' + m.ag : 'VS'}</strong>
            <ClubLink className="fixture-club" id={m.away}>
              <Crest id={m.away} size={29} />
              <span>{club[m.away].name}</span>
            </ClubLink>
          </div>
          {live && (
            <button className="watch-replay" onClick={() => go('live', m.home)}>
              <Play size={13} />
              Assistir ao vivo
            </button>
          )}
          {m.winner && (
            <small className="lime">
              {m.penalties ? 'Pênaltis ' + m.penalties.join(' × ') + ' · ' : ''}
              <ClubLink id={m.winner}>{club[m.winner].name}</ClubLink> venceu{' '}
              {round.stage === 'final' ? 'a final' : 'o confronto'}
            </small>
          )}
          {m.hg !== undefined && m.ag !== undefined && (
            <button
              className="watch-replay"
              onClick={() => show({ kind: 'replay', match: m, label: fixtureLabel(league, round, m) })}
              aria-label={'Ver lances de ' + club[m.home].name + ' e ' + club[m.away].name}
            >
              <Play fill="currentColor" size={12} /> Ver lances
            </button>
          )}
          {m.goals && m.goals.length > 0 && (
            <details>
              <summary>Gols da partida</summary>
              {m.goals.map((g, i) => (
                <button className="scorer row" key={i} onClick={() => show({ kind: 'player', id: g.player })}>
                  <b>{g.minute}′</b>
                  <BadgePortrait p={players[g.player]} clubId={g.team} link />
                  {players[g.player].name}{' '}
                  <small>
                    <ClubLink inline id={g.team}>
                      {club[g.team].code}
                    </ClubLink>
                  </small>
                </button>
              ))}
            </details>
          )}
        </div>
      ))}
    </section>
  )
}
export function Competition() {
  const { league, go, show, tab, state } = useGame()
  const upcoming = league.rounds.filter((r) => !r.playedAt)
  const results = league.rounds.filter((r) => r.playedAt).reverse()
  const view = tab || 'table'
  const options: Record<string, string> = { table: 'Classificação' }
  if (upcoming.length || view === 'games') options.games = 'Calendário'
  if (results.length || view === 'results') options.results = 'Resultados'
  return (
    <div className="stack">
      <div className="row between wrap">
        {Object.keys(options).length > 1 && (
          <Tabs options={options} value={view} change={(v) => go('league', v)} />
        )}
        <div className="row">
          {(isOwner(league, state.user?.id) || (state.user?.admin && league.status !== 'finished')) && (
            <button className="secondary" onClick={() => show({ kind: 'control' })}>
              <Settings2 size={17} />
              Gerenciar liga
            </button>
          )}
          <button
            className="icon-btn"
            title="Regras da disputa"
            aria-label="Regras da disputa"
            onClick={() => show({ kind: 'rules' })}
          >
            <CircleHelp size={19} />
          </button>
        </div>
      </div>
      {league.champion && (
        <ClubLink id={league.champion} className="panel champion row">
          <Trophy size={28} />
          <Crest id={league.champion} size={46} />
          <h2>{club[league.champion].name} conquistou a taça!</h2>
        </ClubLink>
      )}
      <div className="columns">
        <div className="stack">
          {view === 'table' ? (
            <>
              <Table key={league.groups?.flat().join(',') ?? league.format} />
              {league.format && <LeaguePrizes />}
            </>
          ) : view === 'games' ? (
            upcoming.length ? (
              upcoming.map((r) => <Games key={r.number} round={r} />)
            ) : (
              <Empty>
                {league.status === 'finished'
                  ? 'O campeonato terminou.'
                  : 'Calendário disponível no início do campeonato.'}
              </Empty>
            )
          ) : results.length ? (
            results.map((r) => <Games key={r.number} round={r} />)
          ) : (
            <Empty>Ainda não há resultados.</Empty>
          )}
        </div>
        <aside className="stack">
          {view === 'table' && !league.champion && <Upcoming />}
          <section className="panel block">
            <Head title="Campeonato" />
            <div className="statline">
              <span>Formato</span>
              <b>{formatLabel(league)}</b>
            </div>
            <div className="statline">
              <span>Clubes</span>
              <b>{league.teams.length}</b>
            </div>
            <div className="statline">
              <span>Caixa inicial</span>
              <b>{euros(league.budget)}</b>
            </div>
            <div className="statline">
              <span>Janela de mercado</span>
              <b>{league.windowHours}h</b>
            </div>
            {results.length > 0 && (
              <div className="statline">
                <span>Rodadas concluídas</span>
                <b>{results.length}</b>
              </div>
            )}
          </section>
        </aside>
      </div>
    </div>
  )
}
