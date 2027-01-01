'use client'
import { useState } from 'react'
import {
  ArrowRight,
  ChevronRight,
  Copy,
  LogOut,
  Plus,
  ShieldCheck,
  Trash2,
  Trophy,
  UserPlus,
  Users,
  Zap,
} from 'lucide-react'
import {
  clubs,
  club,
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
import { PlayerInfo, OfferForm } from './market'
import { PrintPreview } from './print'
import { MatchReplay } from './replay'
import { RoundShowcase } from './broadcast'
import { fromMillions } from '@/lib/money'
import { EmailLogin } from './email-login'
import { Notifications } from './bidding'
import { DEFAULT_BID_MINUTES } from '@/lib/auction'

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
        if (create)
          act(
            {
              type: 'create',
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
          <div className="two-grid">
            <label>
              Caixa em milhões (€)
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
          <small>Caixa igual para todos. Até duas rodadas de 5 minutos por janela.</small>
        </>
      ) : (
        <p>Caixa inicial de {euros(league.budget)} por clube.</p>
      )}
      <h3>{clubId ? club[clubId].name : 'Escolha seu clube'}</h3>
      <div className="chooser">
        {clubs.map((c) => {
          const taken = !create && league.teams.find((t) => t.clubId === c.id)
          return (
            <button
              key={c.id}
              type="button"
              className={'row ' + (clubId === c.id ? 'selected' : '')}
              aria-pressed={clubId === c.id}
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
      <button className="primary full" disabled={busy || !clubId}>
        {create ? 'Criar campeonato' : mine ? 'Trocar de clube' : 'Confirmar participação'}{' '}
        <ArrowRight size={17} />
      </button>
      {!create && mine && league.ownerId !== state.user.id && (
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
function Control() {
  const { league, act, busy, show, go } = useGame()
  const status = league.status
  const next = status === 'lobby' ? 'start' : status === 'open' ? 'close' : 'reopen'
  const enough = league.teams.length >= 2
  return (
    <>
      <div>
        <h3>{league.name}</h3>
        <p className="hint">
          {league.teams.length} {league.teams.length === 1 ? 'clube' : 'clubes'} · {euros(league.budget)} por
          clube · Janelas de {league.windowHours}h
        </p>
      </div>
      <p>
        {league.live
          ? 'Rodada em andamento. O mercado reabre após os jogos, exceto na final.'
          : status === 'lobby'
            ? enough
              ? 'Ao iniciar, as inscrições terminam, os jogos são sorteados e o mercado abre.'
              : 'Convide pelo menos mais um participante para começar.'
            : status === 'open'
              ? 'As propostas pendentes expiram e as escalações ficam bloqueadas. Cada rodada dura 5 minutos, com até duas seguidas.'
              : status === 'closed'
                ? 'Reabra o mercado antes do fim do intervalo para iniciar uma nova janela.'
                : 'Campeonato encerrado.'}
      </p>
      {league.live ? (
        <button className="primary full" onClick={() => go('live')}>
          Assistir ao vivo
        </button>
      ) : (
        status !== 'finished' && (
          <button
            className="primary full"
            disabled={busy || !enough}
            onClick={() =>
              act(
                { type: next },
                next === 'start'
                  ? 'Campeonato iniciado'
                  : next === 'close'
                    ? 'Rodada iniciada'
                    : 'Mercado aberto',
              )
            }
          >
            {next === 'start'
              ? 'Confirmar início'
              : next === 'close'
                ? 'Fechar mercado e iniciar jogos'
                : 'Reabrir mercado'}{' '}
            <ArrowRight size={17} />
          </button>
        )
      )}
      <button className="secondary full" onClick={() => show({ kind: 'invite' })}>
        Compartilhar campeonato
      </button>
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
    leagues: 'Campeonatos',
    join: mine ? 'Trocar de clube' : 'Participar da liga',
    create: 'Criar campeonato',
    admin: 'Autorizar criadores',
    profile: 'Minha conta',
    notifications: 'Notificações',
    invite: 'Compartilhar liga',
    control: 'Gerenciar liga',
    rules: 'Como jogar',
    player: 'Ficha do jogador',
    offer:
      modal.kind === 'offer' && modal.bid
        ? 'Cobrir oferta'
        : modal.kind === 'offer' && modal.counter
          ? 'Contraproposta'
          : 'Nova proposta',
    print: 'Imagem da escalação',
  }
  return (
    <Sheet title={titles[modal.kind]} close={() => show(null)}>
      {message && (
        <div className="dialog-message" role="status">
          {message}
        </div>
      )}
      {modal.kind === 'notifications' ? (
        <Notifications />
      ) : modal.kind === 'profile' ? (
        <Profile />
      ) : modal.kind === 'leagues' ? (
        <Leagues />
      ) : modal.kind === 'create' || modal.kind === 'join' ? (
        <Signup create={modal.kind === 'create'} />
      ) : modal.kind === 'control' ? (
        <Control />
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
          <details>
            <summary>
              <b>Propostas e transferências</b>
            </summary>
            <p>
              No Mercado, negocie até três jogadores de cada lado. Digite valores em milhões de euros. A
              transferência é imediata após o aceite. Propostas pendentes expiram ao fechar o mercado.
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
              Com o mercado fechado, os jogos da rodada acontecem simultaneamente. Acompanhe ao vivo por 5
              minutos a cada rodada. O mercado reabre após duas rodadas, exceto no fim do torneio.
            </p>
            <p>
              Vitórias valem 3 pontos e empates valem 1. Avançam os 8 melhores. Com 4 a 7 clubes, passam 4.
              Com 2 ou 3, passam 2.
            </p>
            <p>
              O mata-mata tem ida e volta. A final é única, em campo neutro. Em caso de empate no confronto, a
              decisão vai para os pênaltis.
            </p>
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
