'use client'
import { dealNotices } from '@/lib/deal-notices'
import { isOwner } from '@/lib/ownership'
import { useCallback, useEffect, useRef, useState } from 'react'
import {
  ArrowLeftRight,
  Bell,
  ChevronDown,
  ChevronRight,
  Clock3,
  House,
  Plus,
  Shield,
  Trophy,
  Users,
  X,
} from 'lucide-react'
import type { League, State } from '@/lib/types'
import {
  Context,
  Command,
  Game,
  club,
  Modal,
  View,
  useGame,
  initials,
  leagueStatus,
  euros,
  Wait,
  Crest,
} from '@/ui/common'
import { MobileBack, replaceGameUrl } from '@/ui/mobile-back'
import { formatLabel, marketPaused } from '@/lib/formats'
import { DuelBanner } from '@/ui/duel-lobby'
import { Home } from '@/ui/home'
import { Competition } from '@/ui/competition'
import { Market } from '@/ui/market'
import { Clubs, Squad } from '@/ui/squad'
import { PushSettings, useOfferPush } from '@/ui/push-settings'
import { Modals } from '@/ui/modals'
import { EmailLogin } from '@/ui/email-login'
import { OfferReminder, marketNotices, lot, outbidNotices } from '@/ui/bidding'
import { useLeagueFeed } from '@/ui/feed'
import { LiveCenter, LiveStrip, ClubPreview } from '@/ui/live'

const links = [
  { id: 'home', name: 'Visão geral', short: 'Início', icon: House },
  { id: 'squad', name: 'Meu elenco', short: 'Elenco', icon: Users },
  { id: 'market', name: 'Mercado', short: 'Mercado', icon: ArrowLeftRight },
  { id: 'league', name: 'Competição', short: 'Liga', icon: Trophy },
  { id: 'clubs', name: 'Clubes', short: 'Clubes', icon: Shield },
] as const
function Brand() {
  return (
    <span className="brand">
      <svg viewBox="0 0 44 34" fill="currentColor">
        <path d="M0 32 23 2h9l10 30H15l6.1-8h10.2L27 11.1 11 32Z" />
      </svg>
      <span className="brand-lockup">
        ARENA<span>MASTER FC</span>
      </span>
    </span>
  )
}
function Header({ view }: { view: View }) {
  const { state, go, show, incoming, mine, act, toast } = useGame()
  const u = state.user
  const alerts = mine && state.league ? marketNotices(state.league.offers, mine.clubId) : []
  const unread = alerts.filter((a) => a.unread)
  const count = incoming + unread.length
  return (
    <header>
      <div className="container row">
        <button aria-label="ARENA MASTER FC · Início" onClick={() => go('home')}>
          <Brand />
        </button>
        {state.league && (
          <nav aria-label="Navegação principal">
            {links.map(({ id, name, short, icon: Icon }) => (
              <button
                key={id}
                aria-current={view === id || (id === 'league' && view === 'live') ? 'page' : undefined}
                aria-label={
                  id === 'market' && incoming ? 'Mercado · ' + incoming + ' para responder' : undefined
                }
                onClick={() => go(id, id === 'market' && incoming ? 'offers' : '')}
              >
                <Icon size={20} />
                <span>{name}</span>
                {id === 'market' && incoming > 0 && (
                  <b className="market-pending" aria-hidden="true">
                    {incoming > 99 ? '99+' : incoming}
                  </b>
                )}
                <span>{short}</span>
              </button>
            ))}
          </nav>
        )}
        <div className="row account">
          {mine && (state.league?.status === 'open' || alerts.length > 0) && (
            <button
              className="bell"
              data-incoming={incoming > 0 || undefined}
              aria-label={
                'Notificações · ' + incoming + ' propostas recebidas e ' + unread.length + ' avisos não lidos'
              }
              onClick={() => {
                toast('')
                show({ kind: 'notifications' })
                if (unread.length) void act({ type: 'readAlerts', offerIds: unread.map((a) => a.offer.id) })
              }}
            >
              <Bell size={21} />
              {count > 0 && <span className="bell-count">{count > 99 ? '99+' : count}</span>}
            </button>
          )}
          {mine && (
            <button
              className="my-badge"
              aria-label={'Meu clube · ' + club[mine.clubId].name}
              onClick={() => go('squad')}
            >
              <Crest id={mine.clubId} size={34} />
            </button>
          )}
          {u ? (
            <button
              className="row profile"
              aria-label="Perfil e configurações"
              onClick={() => show({ kind: 'profile' })}
            >
              {u.picture ? (
                <img className="avatar" src={u.picture} alt="" referrerPolicy="no-referrer" />
              ) : (
                <span className="avatar">{initials(u)}</span>
              )}
              <b>{u.name.split(' ')[0]}</b>
              <ChevronDown size={16} />
            </button>
          ) : (
            <button className="secondary" onClick={() => show({ kind: 'profile' })}>
              {state.emailAuth ? 'Entrar com e-mail' : 'Entrar'}
            </button>
          )}
        </div>
      </div>
    </header>
  )
}
function Timer({ deadline }: { deadline: number }) {
  const { offset } = useGame()
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [])
  const s = Math.max(0, Math.ceil((deadline - now - offset) / 1000))
  return (
    <span className="timer row">
      <Clock3 size={16} />
      {[Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60]
        .map((v) => String(v).padStart(2, '0'))
        .join(':')}
    </span>
  )
}
function Topbar() {
  const { show, league, state } = useGame()
  const next = league.rounds.find((r) => !r.playedAt)
  const phase = league.champion
    ? 'Encerrado'
    : !next || next.stage === 'league'
      ? formatLabel(league)
      : next.stage === 'final'
        ? 'Final'
        : 'Mata-mata'
  const manages = isOwner(league, state.user?.id)
  return (
    <div className="topbar row between">
      <div className="row">
        <button className="league-btn row" onClick={() => show({ kind: 'leagues' })}>
          <Trophy size={23} />
          <b>{league.name}</b>
          <ChevronDown size={19} />
        </button>
        {!league.live && next && <span className="phase">{phase}</span>}
      </div>
      {!league.live && (
        <button
          className="market-state row"
          title={manages ? 'Gerenciar liga' : 'Regras da liga'}
          onClick={() => show({ kind: manages ? 'control' : 'rules' })}
        >
          <span className={'status ' + league.status}>
            <i />
            {leagueStatus[league.status]}
          </span>
          {league.deadline && <Timer deadline={league.deadline} />}
        </button>
      )}
    </div>
  )
}

export default function Page() {
  const [state, setState] = useState<State | null>(null)
  const push = useOfferPush(state?.emailAuth && !state.demo ? state.user?.id : undefined)
  const [view, setView] = useState<View>('home')
  const [tab, setTab] = useState('')
  const launched = useRef('')
  const [modal, show] = useState<Modal | null>(null)
  const [notification, setNotification] = useState<{ leagueId: string; offerId: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState('')
  const [info, setInfo] = useState('')
  const [focus, select] = useState('')
  const [preview, setPreview] = useState('')
  const [offset, setOffset] = useState(0)
  const [effects, setEffects] = useState(true)
  const [systemReduced, setSystemReduced] = useState(false)
  const previous = useRef<State | null>(null)
  const motion = effects && !systemReduced
  useEffect(() => {
    const media = matchMedia('(prefers-reduced-motion: reduce)')
    const sync = () => setSystemReduced(media.matches)
    sync()
    media.addEventListener('change', sync)
    try {
      setEffects(localStorage.getItem('arena-motion') !== 'off')
    } catch {}
    return () => media.removeEventListener('change', sync)
  }, [])
  useEffect(() => {
    document.documentElement.dataset.motion = motion ? 'on' : 'off'
  }, [motion])
  function setMotion(enabled: boolean) {
    setEffects(enabled)
    try {
      localStorage.setItem('arena-motion', enabled ? 'on' : 'off')
    } catch {}
  }
  const ref = useRef(0),
    lock = useRef(false),
    msg = useRef<ReturnType<typeof setTimeout> | null>(null)
  const toast = useCallback((s: string) => {
    setInfo(s)
    if (msg.current) clearTimeout(msg.current)
    msg.current = setTimeout(() => setInfo(''), 4200)
  }, [])
  const load = useCallback(
    async (id?: string, action?: Command, background = false): Promise<boolean> => {
      if (lock.current) return false
      const token = ++ref.current
      if (!background) {
        lock.current = true
        setBusy(true)
      }
      try {
        const requestStart = Date.now()
        const url = '/api/game' + (id ? '?leagueId=' + encodeURIComponent(id) : '')
        const response = await fetch(
          url,
          action
            ? {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ ...action, leagueId: id }),
              }
            : { cache: 'no-store' },
        )
        const json = await response.json()
        if (!action && !background && id && response.status === 404 && token === ref.current) {
          lock.current = false
          replaceGameUrl('/')
          return await load()
        }
        if (!response.ok) throw Error(json.error || 'Falha ao carregar os dados.')
        if (token !== ref.current) return false
        if (typeof json.serverNow === 'number')
          setOffset(json.serverNow - Date.now() + Math.min(500, (Date.now() - requestStart) / 2))
        setState((old) =>
          background &&
          old?.league &&
          old.league.id === json.league?.id &&
          (old.serverNow ?? 0) > (json.serverNow ?? 0)
            ? old
            : json,
        )
        setFailure('')
        if (!background) {
          let path = json.league ? '/?leagueId=' + encodeURIComponent(json.league.id) : '/'
          const query = new URLSearchParams(location.search)
          const offerId = query.get('offerId')
          if (
            !action &&
            id &&
            id === json.league?.id &&
            query.get('leagueId') === id &&
            offerId &&
            /^[a-zA-Z0-9_-]{1,80}$/.test(offerId)
          ) {
            setPreview('')
            if (json.user) show({ kind: 'inbox', offerId })
            else {
              // The email login reloads this URL after verification.
              path += '&offerId=' + encodeURIComponent(offerId)
              show({ kind: 'profile' })
            }
          }
          replaceGameUrl(path)
        }
        return true
      } catch (err) {
        if (token !== ref.current) return false
        const s =
          err instanceof Error && err.name === 'Error'
            ? err.message
            : 'Não foi possível conectar ao jogo. Tente novamente.'
        if (!background) {
          setFailure(s)
          toast(s)
        }
        return false
      } finally {
        if (!background) {
          lock.current = false
          setBusy(false)
        }
      }
    },
    [toast],
  )
  useEffect(() => {
    const query = new URLSearchParams(location.search)
    void load(query.get('leagueId') || undefined)
    if (!('serviceWorker' in navigator)) return
    function openNotification({ data }: MessageEvent) {
      if (
        data?.type !== 'arena:offer' ||
        ![data.leagueId, data.offerId].every(
          (id) => typeof id === 'string' && /^[a-zA-Z0-9_-]{1,80}$/.test(id),
        )
      )
        return
      setNotification({ leagueId: data.leagueId, offerId: data.offerId })
    }
    navigator.serviceWorker.addEventListener('message', openNotification)
    return () => navigator.serviceWorker.removeEventListener('message', openNotification)
  }, [load])
  useEffect(() => {
    if (!notification || busy || lock.current) return
    replaceGameUrl('/?' + new URLSearchParams(notification))
    setNotification(null)
    void load(notification.leagueId)
  }, [busy, notification, load])
  const id = state?.league?.id
  const reconnecting = useLeagueFeed(state, setState, load, offset)
  useEffect(() => {
    const prior = previous.current
    const current = state?.league
    if (!current || !prior?.league || prior.league.id !== current.id || prior.user?.id !== state?.user?.id) {
      previous.current = state
      return
    }
    if ((current.season ?? 1) !== (prior.league.season ?? 1)) {
      previous.current = state
      launched.current = ''
      setNotification(null)
      go('home')
      toast('Campeonato reiniciado. Inscrições abertas.')
      return
    }
    // Wait until the other dialog closes to preserve any offer being drafted or replay in progress.
    if (modal || preview) return
    previous.current = state
    const first = prior.league.rounds.filter((r) => r.playedAt).length
    const played = current.rounds.filter((r) => r.playedAt)
    if (current.live) {
      if (current.live.round !== prior.league.live?.round) {
        if (view === 'live' || view === 'home') go('live')
        else toast('Bola rolando! Acompanhe a rodada ao vivo.')
      }
      return
    }
    if (played.length > first) {
      if (view === 'live') go('league', 'results')
      const previousPair =
        played.length >= 2 && Number(played.at(-1)?.playedAt) - Number(played.at(-2)?.playedAt) === 300000
      show({ kind: 'rounds', first: previousPair ? played.length - 2 : first, revealed: true })
      return
    }
    const own = current.teams.find((t) => t.manager.id === state?.user?.id)
    const arrived = current.offers.find(
      (o) =>
        o.status === 'pending' &&
        o.to === own?.clubId &&
        !prior.league!.offers.some((old) => old.id === o.id),
    )
    const beaten =
      own &&
      outbidNotices(current.offers, own.clubId).find(
        (a) =>
          a.unread &&
          !prior.league!.offers.some((prev) => prev.id === a.offer.id && prev.status === 'outbid'),
      )
    const done = own
      ? dealNotices(current.offers, own.clubId).filter(
          (a) =>
            a.unread &&
            !prior.league!.offers.some((prev) => prev.id === a.offer.id && prev.status === 'accepted'),
        )
      : []
    if (done.length) {
      const { from, to } = done[0].offer
      toast(
        done.length === 1
          ? 'Transferência concluída · ' + club[from].name + ' e ' + club[to].name
          : done.length + ' transferências concluídas. Confira o sino.',
      )
    } else if (beaten) {
      const challenger = beaten.replacement
      toast(
        challenger
          ? 'Oferta superada · ' + club[challenger.from].name + ' ofereceu ' + euros(lot(challenger).value)
          : 'Oferta superada. Confira o sino.',
      )
    } else if (arrived) toast(club[arrived.from].name + ' enviou uma proposta')
    else if (prior.league.status === 'open' && marketPaused(current))
      toast('Mercado fechado pelo organizador')
    else if (prior.league.status === 'closed' && current.status === 'open')
      toast('Mercado reaberto para negociações')
  }, [state, modal, toast, preview, view])
  function go(v: View, t = '') {
    show(null)
    setPreview('')
    setTab(t)
    setView(v)
    select('')
    window.scrollTo(0, 0)
  }
  const act: Game['act'] = async (action, s) => {
    const ok = await load(id, action)
    if (ok) {
      if (
        ['create', 'demo', 'logout', 'join', 'switch', 'leave', 'restart', 'start', 'reopen'].includes(
          action.type,
        )
      )
        go('home')
      else if (action.type === 'close' || action.type === 'startGames') go('live')
      else if (action.type === 'offer') go('market', action.direct ? 'history' : 'offers')
      else if (
        ![
          'grant',
          'revoke',
          'readAlerts',
          'addParticipant',
          'removeParticipant',
          'addOwner',
          'removeOwner',
        ].includes(action.type)
      )
        show(null)
      if (s && action.type !== 'close' && action.type !== 'startGames') toast(s)
    }
    return ok
  }
  if (!state)
    return (
      <div className="loading stack center">
        <Brand />
        {failure ? (
          <>
            <p>{failure}</p>
            <button className="primary" onClick={() => load()}>
              Voltar ao início
            </button>
          </>
        ) : (
          <Wait />
        )}
      </div>
    )
  const league = state.league as League
  const mine = league?.teams.find((t) => t.manager.id === state.user?.id)
  const team = league?.teams.find((t) => t.clubId === focus) ?? mine ?? league?.teams[0]
  const ctx: Game = {
    push,
    state,
    league,
    mine,
    team,
    busy,
    offset,
    reconnecting,
    inspect: (clubId) => {
      const target = league?.teams.find((t) => t.clubId === clubId)
      if (modal || !target) setPreview(clubId)
      else {
        go('squad')
        select(clubId)
      }
    },
    motion,
    setMotion,
    systemReduced,
    tab,
    act,
    go,
    show,
    toast,
    incoming: league?.offers.filter((o) => o.to === mine?.clubId && o.status === 'pending').length ?? 0,
    switchLeague: async (id) => {
      if (await load(id)) go('home')
    },
    visit: (t) => {
      go('squad')
      select(t.clubId)
    },
  }
  return (
    <Context.Provider value={ctx}>
      {(league || state.user) && <Header view={view} />}
      <main className="container" key={[id, league?.season ?? 1, view].join('/')}>
        <span key={tab + ':' + focus} className="arena-transition" aria-hidden="true" />
        {league && !(view === 'live' && league.live) && <Topbar />}
        {mine && <DuelBanner modal={modal} launched={launched} />}
        {league?.live && view !== 'live' && modal?.kind !== 'play' && <LiveStrip />}
        {ctx.incoming > 0 && !(view === 'market' && tab === 'offers') && <OfferReminder />}
        {mine && view === 'home' && !league.live && league.status !== 'finished' && <PushSettings hint />}
        {!team && !league ? (
          <section className="arena-entry">
            <div className="entry-cover">
              <div className="entry-wordmark">{!state.user && <Brand />}</div>
              <div className="entry-title">
                <span className="kicker">Futebol europeu</span>
                <h1>
                  Seu clube.
                  <br />
                  Sua estratégia.
                </h1>
                <p>Monte o elenco, negocie com amigos e dispute a taça.</p>
              </div>
            </div>
            <div className="entry-card panel block">
              {state.emailAuth && !state.user ? (
                <EmailLogin mailtrap={state.mailtrap} />
              ) : (
                <>
                  <Trophy size={40} className="lime" />
                  <h2>{state.user ? 'Bem-vindo, ' + state.user.name + '!' : 'Entrar no campeonato'}</h2>
                  {state.user?.canCreate ? (
                    <>
                      <p>Crie seu campeonato e convide os participantes para escolher os clubes.</p>
                      <button className="primary full" onClick={() => show({ kind: 'create' })}>
                        Criar campeonato <Plus size={18} />
                      </button>
                      {state.user.admin && (
                        <button className="secondary full" onClick={() => show({ kind: 'admin' })}>
                          Autorizar criadores
                        </button>
                      )}
                    </>
                  ) : (
                    <p>
                      {state.user
                        ? 'Ainda não há campeonatos. Entre por convite ou peça permissão para criar uma liga.'
                        : 'O administrador precisa configurar o envio de códigos por e-mail.'}
                    </p>
                  )}
                </>
              )}
            </div>
          </section>
        ) : !team ? (
          <section className="no-team panel stack">
            <Trophy size={48} />
            <h1>{league?.name ?? 'Entre na disputa'}</h1>
            <p>
              {league
                ? 'Escolha seu clube para participar.'
                : state.user && !state.user.canCreate
                  ? 'Ainda não há ligas. O administrador pode liberar a criação de campeonatos para seu e-mail.'
                  : 'Escolha seu clube, reúna seus amigos e dispute o título europeu.'}
            </p>
            <div className="row wrap">
              <button
                className="primary"
                onClick={() =>
                  show({
                    kind: !state.user
                      ? 'profile'
                      : league
                        ? 'join'
                        : state.user.canCreate
                          ? 'create'
                          : 'leagues',
                  })
                }
              >
                {!state.user
                  ? 'Entrar com e-mail'
                  : league
                    ? 'Escolher clube'
                    : state.user.canCreate
                      ? 'Criar liga'
                      : 'Ver campeonatos'}{' '}
                <ChevronRight size={18} />
              </button>
            </div>
          </section>
        ) : view === 'live' ? (
          league.live ? (
            <LiveCenter key={league.live.round} suspended={modal?.kind === 'play'} />
          ) : (
            <Competition />
          )
        ) : view === 'home' ? (
          <Home />
        ) : view === 'league' ? (
          <Competition />
        ) : view === 'clubs' ? (
          <Clubs />
        ) : view === 'squad' ? (
          <Squad
            key={[
              team.clubId,
              team.manager.id,
              team.formation,
              team.style,
              team.lineup.join(','),
              state.user?.id,
              !!league.live,
            ].join(':')}
          />
        ) : (
          <Market />
        )}
        <footer className="row between wrap">
          <button onClick={() => show({ kind: 'rules' })}>Como jogar</button>
          <div className="row">
            {state.demo && <button onClick={() => show({ kind: 'profile' })}>Modo demonstração</button>}
            {view === 'home' && league?.status === 'open' && isOwner(league, state.user?.id) && (
              <button onClick={() => show({ kind: 'control' })}>Gerenciar liga</button>
            )}
          </div>
        </footer>
      </main>
      {modal && (
        <Modals
          key={modal.kind === 'offer' && modal.bid ? 'bid-' + modal.bid.id : modal.kind}
          modal={modal}
          message={info}
        />
      )}
      <MobileBack />
      {preview && <ClubPreview id={preview} close={() => setPreview('')} />}
      {info && !modal && (
        <button className="toast row" role="status" onClick={() => setInfo('')}>
          {info}
          <X size={16} />
        </button>
      )}
    </Context.Provider>
  )
}
