'use client'
import { ClubSelection } from './club-selection'
import { useClubFilter } from './club-filter'
import { PushSettings } from './push-settings'
import { hasManager, isOwner } from '@/lib/ownership'
import { useState } from 'react'
import {
  ArrowRight,
  LockKeyhole,
  LockKeyholeOpen,
  Play,
  ChevronRight,
  Copy,
  LogOut,
  PencilLine,
  Plus,
  ShieldCheck,
  SkipForward,
  RotateCcw,
  Trash2,
  Trophy,
  UserPlus,
  Users,
  Zap,
} from 'lucide-react'
import {
  club,
  clubs,
  euros,
  Sheet,
  Crest,
  BadgePortrait,
  useGame,
  initials,
  leagueStatus,
  snapshot,
  type Modal,
} from './common'
import { PlayerInfo, OfferForm, IncomingOffers } from './market'
import { PrintPreview } from './print'
import { DuelPicker } from './duel-lobby'
import { PlayGame } from './play-game'
import { MatchReplay } from './replay'
import { RoundShowcase } from './broadcast'
import { fromMillions } from '@/lib/money'
import { EmailLogin } from './email-login'
import { Notifications } from './bidding'
import { DEFAULT_BID_MINUTES } from '@/lib/auction'
import { canEditFormat, formatLabel, legacyGroupDraw, marketPaused, stagePlan } from '@/lib/formats'
import { FormatPicker, FormatEditor, useFormatPicker } from './format-picker'
import { Members } from './members'
import { PrizeRules } from './prizes'

function Profile() {
  const { state, league, show, act, busy, motion, setMotion, systemReduced } = useGame()
  const { user: u } = state
  return (
    <>
      {u && (
        <div className="row">
          <span className="avatar">{initials(u)}</span>
          <div className="grow">
            <b>{u.name}</b>
            <small>{u.email}</small>
          </div>
        </div>
      )}
      <PushSettings />
      {state.emailAuth && !u && <EmailLogin mailtrap={state.mailtrap} />}
      {!state.emailAuth && !state.demo && !u && (
        <p>O administrador ainda precisa configurar o login por e-mail.</p>
      )}
      <button className="secondary full" onClick={() => show({ kind: 'leagues' })}>
        <Trophy size={18} />
        Campeonatos
      </button>
      {u?.canCreate && (
        <button className="primary full" onClick={() => show({ kind: 'create' })}>
          <Plus size={18} />
          Criar campeonato
        </button>
      )}
      {u?.admin && (
        <button className="secondary full" onClick={() => show({ kind: 'admin' })}>
          <ShieldCheck size={18} />
          Autorizar criadores
        </button>
      )}
      <button
        className="effect-option row"
        role="switch"
        aria-checked={motion}
        disabled={systemReduced}
        onClick={() => setMotion(!motion)}
      >
        <Zap size={18} />
        <span className="grow">
          Animações do jogo{systemReduced && <small>Movimento reduzido no dispositivo</small>}
        </span>
        <i aria-hidden="true" />
      </button>
      {state.demo && (
        <details open={!u}>
          <summary>Trocar perfil de demonstração</summary>
          <p className="hint">Perfis locais para testar negociações. Marco é o administrador.</p>
          <div className="personas">
            {state.personas?.map((m) => {
              const t = league?.teams.find((t) => t.manager.id === m.id)
              return (
                <button
                  key={m.id}
                  disabled={busy}
                  aria-pressed={u?.id === m.id}
                  className={'row ' + (u?.id === m.id ? 'selected' : '')}
                  onClick={() => act({ type: 'demo', userId: m.id }, 'Perfil de ' + m.name)}
                >
                  {t ? <Crest id={t.clubId} size={23} /> : <Users size={20} />}
                  <div>
                    {m.name}
                    <small>{t ? club[t.clubId].code : 'Sem clube'}</small>
                  </div>
                </button>
              )
            })}
          </div>
        </details>
      )}
      {u && (
        <button className="text-btn" onClick={() => act({ type: 'logout' }, 'Sessão encerrada')}>
          <LogOut size={17} />
          Sair
        </button>
      )}
    </>
  )
}
function Admin() {
  const { state, act, busy } = useGame()
  const [email, set] = useState('')
  return (
    <>
      <p>
        {state.demo
          ? 'Autorize o e-mail de um perfil de demonstração.'
          : 'A pessoa poderá criar ligas ao confirmar o e-mail com o código.'}
      </p>
      <form
        className="stack"
        onSubmit={async (e) => {
          e.preventDefault()
          if (await act({ type: 'grant', email }, 'Permissão concedida')) set('')
        }}
      >
        <label>
          E-mail autorizado
          <input
            type="email"
            required
            placeholder={state.demo ? 'ana@demo.local' : 'conta@gmail.com'}
            value={email}
            onChange={(e) => set(e.target.value)}
          />
        </label>
        <button className="primary full" disabled={busy}>
          <UserPlus size={17} />
          Autorizar
        </button>
      </form>
      {state.creators?.map((email) => (
        <div key={email} className="statline">
          <span>{email}</span>
          <button
            className="icon-btn"
            disabled={busy}
            aria-label={'Revogar acesso de ' + email}
            onClick={() => act({ type: 'revoke', email }, 'Permissão removida')}
          >
            <Trash2 size={17} />
          </button>
        </div>
      ))}
      <small>Administradores definidos no servidor têm acesso permanente.</small>
    </>
  )
}
function Leagues() {
  const { state, league, show, switchLeague } = useGame()
  return (
    <>
      {state.leagues.map((l) => (
        <button
          key={l.id}
          className="row full league-option"
          aria-current={l.id === league?.id ? 'true' : undefined}
          onClick={() => switchLeague(l.id)}
        >
          <Trophy className={l.id === league?.id ? 'lime' : ''} size={22} />
          <div className="grow">
            <b>{l.name}</b>
            <small>
              {leagueStatus[l.status]} · {l.count} {l.count === 1 ? 'clube' : 'clubes'}
              {l.joined ? ' · Participo' : ''}
            </small>
          </div>
          <ChevronRight size={17} />
        </button>
      ))}
      {!state.leagues.length && <p>Ainda não há campeonatos.</p>}
      {state.user?.canCreate ? (
        <button className="primary full" onClick={() => show({ kind: 'create' })}>
          <Plus size={18} />
          Criar campeonato
        </button>
      ) : state.user ? (
        <p className="hint">O administrador pode autorizar sua conta a criar campeonatos.</p>
      ) : (
        <button className="primary full" onClick={() => show({ kind: 'profile' })}>
          Entrar
        </button>
      )}
      {league && (
        <button className="secondary full" onClick={() => show({ kind: 'invite' })}>
          Copiar convite da liga
        </button>
      )}
      {state.user?.admin && (
        <button className="text-btn" onClick={() => show({ kind: 'admin' })}>
          Autorizar criadores <ChevronRight size={16} />
        </button>
      )}
    </>
  )
}
function Signup({ create }: { create: boolean }) {
  const { busy, league, mine, state, act, show, inspect } = useGame()
  const [name, rename] = useState(''),
    [budget, funds] = useState('150'),
    [windowHours, hours] = useState('48'),
    [bidMinutes, setBidMinutes] = useState(String(DEFAULT_BID_MINUTES))
  const [clubId, pick] = useState('')
  const picker = useFormatPicker()
  const eligible = create ? picker.selection.ids : league.allowedClubIds
  const { filters, visible } = useClubFilter(eligible)
  const selected =
    (!eligible || eligible.includes(clubId)) && (create || !league.teams.some((t) => t.clubId === clubId))
      ? clubId
      : ''
  if (!create && league.joinBlocked) return <p>Peça ao dono principal para adicionar você novamente.</p>
  if (!state.user)
    return (
      <button className="primary full" onClick={() => show({ kind: 'profile' })}>
        Entre para participar
      </button>
    )
  return (
    <form
      className="stack"
      onSubmit={(e) => {
        e.preventDefault()
        if (busy || !selected || (create && picker.invalid)) return
        if (create)
          act(
            {
              type: 'create',
              ...picker.config,
              allowedClubIds: picker.selection.ids,
              name,
              clubId,
              budget: fromMillions(budget) ?? 0,
              windowHours: Number(windowHours),
              bidMinutes: Number(bidMinutes),
            },
            'Liga criada. Convide os participantes!',
          )
        else act({ type: mine ? 'switch' : 'join', clubId }, 'Clube selecionado')
      }}
    >
      {create ? (
        <>
          <label>
            Nome do campeonato
            <input
              required
              minLength={3}
              maxLength={50}
              value={name}
              onChange={(e) => rename(e.target.value)}
              placeholder="Ex. Liga dos amigos"
            />
          </label>
          <ClubSelection selection={picker.selection} creatorClubId={selected} />
          <FormatPicker picker={picker} />
          <div className="two-grid">
            <label>
              Caixa inicial (€ mi)
              <input
                required
                inputMode="decimal"
                pattern="[0-9]{1,4}([,.][0-9]{1,6})?"
                title="De 1 a 1000 milhões. Use vírgula para decimais."
                value={budget}
                onChange={(e) => funds(e.target.value)}
              />
            </label>
            <label>
              Janela em horas
              <input
                required
                type="number"
                min={1}
                max={168}
                value={windowHours}
                onChange={(e) => hours(e.target.value)}
              />
            </label>
          </div>
          <label className="bid-config">
            Tempo para cobrir cada oferta
            <select value={bidMinutes} onChange={(e) => setBidMinutes(e.target.value)}>
              {Array.from({ length: 15 }, (_, i) => (
                <option key={i + 1} value={i + 1}>
                  {i + 1} min
                </option>
              ))}
            </select>
          </label>
        </>
      ) : (
        <>
          <p>
            {formatLabel(league)} · {euros(league.budget)} por clube
          </p>
          {league.format && (
            <PrizeRules
              league={league}
              format={league.format}
              winPrize={league.winPrize}
              drawPrize={league.drawPrize}
            />
          )}
        </>
      )}
      <h3>{selected ? 'Seu clube · ' + club[selected].name : 'Escolha seu clube'}</h3>
      {eligible?.length !== 0 && filters}
      <div className="chooser">
        {visible.map((c) => {
          const taken = !create && league.teams.find((t) => t.clubId === c.id)
          return (
            <button
              key={c.id}
              type="button"
              className={'row ' + (selected === c.id ? 'selected' : '')}
              aria-pressed={selected === c.id}
              onClick={() => (taken ? inspect(c.id) : pick(c.id))}
            >
              <BadgePortrait p={c.players[0]} clubId={c.id} link />
              <div className="grow">
                <b>{c.name}</b>
                <small>{taken ? 'Ocupado · ' + taken.manager.name : c.country}</small>
              </div>
            </button>
          )
        })}
      </div>
      <button className="primary full" disabled={busy || !selected || (create && picker.invalid)}>
        {create ? 'Criar campeonato' : mine ? 'Trocar de clube' : 'Confirmar participação'}{' '}
        <ArrowRight size={17} />
      </button>
      {!create && mine && !isOwner(league, state.user.id) && (
        <button
          type="button"
          className="text-btn danger"
          onClick={() => act({ type: 'leave' }, 'Você saiu do campeonato')}
        >
          Sair da liga
        </button>
      )}
    </form>
  )
}
function MarketControls() {
  const { league, act, busy } = useGame()
  const [selected, choose] = useState<'startGames' | 'closeMarket'>()
  const isOpen = league.status === 'open'
  const next = league.rounds.find((r) => r.playedAt === undefined)
  const pending = league.offers.filter((o) => o.status === 'pending').length
  const expiry =
    pending === 1 ? 'A proposta pendente vai expirar.' : pending + ' propostas pendentes vão expirar.'
  if (selected) {
    const play = selected === 'startGames'
    return (
      <div className="stack">
        <h3>{play ? 'Iniciar jogos agora?' : 'Fechar o mercado?'}</h3>
        <p>
          {play
            ? next?.stage === 'final'
              ? 'A final começa agora. Simulação de 5 min ou dois tempos de 5 min no modo jogado.'
              : 'Duas rodadas seguidas. Simulação de 5 min ou dois tempos de 5 min no modo jogado.'
            : 'Os jogos ficam em espera até você iniciar as rodadas ou reabrir o mercado.'}
        </p>
        {isOpen && <small>O mercado e as escalações ficam bloqueados. {pending > 0 && expiry}</small>}
        <button className="primary full" disabled={busy} onClick={() => void act({ type: selected })}>
          {play ? 'Confirmar início dos jogos' : 'Confirmar fechamento'}
        </button>
        <button className="secondary full" disabled={busy} onClick={() => choose(undefined)}>
          Cancelar
        </button>
      </div>
    )
  }
  return (
    <div className="stack">
      <div className="row between wrap">
        <b className={'status ' + league.status}>
          <i />
          {leagueStatus[league.status]}
        </b>
        {next && <small>{next.label}</small>}
      </div>
      <small>
        {isOpen
          ? 'Os jogos começam ao fim do prazo. Feche o mercado para colocar as rodadas em espera.'
          : 'Jogos em espera. Ao reabrir, a nova janela dura ' + league.windowHours + 'h.'}
      </small>
      <button className="primary full" disabled={busy || !next} onClick={() => choose('startGames')}>
        <Play size={17} fill="currentColor" /> Iniciar jogos
      </button>
      {isOpen ? (
        <button className="secondary full" disabled={busy} onClick={() => choose('closeMarket')}>
          <LockKeyhole size={17} /> Fechar mercado
        </button>
      ) : (
        <button
          className="secondary full"
          disabled={busy}
          onClick={() => void act({ type: 'reopen' }, 'Mercado aberto')}
        >
          <LockKeyholeOpen size={17} /> Abrir mercado
        </button>
      )}
    </div>
  )
}

type EndSelection = { scope: 'round' | 'stage'; version: number }

function StageConfirmation({ choice, back }: { choice: EndSelection; back: () => void }) {
  const { league, busy, act, go } = useGame()
  const plan = stagePlan(league, choice.scope)
  if (!plan || choice.version !== league.version)
    return (
      <div className="stack">
        <p>A liga foi atualizada. Confira a fase antes de avançar.</p>
        <button className="secondary full" onClick={back}>
          Voltar à gestão
        </button>
      </div>
    )
  const live = league.live
  const playing =
    live && league.rounds.find((r) => r.number === live.round)?.matches.some((m) => m.interactive)
  const pending = league.offers.filter((o) => o.status === 'pending').length
  const later = choice.scope === 'round' ? 'próxima rodada' : 'próxima fase'
  const remaining = plan.count - (playing ? 1 : 0)
  async function confirm(after: 'play' | 'wait') {
    if (!plan || busy) return
    const ok = await act({
      type: 'endStage',
      round: plan.first,
      scope: choice.scope,
      version: choice.version,
      after,
    })
    if (ok) {
      if (playing || after === 'play') go('live')
      else go('league', plan.closing ? 'table' : 'results')
    }
  }
  return (
    <div className="stack">
      <span className="kicker">{plan.title}</span>
      <h3>{plan.closing ? 'Encerrar o campeonato?' : 'Encerrar esta fase?'}</h3>
      {playing && <b>A rodada em jogo termina normalmente. A mudança acontece no apito final.</b>}
      {remaining > 0 && (
        <p>
          {remaining === 1
            ? 'A rodada pendente será simulada.'
            : `As ${remaining} rodadas pendentes serão simuladas.`}{' '}
          Os resultados anteriores serão mantidos.
        </p>
      )}
      <p>
        {plan.closing
          ? 'O campeão será definido e os prêmios serão pagos.'
          : 'A classificação e os prêmios serão atualizados.'}{' '}
        Não é possível desfazer.
      </p>
      {pending > 0 && <small>O mercado fecha e as propostas pendentes expiram.</small>}
      {!plan.closing && (
        <button className="primary full" disabled={busy} onClick={() => void confirm('play')}>
          <Play size={17} /> Encerrar e iniciar a {later}
        </button>
      )}
      <button
        className={(plan.closing ? 'primary' : 'secondary') + ' full'}
        disabled={busy}
        onClick={() => void confirm('wait')}
      >
        {plan.closing ? 'Confirmar encerramento' : 'Encerrar e aguardar'}
      </button>
      {!plan.closing && (
        <small>
          Se preferir aguardar, o mercado fica fechado até um dono abrir a janela ou iniciar os jogos.
        </small>
      )}
      <button className="text-btn" disabled={busy} onClick={back}>
        Cancelar
      </button>
    </div>
  )
}

function RestartConfirmation({ version, back }: { version: number; back: () => void }) {
  const { league, act, busy } = useGame()
  const changed = version !== league.version
  return (
    <div className="stack member-confirm">
      <span className="kicker">{league.name}</span>
      <h3>Reiniciar campeonato?</h3>
      <p>As inscrições vão reabrir. Donos, participantes, clubes e configurações serão mantidos.</p>
      <p>Os elencos voltam à formação original e cada clube começa com {euros(league.budget)}.</p>
      <p className="danger">
        Resultados, prêmios, transferências, ofertas e desafios serão apagados. Não é possível desfazer.
      </p>
      {league.restartBlocked ? (
        <p role="status">Aguarde o fim das partidas jogadas para reiniciar.</p>
      ) : changed ? (
        <p role="status">A liga mudou. Volte e confira os dados antes de confirmar.</p>
      ) : (
        <button
          type="button"
          className="secondary full restart-confirm"
          disabled={busy}
          onClick={() => void act({ type: 'restart', version })}
        >
          <RotateCcw size={17} /> Confirmar reinício
        </button>
      )}
      <button type="button" className="secondary full" disabled={busy} onClick={back}>
        {changed || league.restartBlocked ? 'Voltar' : 'Cancelar'}
      </button>
    </div>
  )
}

function Control() {
  const [restartVersion, chooseRestart] = useState<number>()
  const [ending, chooseEnd] = useState<EndSelection>()
  const { league, act, busy, show, go, state } = useGame()
  const [editing, setEditing] = useState(false)
  const [transferEmail, setTransferEmail] = useState('')
  const owner = isOwner(league, state.user?.id)
  const primary = league.ownerId === state.user?.id
  const editable = owner && canEditFormat(league)
  const canTransfer = primary || state.user?.admin
  if (editing && editable) return <FormatEditor cancel={() => setEditing(false)} />
  const status = league.status
  if (!owner && !canTransfer) return <p>Você não tem mais acesso à gestão desta liga.</p>
  if (owner && status !== 'lobby' && restartVersion !== undefined)
    return <RestartConfirmation version={restartVersion} back={() => chooseRestart(undefined)} />
  const restart = owner && status !== 'lobby' && (
    <button
      type="button"
      className="secondary full restart-league"
      disabled={busy}
      onClick={() => chooseRestart(league.version)}
    >
      <RotateCcw size={17} /> Reiniciar campeonato
    </button>
  )
  if (status === 'finished')
    return (
      <>
        <div>
          <h3>{league.name}</h3>
          <p className="hint">Campeonato encerrado</p>
        </div>
        {restart}
      </>
    )
  const minimum = league.format === 'groups' ? 4 : 2
  if (ending && owner) return <StageConfirmation choice={ending} back={() => chooseEnd(undefined)} />
  const total =
    status === 'lobby' && league.fillAI
      ? (league.allowedClubIds?.length ?? clubs.length)
      : league.teams.length
  const managed = league.teams.filter(hasManager).length
  const bots = league.fillAI ? total - managed : league.teams.filter((t) => t.ai).length
  const enough = total >= minimum
  const phase = stagePlan(league)
  const single = league.format === 'points' && !!phase && phase.count > 1
  const end = (scope: EndSelection['scope']) => chooseEnd({ scope, version: league.version })
  return (
    <>
      <div>
        <h3>{league.name}</h3>
        <p className="lime">{formatLabel(league)}</p>
        <p className="hint">
          {total} {total === 1 ? 'clube' : 'clubes'} · {managed}{' '}
          {managed === 1 ? 'participante' : 'participantes'} · {bots} com IA
        </p>
        <p className="hint">
          {euros(league.budget)} por clube · Janelas de {league.windowHours}h
        </p>
      </div>
      {primary && (
        <button className="secondary full" onClick={() => show({ kind: 'members' })}>
          <Users size={17} /> Participantes e donos
        </button>
      )}
      {editable && (
        <button className="secondary full" disabled={busy} onClick={() => setEditing(true)}>
          <PencilLine size={17} /> Editar campeonato e clubes
        </button>
      )}
      {owner &&
        (league.live ? (
          <button className="primary full" onClick={() => go('live')}>
            Assistir ao vivo
          </button>
        ) : status === 'lobby' ? (
          <>
            <p>
              {enough
                ? bots
                  ? `A IA assume ${bots} ${bots === 1 ? 'clube livre' : 'clubes livres'}. Ao iniciar, as inscrições terminam e o mercado abre.`
                  : 'Ao iniciar, as inscrições terminam, os jogos são sorteados e o mercado abre.'
                : `Convide mais participantes. São necessários pelo menos ${minimum} clubes para começar.`}
            </p>
            <button
              className="primary full"
              disabled={busy || !enough}
              onClick={() => void act({ type: 'start' }, 'Campeonato iniciado')}
            >
              Confirmar início <ArrowRight size={17} />
            </button>
          </>
        ) : status === 'open' || marketPaused(league) ? (
          <MarketControls key={status} />
        ) : status === 'closed' ? (
          <button
            className="primary full"
            disabled={busy}
            onClick={() => void act({ type: 'reopen' }, 'Mercado aberto')}
          >
            Abrir mercado
          </button>
        ) : (
          <p>Campeonato encerrado.</p>
        ))}
      {owner &&
        phase &&
        (league.stageEnd ? (
          <p className="notice">
            Ao fim da rodada, o jogo conclui a fase e{' '}
            {league.stageEnd.after === 'play' ? 'inicia a próxima.' : 'atualiza a classificação.'}
          </p>
        ) : (
          <div className="stack">
            <span className="kicker">
              {phase.title} · {phase.count} {phase.count === 1 ? 'rodada restante' : 'rodadas restantes'}
            </span>
            {single && (
              <button className="secondary full" disabled={busy} onClick={() => end('round')}>
                <SkipForward size={16} />
                Encerrar rodada {phase.first}
              </button>
            )}
            <button className="secondary full" disabled={busy} onClick={() => end('stage')}>
              {phase.closing ? <Trophy size={16} /> : <SkipForward size={16} />}
              {phase.closing ? 'Encerrar campeonato' : 'Encerrar fase'}
            </button>
          </div>
        ))}
      <button className="secondary full" onClick={() => show({ kind: 'invite' })}>
        Compartilhar campeonato
      </button>
      {canTransfer && (
        <details className="handover">
          <summary>Transferir posse</summary>
          <form
            className="stack"
            onSubmit={async (e) => {
              e.preventDefault()
              if (await act({ type: 'transfer', email: transferEmail }, 'Posse do campeonato transferida')) {
                setTransferEmail('')
              }
            }}
          >
            <label>
              E-mail do novo dono principal
              <input
                type="email"
                required
                placeholder={state.demo ? 'ana@demo.local' : 'participante@exemplo.com'}
                value={transferEmail}
                onChange={(e) => setTransferEmail(e.target.value)}
              />
            </label>
            <small>
              O participante escolhido assume a posse. O dono principal atual continua apenas como
              participante.
            </small>
            <button type="submit" className="secondary full" disabled={busy}>
              <ShieldCheck size={17} /> Confirmar transferência
            </button>
          </form>
        </details>
      )}
      {restart}
      <button className="text-btn" onClick={() => show({ kind: 'rules' })}>
        Regras do jogo
      </button>
    </>
  )
}
function Invite() {
  const { league, toast } = useGame()
  const url = location.origin + '/?leagueId=' + encodeURIComponent(league.id)
  return (
    <>
      <p>
        {league.status === 'lobby'
          ? 'Com este link, seus amigos podem escolher um clube.'
          : 'Inscrições encerradas. O link permite acompanhar a liga.'}
      </p>
      <input readOnly value={url} aria-label="Link do campeonato" onFocus={(e) => e.target.select()} />
      <button
        className="primary full"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(url)
            toast('Convite copiado')
          } catch {
            toast('Selecione e copie o link acima.')
          }
        }}
      >
        <Copy size={17} />
        Copiar link
      </button>
    </>
  )
}
export function Modals({ modal, message }: { modal: Modal; message: string }) {
  const { show, mine, league } = useGame()
  if (modal.kind === 'play') return <PlayGame modal={modal} />
  if (modal.kind === 'replay')
    return (
      <MatchReplay
        practice={modal.practice}
        match={modal.match}
        label={modal.label}
        close={() => show(modal.back ?? null)}
      />
    )
  if (modal.kind === 'rounds') return <RoundShowcase summary={modal} />
  const titles = {
    friendly: 'Jogar amistoso',
    leagues: 'Campeonatos',
    join: mine ? 'Trocar de clube' : 'Participar da liga',
    create: 'Criar campeonato',
    admin: 'Autorizar criadores',
    profile: 'Minha conta',
    notifications: 'Notificações',
    inbox: 'Propostas recebidas',
    invite: 'Compartilhar liga',
    control: 'Gerenciar liga',
    members: 'Participantes e donos',
    rules: 'Como jogar',
    player: 'Ficha do jogador',
    offer:
      modal.kind === 'offer' && modal.bid
        ? 'Cobrir oferta'
        : modal.kind === 'offer' && modal.counter
          ? 'Contraproposta'
          : modal.kind === 'offer' && league?.teams.some((t) => t.ai && t.clubId === modal.target)
            ? 'Mercado da IA'
            : 'Nova proposta',
    print: 'Imagem da escalação',
  }
  return (
    <Sheet
      title={titles[modal.kind]}
      close={() => show(null)}
      onBack={modal.kind === 'members' ? () => show({ kind: 'control' }) : undefined}
    >
      {message && (
        <div className="dialog-message" role="status">
          {message}
        </div>
      )}
      {modal.kind === 'friendly' ? (
        <DuelPicker />
      ) : modal.kind === 'notifications' ? (
        <Notifications />
      ) : modal.kind === 'inbox' ? (
        <IncomingOffers offerId={modal.offerId} />
      ) : modal.kind === 'profile' ? (
        <Profile />
      ) : modal.kind === 'leagues' ? (
        <Leagues />
      ) : modal.kind === 'create' || modal.kind === 'join' ? (
        <Signup create={modal.kind === 'create'} />
      ) : modal.kind === 'control' ? (
        <Control />
      ) : modal.kind === 'members' ? (
        <Members />
      ) : modal.kind === 'admin' ? (
        <Admin />
      ) : modal.kind === 'invite' ? (
        <Invite />
      ) : modal.kind === 'player' ? (
        <PlayerInfo id={modal.id} />
      ) : modal.kind === 'offer' ? (
        <OfferForm modal={modal} />
      ) : modal.kind === 'print' ? (
        <PrintPreview team={modal.team} />
      ) : (
        <>
          <p>
            Escolha um clube europeu. Todos começam com o mesmo caixa. Negocie e salve a escalação antes de o
            mercado fechar.
          </p>
          {league?.format && (
            <PrizeRules
              league={league}
              format={league.format}
              winPrize={league.winPrize}
              drawPrize={league.drawPrize}
            />
          )}
          <details>
            <summary>
              <b>Propostas e transferências</b>
            </summary>
            <p>Os clubes da IA vendem pelo valor de mercado. A compra é imediata, sem troca ou leilão.</p>
            <p>
              Entre participantes, negocie até três jogadores de cada lado. Digite valores em milhões de
              euros. A transferência é imediata após o aceite. Propostas pendentes expiram ao fechar o
              mercado.
            </p>
            <p>
              Todos veem as propostas. Para cobrir, ofereça mais pelos mesmos jogadores. Vale a soma do
              dinheiro e dos atletas que o vendedor recebe, descontando o que ele paga.
            </p>
            <p>
              Cada proposta ou novo lance abre {league?.bidMinutes ?? DEFAULT_BID_MINUTES} min para
              coberturas. O sino avisa quem foi superado. Quando o relógio zera, os lances terminam e quem
              recebeu a proposta pode aceitar.
            </p>
          </details>
          <details>
            <summary>
              <b>Escalação e estratégia</b>
            </summary>
            <p>
              Em Meu elenco, escolha o esquema e o estilo. Toque em um titular e depois no substituto. Também
              é possível trocar dois titulares de posição.
            </p>
            <p>
              Jogar no setor vizinho reduz a força em 6 pontos. Trocar a defesa pelo ataque ou vice-versa
              custa 13. Só goleiros podem jogar no gol.
            </p>
            <p>Os titulares, a formação, os estilos e o mando de campo afetam as chances de gol.</p>
          </details>
          <details>
            <summary>
              <b>Rodadas e classificação</b>
            </summary>
            <p>
              Ao fim do prazo, os jogos começam automaticamente. O organizador pode fechar o mercado e
              aguardar, reabrir as negociações ou iniciar os jogos antes do prazo. O mercado reabre após duas
              rodadas, exceto no fim do torneio. Simulações duram 5 min. Em campo, cada tempo dura 5 min.
            </p>
            <p>
              A vitória vale 3 pontos e o empate vale 1. Nos desempates, valem saldo de gols, gols marcados,
              vitórias e ordem do sorteio.
            </p>
            {league?.format === 'points' ? (
              <p>O líder da tabela ao fim da última rodada é o campeão.</p>
            ) : (
              <>
                {league?.format === 'groups' && !legacyGroupDraw(league) && (
                  <p>Só os dois primeiros de cada grupo avançam ao mata-mata.</p>
                )}
                {league && !league.format && (
                  <p>Avançam os 8 melhores. Com 4 a 7 clubes, passam 4. Com 2 ou 3, passam 2.</p>
                )}
                <p>
                  O mata-mata tem ida e volta. A final é única, em campo neutro. Em caso de empate no
                  confronto, a decisão vai para os pênaltis.
                </p>
              </>
            )}
          </details>
          <details>
            <summary>
              <b>Sobre os dados</b>
            </summary>
            <p>
              As trajetórias no campo ilustram os lances da simulação. O replay mantém o resultado original.
            </p>
            <p>
              Elencos de {snapshot}. Consulte a data de avaliação na ficha do jogador. O jogo calcula a força
              com base no valor estimado de mercado e na posição.
            </p>
            <small>
              Base adaptada de{' '}
              <a
                className="lime"
                href="https://huggingface.co/datasets/minmaxxxer/transfermarkt-player-market-values-2026-11"
                target="_blank"
                rel="noreferrer"
              >
                Transfermarkt Player Market Values
              </a>
              , por minmaxxxer, sob{' '}
              <a
                className="lime"
                target="_blank"
                rel="noreferrer"
                href="https://creativecommons.org/licenses/by/4.0/"
              >
                CC BY 4.0
              </a>
              . Fotos e escudos de TheSportsDB, 365Scores e SSC Napoli. As ilustrações da capa e do estádio
              foram geradas com IA.
            </small>
          </details>
        </>
      )}
    </Sheet>
  )
}
