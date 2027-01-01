'use client'
import { hasManager } from '@/lib/ownership'
import { useState } from 'react'
import { ArrowLeftRight, Check, ChevronDown, ChevronRight, Gavel, Plus, Send, X } from 'lucide-react'
import {
  club,
  players,
  euros,
  roster,
  Crest,
  ClubLink,
  PlayerRow,
  BadgePortrait,
  ViewChoice,
  useGame,
  normalize,
  positionNames,
  SearchBox,
  Tabs,
  Empty,
  snapshot,
  date,
} from './common'
import type { Offer, Team } from '@/lib/types'
import type { Modal } from './common'
import { PlayerCard } from './home'
import { fromMillions, millions } from '@/lib/money'
import { BidClock, useBidding, lot, leading } from './bidding'

const statuses = {
  pending: 'Pendente',
  declined: 'Recusada',
  cancelled: 'Cancelada',
  expired: 'Expirada',
  countered: 'Contraproposta',
  accepted: 'Aceita',
  outbid: 'Superada',
}
function Terms({
  ids,
  money,
  id,
  label,
  requested,
}: {
  ids: string[]
  money: number
  id: string
  label?: string
  requested?: boolean
}) {
  const { show } = useGame()
  return (
    <div className="terms">
      <ClubLink id={id} className="row trade-club">
        <Crest id={id} size={25} />
        <b>{label || (requested ? 'Pede ao ' + club[id].name : club[id].name + ' oferece')}</b>
      </ClubLink>
      {ids.map((pid) => (
        <button
          className="row"
          key={pid}
          type="button"
          disabled={!!label}
          onClick={() => show({ kind: 'player', id: pid })}
        >
          <BadgePortrait p={players[pid]} clubId={id} link={!label} />
          <span className="grow">{players[pid].name}</span>
          <small>
            {players[pid].position} · #{players[pid].number}
          </small>
        </button>
      ))}
      {money > 0 && (
        <strong className="lime">
          {ids.length ? ' + ' : ''}
          {euros(money)}
        </strong>
      )}
    </div>
  )
}
function Trade({ offer: o, leader = false }: { offer: Offer; leader?: boolean }) {
  const { mine, act, show, busy } = useGame()
  const [confirm, set] = useState(false)
  const incoming = mine?.clubId === o.to,
    mineOffered = mine?.clubId === o.from
  const { canCover, canAccept, canSend, available: active } = useBidding(o)
  const item = active && leader ? lot(o) : undefined
  const canBid = !!mine && !incoming && !mineOffered && !!item && canCover
  const direction = incoming
    ? 'Recebida'
    : mineOffered
      ? 'Enviada'
      : active && o.parentId
        ? 'Contraproposta'
        : date(new Date(o.updatedAt ?? o.createdAt))
  return (
    <section
      className="panel block trade"
      data-offer={o.id}
      data-needs-reply={(incoming && active) || undefined}
    >
      <div className="row between">
        <b>{incoming && active ? 'Para o seu clube' : direction}</b>
        <span className={active ? 'lime' : 'muted'}>
          {incoming && active
            ? canAccept
              ? 'Sua vez de responder'
              : 'Em leilão'
            : active && canAccept
              ? 'Aguardando resposta'
              : active && o.bidId
                ? mineOffered
                  ? 'Você lidera'
                  : 'Melhor lance'
                : statuses[o.status]}
        </span>
      </div>
      <Terms id={o.from} ids={o.give} money={o.money} />
      <Terms id={o.to} ids={o.want} money={-o.money} requested />
      {item && o.give.length > 0 && o.want.length > 0 && (
        <div className="bid-total row between">
          <small>Valor para {club[item.seller].code}</small>
          <b>{euros(item.value)}</b>
        </div>
      )}
      {active && (
        <BidClock
          offer={o}
          label={incoming ? 'Pode aceitar em' : !canSend ? 'Aceite em' : 'Tempo para cobrir'}
        />
      )}
      {confirm && incoming && active && (
        <p className="hint">Ao confirmar, os jogadores e o dinheiro mudam de clube imediatamente.</p>
      )}
      {active && (incoming || mineOffered || canBid) && (
        <div className="row wrap">
          {incoming ? (
            <>
              <button
                className="primary"
                disabled={busy || !canAccept}
                title={canAccept ? undefined : 'Aguarde o fim do prazo para coberturas'}
                onClick={() =>
                  confirm ? act({ type: 'accept', offerId: o.id }, 'Transferência concluída') : set(true)
                }
              >
                <Check size={17} />
                {confirm ? 'Confirmar transferência' : 'Aceitar'}
              </button>
              {confirm ? (
                <button className="secondary" onClick={() => set(false)}>
                  Voltar
                </button>
              ) : (
                <>
                  {canSend && (
                    <button className="secondary" onClick={() => show({ kind: 'offer', counter: o })}>
                      Negociar
                    </button>
                  )}
                  <button
                    className="text-btn danger"
                    disabled={busy}
                    onClick={() => act({ type: 'decline', offerId: o.id }, 'Oferta recusada')}
                  >
                    Recusar
                  </button>
                </>
              )}
            </>
          ) : canBid ? (
            <button className="primary full" disabled={busy} onClick={() => show({ kind: 'offer', bid: o })}>
              <Gavel size={17} /> Cobrir oferta
            </button>
          ) : (
            <button
              className="secondary"
              disabled={busy}
              onClick={() => act({ type: 'cancel', offerId: o.id }, 'Oferta cancelada')}
            >
              Retirar proposta
            </button>
          )}
        </div>
      )}
    </section>
  )
}
export function IncomingOffers({ offerId }: { offerId?: string }) {
  const { league, mine, go } = useGame()
  const pending = league.offers.filter((o) => o.status === 'pending' && o.to === mine?.clubId)
  const selected = pending.find((o) => o.id === offerId)
  return (
    <>
      {offerId && !selected && <p>Esta proposta não está mais disponível para você.</p>}
      {selected && <Trade key={selected.id} offer={selected} />}
      {pending
        .filter((o) => o !== selected)
        .map((o) => (
          <Trade key={o.id} offer={o} />
        ))}
      {!offerId && !pending.length && <p>Seu clube não tem propostas pendentes.</p>}
      <button className="text-btn" onClick={() => go('market', 'offers')}>
        Ver propostas da liga <ChevronRight size={16} />
      </button>
    </>
  )
}

export function Market() {
  const { mine, league, go, tab, show } = useGame()
  const [personal, setPersonal] = useState(false)
  const [search, setSearch] = useState(''),
    [pos, setPos] = useState('ALL'),
    [filter, setFilter] = useState('')
  const [count, setCount] = useState(24)
  const [grid, setGrid] = useState(true)
  const shortlist = league.teams
    .filter((t) => (filter ? filter === t.clubId : t.clubId !== mine?.clubId))
    .flatMap((team) => roster(team).map((p) => ({ p, team })))
    .filter(
      ({ p }) =>
        (pos === 'ALL' || p.position === pos) &&
        normalize(p.name + ' ' + p.shortName).includes(normalize(search)),
    )
    .sort((a, b) => b.p.value - a.p.value)
  const history = tab === 'history'
  const leaders = leading(league.offers)
  const activeCount = league.offers.filter((o) => o.status === 'pending').length
  const involved = (o: Offer) => o.to === mine?.clubId || o.from === mine?.clubId
  const filterMine = personal && mine && !history
  const rank = (o: Offer) => (o.status !== 'pending' ? 0 : o.to === mine?.clubId ? 2 : 1)
  const offers = league.offers
    .filter((o) => (history ? o.status === 'accepted' : !filterMine || involved(o)))
    .reverse()
    .sort((a, b) => rank(b) - rank(a))
  const { canSend, canPropose } = useBidding()
  const pending = offers.filter((o) => o.status === 'pending')
  const previous = offers.filter((o) => o.status !== 'pending')
  const separate = !history && pending.length > 0 && previous.length > 0
  return (
    <div className="stack">
      <div className="row between wrap">
        <Tabs
          value={tab || 'players'}
          options={{
            players: 'Jogadores',
            offers: 'Propostas' + (activeCount ? ' (' + activeCount + ')' : ''),
            history: 'Transferências',
          }}
          change={(v) => {
            setPersonal(false)
            go('market', v)
          }}
        />
        {mine && (
          <div className="row wrap">
            <span className="balance">
              Caixa <b className="lime">{euros(mine.cash)}</b>
            </span>
            {canPropose && (
              <button className="primary" onClick={() => show({ kind: 'offer' })}>
                <Plus size={17} />
                Nova proposta
              </button>
            )}
          </div>
        )}
      </div>
      {league.status === 'open' && !canSend && !history && (
        <small role="status">Fim da janela. Só as propostas já enviadas podem ser concluídas.</small>
      )}
      {tab === 'offers' || history ? (
        <>
          {!history && league.offers.length > 0 && (
            <div className="row between wrap bid-heading">
              <h2>{filterMine ? 'Meu clube' : 'Propostas da liga'}</h2>
              {mine && league.offers.some((o) => !involved(o)) && (
                <button className="text-btn" aria-pressed={personal} onClick={() => setPersonal(!personal)}>
                  {filterMine ? 'Ver todas' : 'Só meu clube'}
                </button>
              )}
            </div>
          )}
          {offers.length ? (
            <>
              <div className="two-grid">
                {(separate ? pending : offers).map((o) => (
                  <Trade
                    key={o.id}
                    offer={o}
                    leader={o.status === 'pending' && leaders.get(lot(o).key)?.id === o.id}
                  />
                ))}
              </div>
              {separate && (
                <details className="panel block">
                  <summary>Propostas anteriores ({previous.length})</summary>
                  <div className="two-grid">
                    {previous.map((o) => (
                      <Trade key={o.id} offer={o} />
                    ))}
                  </div>
                </details>
              )}
            </>
          ) : (
            <Empty>
              {history
                ? 'Nenhuma transferência concluída.'
                : filterMine
                  ? 'Seu clube ainda não tem propostas.'
                  : 'Ainda não há propostas na liga.'}
            </Empty>
          )}
        </>
      ) : (
        <section className="stack market-player-section">
          <div className="filters panel">
            <SearchBox value={search} onChange={setSearch} />
            <label className="club-select">
              {filter && (
                <ClubLink inline id={filter}>
                  <Crest id={filter} size={24} />
                </ClubLink>
              )}
              <select
                aria-label="Filtrar por clube"
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
              >
                <option value="">Outros clubes</option>
                {league.teams.map((t) => (
                  <option key={t.clubId} value={t.clubId}>
                    {club[t.clubId].name}
                  </option>
                ))}
              </select>
            </label>
            <Tabs
              options={{ ALL: 'Todos', GOL: 'GOL', DEF: 'DEF', MEI: 'MEI', ATA: 'ATA' }}
              value={pos}
              change={setPos}
            />
            <ViewChoice grid={grid} change={setGrid} />
          </div>
          <div className={grid ? 'market-cards' : 'player-grid panel block'}>
            {shortlist
              .slice(0, count)
              .map(({ p, team }) =>
                grid ? (
                  <PlayerCard key={p.id} p={p} team={team} />
                ) : (
                  <PlayerRow key={p.id} p={p} team={team} />
                ),
              )}
          </div>
          {!shortlist.length && <Empty>Nenhum jogador encontrado.</Empty>}
          {shortlist.length > count && (
            <button className="full secondary" onClick={() => setCount(count + 24)}>
              Ver mais jogadores <ChevronDown size={17} />
            </button>
          )}
        </section>
      )}
    </div>
  )
}
export function PlayerInfo({ id }: { id: string }) {
  const { league, mine, show, visit, go } = useGame()
  const p = players[id]
  const team = league.teams.find((t) => t.players.includes(id))
  const best = Array.from(leading(league.offers).values()).find((o) => {
    const item = lot(o)
    return item.seller === team?.clubId && item.ids.length === 1 && item.ids[0] === id
  })
  const { canPropose, canCover } = useBidding(best)
  if (!team || !p) return <Empty>Este jogador mudou de elenco.</Empty>
  const own = team.clubId === mine?.clubId
  const c = club[team.clubId]
  const valuation = p.valueDate
  return (
    <>
      <div className="bio" data-club={team.clubId}>
        <BadgePortrait p={p} clubId={team.clubId} link />
        <div>
          <span className="rating">{p.rating}</span>
          <h2>{p.name}</h2>
          <p>
            {positionNames[p.position]} · {p.number ? '#' + p.number : 'Sem número'}
          </p>
        </div>
      </div>
      {(p.heightCm || p.weightKg || p.foot) && (
        <dl className="player-measures" aria-label="Características do jogador">
          {p.heightCm && (
            <div>
              <dt>Altura</dt>
              <dd>{(p.heightCm / 100).toFixed(2).replace('.', ',')} m</dd>
            </div>
          )}
          {p.weightKg && (
            <div>
              <dt>Peso</dt>
              <dd>{p.weightKg} kg</dd>
            </div>
          )}
          {p.foot && (
            <div>
              <dt>Pé preferido</dt>
              <dd>{{ left: 'Esquerdo', right: 'Direito', both: 'Ambos' }[p.foot]}</dd>
            </div>
          )}
        </dl>
      )}
      <button className="row full" onClick={() => visit(team)}>
        <Crest id={c.id} />
        <div className="grow">
          <b>{c.name}</b>
          <small>{team.manager.name}</small>
        </div>
        <ChevronRight size={18} />
      </button>
      <div>
        <div className="statline">
          <span>Valor de mercado</span>
          <b className="lime">{p.value ? euros(p.value) : 'Indisponível'}</b>
        </div>
        <div className="statline">
          <span>Data da avaliação</span>
          <b>{valuation ? date(valuation) : snapshot}</b>
        </div>
        <div className="statline">
          <span>Escalação</span>
          <b>{team.lineup.includes(id) ? 'Titular' : 'Reserva'}</b>
        </div>
      </div>
      {best && (
        <button className="bid-summary row between full" onClick={() => go('market', 'offers')}>
          <span className="row">
            <Gavel size={17} /> Oferta atual
          </span>
          <b className="lime">{euros(lot(best).value)}</b>
          <ChevronRight size={16} />
        </button>
      )}
      {best && <BidClock offer={best} compact />}
      {best && canCover && !own && mine && lot(best).buyer !== mine.clubId ? (
        <button className="primary full" onClick={() => show({ kind: 'offer', bid: best })}>
          <Gavel size={17} /> Cobrir oferta
        </button>
      ) : best ? null : canPropose && hasManager(team) ? (
        <button
          className="primary full"
          onClick={() =>
            show(own ? { kind: 'offer', give: id } : { kind: 'offer', target: team.clubId, want: id })
          }
        >
          <ArrowLeftRight size={17} />
          {own ? 'Oferecer a outro clube' : 'Fazer proposta'}
        </button>
      ) : (
        <p className="hint">
          {mine ? 'Novas propostas indisponíveis.' : 'Você precisa de um clube para negociar.'}
        </p>
      )}
    </>
  )
}
function Picker({
  team,
  value,
  set,
  label,
  open,
  toggle,
}: {
  team: Team
  value: string[]
  set: (ids: string[]) => void
  label: string
  open: boolean
  toggle: (next: boolean) => void
}) {
  const [query, search] = useState('')
  const { toast } = useGame()
  const list = roster(team).filter((p) => normalize(p.name).includes(normalize(query)))
  return (
    <div className="picker">
      <button className="row between full" aria-expanded={open} onClick={() => toggle(!open)}>
        <ClubLink id={team.clubId} inline>
          <Crest id={team.clubId} size={24} />
        </ClubLink>
        <b>
          {label} ({value.length}/3)
        </b>
        <ChevronDown size={18} />
      </button>
      {open && value.length > 0 && (
        <div className="row wrap">
          {value.map((id) => (
            <button
              className="tag"
              key={id}
              aria-label={'Remover ' + players[id].name}
              onClick={() => set(value.filter((k) => k !== id))}
            >
              <BadgePortrait p={players[id]} clubId={team.clubId} />
              {players[id].shortName} <X size={13} />
            </button>
          ))}
        </div>
      )}
      {open && (
        <>
          <SearchBox value={query} onChange={search} />
          <div className="picker-list">
            {!list.length && <Empty>Nenhum jogador encontrado.</Empty>}
            {list.map((p) => (
              <PlayerRow
                p={p}
                team={team}
                key={p.id}
                selected={value.includes(p.id)}
                selectable
                onClick={() => {
                  if (value.includes(p.id)) set(value.filter((id) => id !== p.id))
                  else if (value.length < 3) set([...value, p.id])
                  else toast('Escolha até três jogadores de cada clube.')
                }}
              />
            ))}
          </div>
          <button className="secondary full" onClick={() => toggle(false)}>
            Concluir seleção
          </button>
        </>
      )}
    </div>
  )
}
function BidForm({ bid }: { bid: Offer }) {
  const { league, mine, busy, act, go, show } = useGame()
  const [send, select] = useState<string[]>([])
  const [picker, toggle] = useState(false)
  const [custom, setCustom] = useState<string | null>(null)
  const { seller, ids, value, key } = lot(bid)
  const best = leading(league.offers).get(key)
  const { canCover } = useBidding(best)
  if (!mine || !canCover || !best || best.id !== bid.id || [bid.from, bid.to].includes(mine.clubId)) {
    const retry = best && mine && ![best.from, best.to].includes(mine.clubId) && canCover
    return (
      <>
        <p role="status">
          {retry
            ? 'Outro clube já cobriu essa oferta.'
            : best && !canCover
              ? 'O prazo para cobrir terminou.'
              : 'Esta oferta não está mais disponível.'}
        </p>
        {retry && best ? (
          <button className="primary full" onClick={() => show({ kind: 'offer', bid: best })}>
            Ver novo lance · {euros(lot(best).value)}
          </button>
        ) : (
          <button className="secondary full" onClick={() => go('market', 'offers')}>
            Ver propostas
          </button>
        )}
      </>
    )
  }
  const assets = send.reduce((sum, id) => sum + players[id].value, 0)
  const suggested = assets > value ? 0 : Math.min(mine.cash, Math.max(0, value + 1_000_000 - assets))
  const amount = custom ?? millions(suggested)
  const money = fromMillions(amount)
  const total = (money ?? 0) + assets
  const problem =
    money === null
      ? 'Use um valor como 12,5.'
      : send.some((id) => !mine.players.includes(id))
        ? 'Um dos jogadores mudou de clube. Revise o lance.'
        : money > mine.cash
          ? 'O valor ultrapassa seu caixa.'
          : total <= value || (!send.length && !money)
            ? mine.cash + assets <= value
              ? 'Inclua jogadores para superar a oferta.'
              : 'O lance precisa superar ' + euros(value) + '.'
            : ''
  return (
    <>
      <BidClock offer={best} label="Tempo para cobrir" />
      <div className="bid-overview">
        <ClubLink id={seller} className="row">
          <Crest id={seller} size={25} /> <b>{club[seller].name}</b>
        </ClubLink>
        {ids.map((id) => (
          <div key={id} className="row">
            <BadgePortrait p={players[id]} clubId={seller} link />
            <span className="grow">
              <b>{players[id].name}</b>
              <small>
                {players[id].position} · #{players[id].number}
              </small>
            </span>
          </div>
        ))}
        <div className="row between">
          <small>Oferta atual</small>
          <b className="lime">{euros(value)}</b>
        </div>
      </div>
      <div>
        <div className="row between wrap">
          <label htmlFor="offer-money">Pagar em milhões</label>
          <small>
            Caixa <b>{euros(mine.cash)}</b>
          </small>
        </div>
        <div className="row price">
          <span className="millions-field">
            <input
              id="offer-money"
              inputMode="decimal"
              placeholder="0"
              value={amount}
              aria-invalid={!!problem}
              aria-describedby={problem ? 'offer-error' : undefined}
              onChange={(e) => setCustom(e.target.value)}
            />
            <span aria-hidden="true">€ mi</span>
          </span>
        </div>
      </div>
      <Picker team={mine} value={send} set={select} label="Incluir jogadores" open={picker} toggle={toggle} />
      {send.length > 0 && !picker && (
        <div className="row wrap bid-players">
          {send.map((id) => (
            <button
              key={id}
              className="row"
              onClick={() => select(send.filter((p) => p !== id))}
              aria-label={'Remover ' + players[id].name}
            >
              <BadgePortrait p={players[id]} clubId={mine.clubId} />
              {players[id].shortName} · {euros(players[id].value)}
              <X size={14} />
            </button>
          ))}
        </div>
      )}
      <div className="bid-total row between" aria-live="polite">
        <b>Seu lance</b>
        <strong className={problem ? 'muted' : 'lime'}>{money === null ? '—' : euros(total)}</strong>
      </div>
      {problem && (
        <small role="alert" id="offer-error" className="danger">
          {problem}
        </small>
      )}
      {!picker && (
        <button
          className="primary full"
          disabled={busy || !!problem}
          onClick={() =>
            act(
              { type: 'offer', bidId: bid.id, to: seller, want: ids, give: send, money: money! },
              'Lance enviado',
            )
          }
        >
          <Gavel size={17} /> Enviar lance
        </button>
      )}
    </>
  )
}
export function OfferForm({ modal }: { modal: Extract<Modal, { kind: 'offer' }> }) {
  const { mine } = useGame()
  const [source] = useState(mine?.clubId)
  if (!mine || source !== mine.clubId) return <Empty>Você não comanda mais este clube.</Empty>
  return modal.bid ? <BidForm bid={modal.bid} /> : <ProposalForm modal={modal} />
}
function ProposalForm({ modal }: { modal: Extract<Modal, { kind: 'offer' }> }) {
  const { league, mine, busy, act } = useGame()
  const { target, give, want, counter: o } = modal
  const other = league.teams.filter((t) => t.clubId !== mine?.clubId && hasManager(t))
  const [to, setTo] = useState(o?.from ?? target ?? other[0]?.clubId)
  const [send, setSend] = useState<string[]>(o?.want ?? (give ? [give] : []))
  const [get, setGet] = useState<string[]>(o?.give ?? (want ? [want] : []))
  const [picker, setPicker] = useState<'get' | 'send' | null>(null)
  const [mode, change] = useState(o ? (o.money > 0 ? 'get' : 'give') : give ? 'get' : 'give')
  const [amount, price] = useState(
    o
      ? millions(Math.abs(o.money))
      : want || give
        ? millions(
            Math.min(
              players[(want || give)!].value,
              give ? other.find((t) => t.clubId === to)?.cash || 0 : mine?.cash || 0,
            ),
          )
        : '',
  )
  const them = other.find((t) => t.clubId === to)
  const value = fromMillions(amount)
  const money = (value ?? 0) * (mode === 'give' ? 1 : -1)
  const receives = get.length > 0 || money < 0
  const sends = send.length > 0 || money > 0
  const incomplete = !receives || !sends
  const existing =
    !o && get.length && mine
      ? leading(league.offers).get(
          lot({
            id: 'draft',
            from: mine.clubId,
            to,
            give: send,
            want: get,
            money,
            status: 'pending',
            createdAt: 0,
          }).key,
        )
      : undefined
  const { canCover, canSend, minutes } = useBidding(existing)
  if (!mine || !them) return <Empty>Clube indisponível para negociação.</Empty>
  if (!canSend) return <Empty>Prazo para novas propostas encerrado.</Empty>
  if (o && !league.offers.some((p) => p.id === o.id && p.status === 'pending'))
    return <Empty>Esta proposta já foi encerrada.</Empty>
  const competing = existing && lot(existing).buyer !== mine.clubId ? lot(existing) : undefined
  const proposedValue = money + send.reduce((sum, id) => sum + players[id].value, 0)
  const problem =
    value === null
      ? 'Digite o valor em milhões, por exemplo 12,5.'
      : value > (mode === 'give' ? mine.cash : them.cash)
        ? 'O valor ultrapassa o caixa de quem vai pagar.'
        : existing && !canCover
          ? 'Lances encerrados para esses jogadores.'
          : existing && !competing
            ? 'Seu clube já participa da oferta atual. Confira em Propostas.'
            : competing && (money < 0 || proposedValue <= competing.value)
              ? 'Para cobrir, ofereça mais de ' + euros(competing.value) + ' em dinheiro ou jogadores.'
              : ''
  return (
    <>
      <label>
        Negociar com
        <span className="club-select">
          <ClubLink inline id={to}>
            <Crest id={to} size={24} />
          </ClubLink>
          <select
            disabled={!!o}
            value={to}
            onChange={(e) => {
              setTo(e.target.value)
              setGet([])
              setPicker(null)
            }}
          >
            {other.map((t) => (
              <option key={t.clubId} value={t.clubId}>
                {club[t.clubId].name} · {t.manager.name}
              </option>
            ))}
          </select>
        </span>
      </label>
      <div className="row between">
        <small>
          Seu caixa <b>{euros(mine.cash)}</b>
        </small>
        <small>
          Caixa do {club[to].code} <b>{euros(them.cash)}</b>
        </small>
      </div>
      <Picker
        key={to}
        team={them}
        value={get}
        set={setGet}
        label="Jogadores a receber"
        open={picker === 'get'}
        toggle={(open) => setPicker(open ? 'get' : null)}
      />
      <Picker
        team={mine}
        value={send}
        set={setSend}
        label="Jogadores a oferecer"
        open={picker === 'send'}
        toggle={(open) => setPicker(open ? 'send' : null)}
      />
      <div>
        <label htmlFor="offer-money">Valor em milhões de euros</label>
        <div className="row price">
          <select aria-label="Movimento de dinheiro" value={mode} onChange={(e) => change(e.target.value)}>
            <option value="give">Pagar</option>
            <option value="get">Receber</option>
          </select>
          <span className="millions-field">
            <input
              id="offer-money"
              inputMode="decimal"
              placeholder="0"
              aria-invalid={!!problem}
              aria-describedby={problem ? 'offer-error' : undefined}
              value={amount}
              onChange={(e) => price(e.target.value)}
            />
            <span aria-hidden="true">€ mi</span>
          </span>
        </div>
        {problem && (
          <small role="alert" className="danger" id="offer-error">
            {problem}
          </small>
        )}
      </div>
      {(!picker || !incomplete) && (receives || sends) && (
        <div className="summary" aria-label="Resumo da proposta" role="group">
          {receives && <Terms ids={get} money={-money} id={to} label="Você recebe" />}
          {sends && <Terms ids={send} money={money} id={mine.clubId} label="Você envia" />}
        </div>
      )}
      {competing && canCover && existing && <BidClock offer={existing} />}
      {competing && !problem && (
        <small role="status">
          Seu lance de {euros(proposedValue)} cobre a oferta de {euros(competing.value)}.
        </small>
      )}
      {!problem && incomplete && !picker && (
        <small role="status">
          {!send.length && !get.length
            ? 'Escolha pelo menos um jogador.'
            : !sends
              ? 'Ofereça um jogador ou escolha Pagar e informe o valor.'
              : 'Escolha um jogador a receber ou selecione Receber e informe o valor.'}
        </small>
      )}
      {!incomplete && !problem && !picker && (
        <small>O aceite fica disponível após {minutes} min sem novos lances.</small>
      )}
      <button
        className="primary full"
        disabled={busy || !!problem || incomplete}
        onClick={() =>
          act({ type: 'offer', to, give: send, want: get, money, parentId: o?.id }, 'Proposta enviada')
        }
      >
        <Send size={17} />
        Enviar {o ? 'contraproposta' : 'proposta'}
      </button>
    </>
  )
}
