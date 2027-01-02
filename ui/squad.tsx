'use client'
import { canTrade } from '@/lib/ownership'
import { useState } from 'react'
import {
  ArrowLeftRight,
  Check,
  ChevronDown,
  ChevronRight,
  LockKeyhole,
  Network,
  PencilLine,
  Gamepad2,
  Play,
  Scale,
  Scan,
  ShieldCheck,
  Swords,
  TriangleAlert,
  WandSparkles,
  Zap,
} from 'lucide-react'
import {
  useGame,
  Head,
  roster,
  total,
  club,
  clubs,
  players,
  euros,
  Sheet,
  BadgePortrait,
  ViewChoice,
  Crest,
  Print,
  PlayerRow,
  Empty,
  normalize,
  SearchBox,
  Tabs,
  snapshot,
} from './common'
import { strength } from '@/lib/simulation'
import { practiceFixture, simulatePractice } from '@/lib/practice'
import {
  formations,
  styles,
  arrange,
  formationOf,
  validTactics,
  effectiveRating,
  rolePosition,
} from '@/lib/tactics'
import type { Player, Style, Team } from '@/lib/types'
import { PlayerCard } from './home'
import { useBidding } from './bidding'
import { ClubArt, RealSquads } from './real'

export function Clubs() {
  const { league, visit, mine, show, state, tab, go } = useGame()
  const [query, search] = useState('')
  const list = league.teams.filter((t) =>
    normalize(club[t.clubId].name + ' ' + t.manager.name).includes(normalize(query)),
  )
  return (
    <div className="stack">
      <div className="row between wrap">
        <Tabs
          options={{ league: 'Clubes da liga', real: 'Elencos reais' }}
          value={tab || 'league'}
          change={(v) => go('clubs', v)}
        />
        {tab !== 'real' && (league.teams.length > 4 || query) && (
          <SearchBox value={query} onChange={search} placeholder="Buscar clube ou técnico" />
        )}
      </div>
      {tab === 'real' ? (
        <RealSquads />
      ) : (
        <>
          <div className="teams">
            {list.map((t) => (
              <button
                key={t.clubId}
                data-club={t.clubId}
                className="panel club-tile"
                onClick={() => visit(t)}
              >
                <ClubArt
                  id={t.clubId}
                  list={roster(t)}
                  subtitle={t.manager.name + (t.clubId === mine?.clubId ? ' · Você' : '')}
                />
                <div className="row between tile-numbers">
                  <div>
                    <small>Caixa</small>
                    <b className="lime">{euros(t.cash)}</b>
                  </div>
                  <div>
                    <small>Elenco</small>
                    <b>{euros(total(t))}</b>
                  </div>
                  <div>
                    <small>Força</small>
                    <b>{strength(t, clubs)}</b>
                  </div>
                  <ChevronRight size={18} />
                </div>
              </button>
            ))}
          </div>
          {!list.length && <Empty>Nenhum clube encontrado.</Empty>}
          {league.status === 'lobby' && !league.joinBlocked && (
            <button className="primary" onClick={() => show({ kind: state.user ? 'join' : 'profile' })}>
              {mine ? 'Trocar de clube' : 'Escolher clube'}
            </button>
          )}
        </>
      )}
    </div>
  )
}

type Selection = { formation: string; style: Style; lineup: string[] }
type Panel = 'clubs' | 'formation' | 'style' | { player: string } | null
const catalog = new Map(Object.entries(players))
const roleNames: Record<string, string> = {
  GOL: 'Goleiro',
  LE: 'Lateral esquerdo',
  ZAG: 'Zagueiro',
  LD: 'Lateral direito',
  MC: 'Meia central',
  ME: 'Meia esquerda',
  MD: 'Meia direita',
  MEI: 'Meia ofensivo',
  VOL: 'Volante',
  PE: 'Ponta esquerda',
  PD: 'Ponta direita',
  CA: 'Centroavante',
}
const plans = {
  balanced: [Scale, 'Distribui o time entre ataque e defesa.'],
  attack: [Swords, 'Cria mais chances e deixa espaço na defesa.'],
  defense: [ShieldCheck, 'Protege a área e reduz as chances dos dois lados.'],
  counter: [Zap, 'Explora o espaço atrás de times que pressionam ou avançam muito.'],
  press: [Scan, 'Força erros na saída de bola e se expõe a contra-ataques.'],
} as const

// The engine stores the goalkeeper first. Display the attacking line at the top.
function lines(formation: string) {
  let slot = 0
  return [1, ...formation.split('-').map(Number)]
    .map((n) => Array.from({ length: n }, () => slot++))
    .reverse()
}

function FormationDiagram({ formation }: { formation: string }) {
  const rows = lines(formation)
  return (
    <svg viewBox="0 0 58 54" width="58" height="54" aria-hidden="true">
      <g fill="none" stroke="currentColor" opacity=".24">
        <rect x="2" y="2" width="54" height="50" rx="4" />
        <path d="M2 27H56M19 52V45H39V52M19 2V9H39V2" />
        <circle cx="29" cy="27" r="7" />
      </g>
      {rows.map((row, j) =>
        row.map((slot, i) => (
          <circle
            key={slot}
            cx={29 + (i - (row.length - 1) / 2) * Math.min(13, 48 / row.length)}
            cy={9 + (j * 36) / (rows.length - 1)}
            r={2.45}
            fill="currentColor"
          />
        )),
      )}
    </svg>
  )
}

function Pitch({
  team,
  selection,
  canEdit,
  pick,
}: {
  team: Team
  selection: Selection
  canEdit: boolean
  pick: (p: Player) => void
}) {
  const roles = formations[selection.formation]
  const rows = lines(selection.formation)
  return (
    <div
      className="lu-pitch"
      data-lines={rows.length}
      role="group"
      aria-label={'Titulares no esquema ' + selection.formation}
    >
      <svg viewBox="0 0 320 360" preserveAspectRatio="none" className="lu-grass" aria-hidden="true">
        <g fill="none" stroke="currentColor" strokeWidth="1.15">
          <rect x="12" y="10" width="296" height="340" rx="2" />
          <path d="M12 180H308 M82 10V63H238V10 M126 10V30H194V10 M82 350V297H238V350 M126 350V330H194V350" />
          <path d="M132 63Q160 89 188 63 M132 297Q160 271 188 297 M12 22Q24 22 24 10 M296 10Q296 22 308 22 M12 338Q24 338 24 350 M296 350Q296 338 308 338" />
          <circle cx="160" cy="180" r="41" />
        </g>
        {[47, 180, 313].map((y) => (
          <circle key={y} cx={160} cy={y} r="2" fill="currentColor" />
        ))}
      </svg>
      {rows.map((row) => (
        <div className="lu-line" key={row[0]} data-size={row.length}>
          {row.map((slot) => {
            const p = players[selection.lineup[slot]]
            if (!p) return null
            const role = roles[slot]
            const rating = effectiveRating(p, role)
            const penalty = p.rating - rating
            const title =
              p.name +
              ' · ' +
              roleNames[role] +
              ' · ' +
              rating +
              (penalty ? ' (−' + penalty + ' fora de posição)' : '')
            return (
              <button
                type="button"
                className="lu-slot"
                key={slot}
                data-slot={slot}
                data-role={role}
                data-mismatch={!!penalty || undefined}
                title={title}
                aria-label={(canEdit ? 'Alterar ' : 'Ver ') + title}
                onClick={() => pick(p)}
              >
                <span className="lu-portrait">
                  <BadgePortrait p={p} clubId={team.clubId} />
                  <span className="lu-grade">{rating}</span>
                  <span className="lu-role">{role}</span>
                </span>
                <span className="lu-name">{p.shortName}</span>
              </button>
            )
          })}
        </div>
      ))}
    </div>
  )
}

function SwapSheet({
  player,
  team,
  selection,
  close,
  replace,
}: {
  player: Player
  team: Team
  selection: Selection
  close: () => void
  replace: (lineup: string[]) => void
}) {
  const { show } = useGame()
  const [query, setQuery] = useState('')
  const [tab, choose] = useState('bench')
  const { lineup, formation } = selection
  const roles = formations[formation]
  const slot = lineup.indexOf(player.id)
  const fromBench = slot < 0
  const goalie = player.position === 'GOL'
  const switching = !fromBench && tab === 'starters'
  const options = roster(team)
    .filter((p) => {
      if (p.id === player.id || (p.position === 'GOL') !== goalie) return false
      if (lineup.includes(p.id) !== (fromBench || switching)) return false
      return normalize(p.name + ' ' + p.shortName).includes(normalize(query.trim()))
    })
    .map((p) => {
      const other = lineup.indexOf(p.id)
      const pos = fromBench ? other : slot
      const next = [...lineup]
      if (fromBench) next[other] = player.id
      else {
        next[slot] = p.id
        if (switching) next[other] = player.id
      }
      const role = roles[pos]
      const incoming = fromBench ? player : p
      const newRating = effectiveRating(incoming, role)
      const penalty = incoming.rating - newRating
      const reversePenalty = switching ? player.rating - effectiveRating(player, roles[other]) : 0
      return { p, next, role, other, penalty, reversePenalty, newRating }
    })
    .sort((a, b) =>
      fromBench
        ? a.penalty - b.penalty
        : a.penalty + a.reversePenalty - b.penalty - b.reversePenalty || b.newRating - a.newRating,
    )
  return (
    <Sheet title={fromBench ? 'Escolha quem sai' : 'Alterar titular'} close={close}>
      <div className="lu-out row">
        <BadgePortrait p={player} clubId={team.clubId} />
        <span className="grow">
          <small>{fromBench ? 'Entra em campo' : roles[slot] + ' · ' + roleNames[roles[slot]]}</small>
          <b>{player.name}</b>
          <small>
            {player.position} · Nota {player.rating}
          </small>
        </span>
        <button
          className="text-btn"
          onClick={() => {
            close()
            show({ kind: 'player', id: player.id })
          }}
        >
          Ver ficha
          <ChevronRight size={14} />
        </button>
      </div>
      {!fromBench && !goalie && (
        <Tabs
          options={{ bench: 'Reservas', starters: 'Trocar posições' }}
          value={tab}
          change={(v) => {
            choose(v)
            setQuery('')
          }}
        />
      )}
      {!goalie && (
        <SearchBox
          value={query}
          onChange={setQuery}
          placeholder={fromBench || switching ? 'Buscar titular' : 'Buscar reserva'}
        />
      )}
      <div className="lu-substitutes">
        {options.map(({ p, next, role, other, penalty, reversePenalty, newRating }) => (
          <button
            key={p.id}
            className="row prow"
            data-player={p.id}
            disabled={
              !validTactics(
                next.map((id) => players[id]),
                formation,
              )
            }
            onClick={() => replace(next)}
          >
            <span className="rating">{p.rating}</span>
            <BadgePortrait p={p} clubId={team.clubId} />
            <span className="grow">
              <b>{p.name}</b>
              <small>
                {other < 0 ? p.position : roles[other]} · #{p.number}
                {switching
                  ? ' · ' + player.shortName + ' vai para ' + roles[other]
                  : fromBench
                    ? ' · ' + player.shortName + ' entra em ' + role
                    : ' · ' + euros(p.value)}
              </small>
              {penalty > 0 && (
                <small className="lu-amber">
                  {fromBench ? player.shortName + ' · ' : ''}Fora de posição · {role} {newRating} (−{penalty})
                </small>
              )}
              {reversePenalty > 0 && (
                <small className="lu-amber">
                  {player.shortName} em {roles[other]} · −{reversePenalty} na nota
                </small>
              )}
            </span>
            <ArrowLeftRight size={17} className="lime" />
          </button>
        ))}
        {!options.length && (
          <Empty>{query ? 'Nenhum jogador encontrado.' : 'Nenhum substituto disponível.'}</Empty>
        )}
      </div>
    </Sheet>
  )
}

export function Squad() {
  const { team, mine, league, show, visit, act, busy } = useGame()
  const { canSend, marketOpen } = useBidding()
  const c = club[team.clubId]
  const own = mine?.clubId === team.clubId
  const canEdit = own && ['open', 'lobby'].includes(league.status)
  const [panel, setPanel] = useState<Panel>(null)
  const [draft, setDraft] = useState<Selection>()
  const [grid, setGrid] = useState(false)
  const [query, search] = useState(''),
    [pos, setPos] = useState('ALL')
  const list = roster(team)
  const visible = list.filter(
    (p) =>
      (pos === 'ALL' || p.position === pos) &&
      normalize(p.name + ' ' + p.shortName).includes(normalize(query)),
  )
  const original = formationOf(team, catalog)
  const current: Selection = {
    formation: original,
    style: team.style ?? 'balanced',
    lineup: team.formation
      ? team.lineup
      : arrange(team.lineup.map((id) => players[id]).filter(Boolean), original, team.lineup),
  }
  const editing = !!draft && canEdit
  const selection = editing ? draft : current
  const { lineup, formation, style } = selection
  const [StyleIcon] = plans[style]
  const chosen = lineup.map((id) => players[id])
  const valid = validTactics(chosen, formation) && lineup.every((id) => team.players.includes(id))
  const preview = { ...team, ...selection }
  const practice = canEdit ? practiceFixture(league, team.clubId) : undefined
  const outOfPosition = chosen.filter(
    (p, i) => p && p.position !== rolePosition(formations[formation][i]),
  ).length
  const close = () => setPanel(null)
  const select = (patch: Partial<Selection>) => {
    if (canEdit) setDraft({ ...selection, ...patch })
    close()
  }
  function pick(p: Player) {
    if (canEdit) setPanel({ player: p.id })
    else show({ kind: 'player', id: p.id })
  }
  async function save() {
    if (!canEdit || !valid || busy) return
    if (await act({ type: 'lineup', players: lineup, formation, style }, 'Escalação salva'))
      setDraft(undefined)
  }
  function train(playable = false) {
    if (!practice || !valid || busy) return
    const match = simulatePractice(preview, practice, clubs)
    if (playable) show({ kind: 'play', match, clubId: team.clubId })
    else show({ kind: 'replay', match, label: 'Treino · sem pontos', practice: true })
  }
  return (
    <div className="stack lu">
      <section className="panel club-title row between wrap" data-club={team.clubId}>
        <button
          className="row lu-club"
          aria-label={'Ver outros clubes · ' + c.name}
          onClick={() => setPanel('clubs')}
        >
          <Crest id={team.clubId} size={60} />
          <span className="grow">
            <span className="lu-club-name">
              {c.name}
              <ChevronDown size={20} />
            </span>
            <small>
              {team.manager.name} · {list.length} jogadores
            </small>
          </span>
        </button>
        <div className="row club-stats">
          <div>
            <small>Caixa</small>
            <b className="lime">{euros(team.cash)}</b>
          </div>
          <div>
            <small>Valor do elenco</small>
            <b>{euros(total(team))}</b>
          </div>
          <Print team={valid ? preview : team} />
        </div>
        {!own && mine && canTrade(team) && (team.ai ? marketOpen : canSend) && (
          <button className="primary" onClick={() => show({ kind: 'offer', target: team.clubId })}>
            <ArrowLeftRight size={17} />
            {team.ai ? 'Comprar jogadores' : 'Negociar'}
          </button>
        )}
      </section>
      <div className="columns roster">
        <aside className="panel block lu-board" data-editing={editing}>
          <Head title="Escalação">
            <div className="row lu-strength">
              <span>Força</span>
              <b>{valid ? strength(preview, clubs) : '—'}</b>
            </div>
          </Head>
          <div className="lu-controls">
            <button
              aria-label={'Esquema tático · ' + formation}
              onClick={() => setPanel('formation')}
              disabled={!canEdit || busy}
            >
              <Network size={17} />
              <b>{formation}</b>
              {canEdit && <ChevronDown size={15} />}
            </button>
            <button
              aria-label={'Estilo de jogo · ' + styles[style]}
              onClick={() => setPanel('style')}
              disabled={!canEdit || busy}
            >
              <StyleIcon size={17} />
              <b>{styles[style]}</b>
              {canEdit && <ChevronDown size={15} />}
            </button>
          </div>
          <Pitch team={team} selection={selection} canEdit={canEdit} pick={pick} />
          {outOfPosition > 0 && (
            <small className="row lu-amber" role="status">
              <TriangleAlert size={15} />
              {outOfPosition === 1
                ? '1 jogador fora de posição'
                : outOfPosition + ' jogadores fora de posição'}{' '}
              · Nota reduzida
            </small>
          )}
          {canEdit &&
            (editing ? (
              <>
                <div className="lu-actions">
                  <button className="secondary" disabled={busy} onClick={() => setDraft(undefined)}>
                    Cancelar
                  </button>
                  <button className="primary" disabled={!valid || busy} onClick={save}>
                    <Check size={17} />
                    Salvar escalação
                  </button>
                </div>
                <button
                  className="text-btn lu-auto"
                  disabled={busy}
                  onClick={() => select({ lineup: arrange(list, formation) })}
                >
                  <WandSparkles size={16} />
                  Escalar melhores
                </button>
              </>
            ) : (
              <button className="primary full" onClick={() => setDraft(current)}>
                <PencilLine size={16} />
                Editar escalação
              </button>
            ))}
          {practice && (
            <button
              type="button"
              className="secondary full lu-practice"
              aria-label={'Testar tática contra ' + club[practice.rival.clubId].name + ' · Treino sem pontos'}
              disabled={!valid || busy}
              onClick={() => train()}
            >
              <Crest id={practice.rival.clubId} size={31} />
              <span className="grow">
                <small>Treino · sem pontos</small>
                {club[practice.rival.clubId].name}
              </span>
              <span className="text-btn">
                <Play size={14} fill="currentColor" />
                Testar tática
              </span>
            </button>
          )}
          {practice && (
            <button className="primary full" onClick={() => train(true)} disabled={!valid || busy}>
              <Gamepad2 size={18} /> Jogar treino com esta escalação
            </button>
          )}
          {own && !canEdit && league.status !== 'finished' && (
            <small className="row">
              <LockKeyhole size={14} />
              Edição liberada na próxima janela.
            </small>
          )}
        </aside>
        <section className="panel block">
          <Head title={editing ? 'Escolha um jogador' : 'Elenco completo'}>
            {!editing && <ViewChoice grid={grid} change={setGrid} />}
          </Head>
          <div className="row between wrap">
            <SearchBox value={query} onChange={search} />
            <Tabs
              value={pos}
              change={setPos}
              options={{ ALL: 'Todos', GOL: 'GOL', DEF: 'DEF', MEI: 'MEI', ATA: 'ATA' }}
            />
          </div>
          <div className={grid && !editing ? 'squad-cards' : 'squad-list'}>
            {visible.map((p) =>
              grid && !editing ? (
                <PlayerCard key={p.id} p={p} team={team} />
              ) : (
                <PlayerRow
                  key={p.id}
                  p={p}
                  team={team}
                  selectable={editing}
                  selected={editing && lineup.includes(p.id)}
                  onClick={editing ? () => pick(p) : undefined}
                />
              ),
            )}
            {!visible.length && <Empty>Nenhum jogador encontrado.</Empty>}
          </div>
          <small>Valores de referência · Base de {snapshot}</small>
        </section>
      </div>
      {panel === 'clubs' && (
        <Sheet title="Ver elenco" close={close}>
          {editing && <small className="lu-amber">Trocar de clube descarta as alterações não salvas.</small>}
          <div className="lu-list">
            {league.teams.map((t) => (
              <button
                className="row"
                key={t.clubId}
                aria-pressed={team.clubId === t.clubId}
                onClick={() => {
                  close()
                  if (team.clubId !== t.clubId) visit(t)
                }}
              >
                <Crest id={t.clubId} size={37} />
                <span className="grow">
                  <b>{club[t.clubId].name}</b>
                  <small>
                    {t.manager.name}
                    {mine?.clubId === t.clubId ? ' · Você' : ''}
                  </small>
                </span>
                <strong>{euros(t.cash)}</strong>
                {team.clubId === t.clubId ? <Check size={17} /> : <ChevronRight size={17} />}
              </button>
            ))}
          </div>
        </Sheet>
      )}
      {canEdit && panel === 'formation' && (
        <Sheet title="Esquema tático" close={close}>
          <p>O novo esquema pode trazer reservas para o time titular.</p>
          <div className="lu-shapes">
            {Object.keys(formations).map((shape) => (
              <button
                key={shape}
                aria-pressed={shape === formation}
                onClick={() =>
                  shape === formation
                    ? close()
                    : select({ formation: shape, lineup: arrange(list, shape, lineup) })
                }
              >
                <FormationDiagram formation={shape} />
                <b>{shape}</b>
              </button>
            ))}
          </div>
        </Sheet>
      )}
      {canEdit && panel === 'style' && (
        <Sheet title="Estilo de jogo" close={close}>
          <div className="lu-list">
            {(Object.keys(styles) as Style[]).map((key) => {
              const [Icon, description] = plans[key]
              return (
                <button
                  className="row"
                  key={key}
                  aria-pressed={style === key}
                  onClick={() => (key === style ? close() : select({ style: key }))}
                >
                  <Icon size={23} />
                  <span className="grow">
                    <b>{styles[key]}</b>
                    <small>{description}</small>
                  </span>
                  {style === key && <Check size={18} />}
                </button>
              )
            })}
          </div>
        </Sheet>
      )}
      {canEdit && panel && typeof panel === 'object' && team.players.includes(panel.player) && (
        <SwapSheet
          player={players[panel.player]}
          team={team}
          selection={selection}
          close={close}
          replace={(next) => select({ lineup: next })}
        />
      )}
    </div>
  )
}
