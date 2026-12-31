'use client'
import { CalendarDays, ChevronRight, CircleHelp, Play, Settings2, Trophy, Users } from 'lucide-react'
import { standings } from '@/lib/simulation'
import { score } from './live'
import {
  useGame,
  Head,
  club,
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
  const winner = league.champion
  const lobby = league.status === 'lobby'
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
                : 'Próximo jogo'}
        </h2>
        {round && (
          <>
            <span className="kicker">{round.label}</span>
            <button
              className="calendar-link text-btn"
              aria-label="Ver calendário"
              onClick={() => go('league', 'games')}
            >
              <CalendarDays size={15} />
              {round.label}
              <ChevronRight size={15} />
            </button>
          </>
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
      <button
        className="full glass row"
        onClick={() => (lobby ? show({ kind: lobbyAction }) : go('league', winner ? 'results' : 'games'))}
      >
        {lobby ? <Users size={17} /> : <CalendarDays size={17} />}
        {lobby ? (mine ? 'Convidar amigos' : 'Escolher clube') : winner ? 'Ver resultados' : 'Ver calendário'}
        <ChevronRight size={17} />
      </button>
    </section>
  )
}
export function Table({ mini = false }: { mini?: boolean }) {
  const { league, mine, visit, go } = useGame()
  const rows = standings(league)
  return (
    <section className={'panel table-card ' + (mini ? 'mini' : '')}>
      <Head title="Classificação" link={mini ? 'Ver tudo' : undefined} onClick={() => go('league')} />
      <div className="table-scroll">
        <table>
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
              return (
                <tr
                  key={r.clubId}
                  className={r.clubId === mine?.clubId ? 'own' : ''}
                  onClick={() => visit(team)}
                >
                  <td>{i + 1}</td>
                  <td>
                    <button className="row">
                      <Crest id={r.clubId} size={23} />
                      {club[r.clubId].name}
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
  return (
    <section className="panel block">
      <Head title={round.label}>
        <span className={live ? 'lime' : 'muted'}>
          {live ? 'Ao vivo' : round.playedAt ? 'Encerrada' : 'A disputar'}
        </span>
      </Head>
      {round.matches.map((m) => (
        <div
          className={'game ' + ([m.home, m.away].includes(mine?.clubId ?? '') ? 'mygame' : '')}
          key={m.home}
        >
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
              onClick={() => show({ kind: 'replay', match: m, label: round.label })}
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
          {state.user?.id === league.ownerId && league.status !== 'finished' && (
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
            <Table />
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
