'use client'
import { useState } from 'react'
import { ArrowLeft, Crown, ShieldPlus, UserMinus, UserPlus, ShieldMinus } from 'lucide-react'
import { hasManager, isOwner } from '@/lib/ownership'
import type { Manager } from '@/lib/types'
import { club, clubs, ClubLink, Crest, initials, useGame } from './common'

type Change = { type: 'addOwner' | 'removeOwner' | 'removeParticipant'; person: Manager }

function Confirmation({ change, cancel }: { change: Change; cancel: () => void }) {
  const { act, busy, league } = useGame()
  const { type, person } = change
  const team = league.teams.find((t) => t.manager.id === person.id)
  const promoting = type === 'addOwner'
  const removing = type === 'removeParticipant'
  const title = promoting ? 'Tornar dono' : removing ? 'Remover participante' : 'Remover função de dono'
  const message = promoting
    ? 'Dono adicionado'
    : removing
      ? 'Participante removido'
      : 'Função de dono removida'
  return (
    <div className="stack compact member-confirm">
      <h3>{title}?</h3>
      <b>
        {person.name}
        {team && ' · ' + club[team.clubId].name}
      </b>
      {promoting ? (
        <p>Poderá editar a liga, controlar o mercado e iniciar jogos. Só você poderá alterar os acessos.</p>
      ) : removing ? (
        <>
          <p>
            {league.status === 'lobby'
              ? 'O clube ficará livre. Para voltar, essa pessoa precisará ser adicionada por você.'
              : 'O clube segue com elenco, caixa, escalação e resultados. As propostas pendentes dele vão expirar e você poderá escolher outro treinador.'}
          </p>
          {isOwner(league, person.id) && (
            <b className="member-warning">Isso também remove a função de dono.</b>
          )}
        </>
      ) : (
        <p>Perde o acesso à gestão da liga.{team && ' Continua no comando do clube.'}</p>
      )}
      <button
        className={'full ' + (promoting ? 'primary' : 'secondary member-danger')}
        disabled={busy}
        onClick={async () => {
          if (
            await act(
              promoting ? { type: 'addOwner', userId: person.id } : { type, userId: person.id },
              message,
            )
          )
            cancel()
        }}
      >
        {title}
      </button>
      <button className="secondary full" onClick={cancel} disabled={busy}>
        Cancelar
      </button>
    </div>
  )
}

function AddMember({
  owner,
  available,
  initialClub,
  cancel,
}: {
  owner: boolean
  available: string[]
  initialClub: string
  cancel: () => void
}) {
  const { act, busy, league, state } = useGame()
  const [email, setEmail] = useState('')
  const [clubId, pick] = useState(initialClub || (available.length === 1 ? available[0] : ''))
  const [existing, choose] = useState('')
  const candidates = league.teams.filter((t) => hasManager(t) && !isOwner(league, t.manager.id))
  return (
    <form
      className="stack compact"
      onSubmit={async (e) => {
        e.preventDefault()
        const ok = owner
          ? await act(
              existing ? { type: 'addOwner', userId: existing } : { type: 'addOwner', email },
              'Dono adicionado',
            )
          : await act({ type: 'addParticipant', email, clubId }, 'Participante adicionado')
        if (ok) cancel()
      }}
    >
      <h3>{owner ? 'Adicionar dono' : 'Adicionar participante'}</h3>
      {owner && !!candidates.length && (
        <label>
          Escolher na liga
          <select value={existing} onChange={(e) => choose(e.target.value)}>
            <option value="">Usar e-mail cadastrado</option>
            {candidates.map(({ manager, clubId }) => (
              <option key={manager.id} value={manager.id}>
                {manager.name} · {club[clubId].name}
              </option>
            ))}
          </select>
        </label>
      )}
      {!existing && (
        <>
          <label>
            E-mail cadastrado
            <input
              type="email"
              required
              maxLength={254}
              autoComplete="off"
              autoCapitalize="none"
              placeholder={state.demo ? 'dani@demo.local' : 'nome@exemplo.com'}
              value={email}
              list={state.demo ? 'member-demo' : undefined}
              onChange={(e) => setEmail(e.target.value)}
            />
          </label>
          {state.demo && (
            <datalist id="member-demo">
              {state.personas?.map((p) => (
                <option key={p.id} value={p.id.slice(5) + '@demo.local'}>
                  {p.name}
                </option>
              ))}
            </datalist>
          )}
        </>
      )}
      {!owner && (
        <label>
          Clube disponível
          <select required value={clubId} onChange={(e) => pick(e.target.value)}>
            <option value="">Escolher clube</option>
            {available.map((id) => (
              <option key={id} value={id}>
                {club[id].name}
              </option>
            ))}
          </select>
        </label>
      )}
      {owner && (
        <p className="hint">
          Pode editar a liga, controlar o mercado e iniciar jogos, mesmo sem clube. Só você pode alterar os
          acessos.
        </p>
      )}
      <button className="primary full" disabled={busy || (!owner && !available.includes(clubId))}>
        {owner ? <ShieldPlus size={18} /> : <UserPlus size={18} />}{' '}
        {owner ? 'Confirmar dono' : 'Confirmar participante'}
      </button>
      <button type="button" className="secondary full" disabled={busy} onClick={cancel}>
        Cancelar
      </button>
    </form>
  )
}

export function Members() {
  const { league, state, show, busy } = useGame()
  const [owners, setOwners] = useState(false)
  const [adding, setAdding] = useState<string | null>(null)
  const [change, setChange] = useState<Change | null>(null)
  if (league.ownerId !== state.user?.id) return <p>Somente o dono principal pode gerenciar os acessos.</p>
  if (league.status === 'finished') return <p>Campeonato encerrado.</p>
  const participants = league.teams.filter(hasManager).map((t) => t.manager)
  const primary = participants.find((m) => m.id === league.ownerId) ?? state.user
  const admins = [primary, ...(league.coOwners ?? [])]
  const lobby = league.status === 'lobby'
  const free = lobby
    ? clubs
        .filter(
          (c) =>
            (!league.allowedClubIds || league.allowedClubIds.includes(c.id)) &&
            !league.teams.some((t) => t.clubId === c.id),
        )
        .map((c) => c.id)
    : league.teams.filter((t) => !hasManager(t)).map((t) => t.clubId)
  if (change) return <Confirmation change={change} cancel={() => setChange(null)} />
  if (adding !== null)
    return <AddMember owner={owners} available={free} initialClub={adding} cancel={() => setAdding(null)} />
  return (
    <div className="member-panel stack">
      <button className="text-btn" onClick={() => show({ kind: 'control' })}>
        <ArrowLeft size={16} /> Gerenciar liga
      </button>
      <div className="member-tabs">
        <button aria-pressed={!owners} onClick={() => setOwners(false)}>
          Participantes <span>{participants.length}</span>
        </button>
        <button aria-pressed={owners} onClick={() => setOwners(true)}>
          Donos <span>{admins.length}</span>
        </button>
      </div>
      {owners || free.length > 0 ? (
        <button className="primary full" onClick={() => setAdding('')} disabled={busy}>
          {owners ? <ShieldPlus size={18} /> : <UserPlus size={18} />}
          {owners ? 'Adicionar dono' : 'Adicionar participante'}
        </button>
      ) : (
        <small className="member-note">
          {lobby
            ? 'Todos os clubes liberados já têm treinador.'
            : 'Para trocar um treinador, remova o atual e preencha a vaga.'}
        </small>
      )}
      <ul className="member-list">
        {!owners &&
          !lobby &&
          free.map((id) => (
            <li className="member-line vacant" key={id}>
              <ClubLink id={id}>
                <Crest id={id} size={34} />
              </ClubLink>
              <div className="grow">
                <b>{club[id].name}</b>
                <small>
                  {league.teams.find((t) => t.clubId === id)?.ai ? 'IA · assumir clube' : 'Sem treinador'}
                </small>
              </div>
              <button className="member-promote" disabled={busy} onClick={() => setAdding(id)}>
                Preencher vaga
              </button>
            </li>
          ))}
        {(owners ? admins : participants).map((person) => {
          const id = person.id
          const team = league.teams.find((t) => t.manager.id === id)
          const main = league.ownerId === id
          const owner = isOwner(league, id)
          const label = (owners ? 'Remover função de dono de ' : 'Remover participante ') + person.name
          return (
            <li className="member-line" key={id}>
              {team ? (
                <ClubLink id={team.clubId}>
                  <Crest id={team.clubId} size={34} />
                </ClubLink>
              ) : (
                <span className="member-avatar">{initials(person)}</span>
              )}
              <div className="grow">
                <b>{person.name}</b>
                <small>{team ? club[team.clubId].name : 'Sem clube'}</small>
              </div>
              {owner ? (
                <span className="member-role">
                  <Crown size={14} />
                  {main ? 'Principal' : 'Dono'}
                </span>
              ) : (
                <button
                  className="member-promote"
                  disabled={busy}
                  aria-label={'Tornar dono · ' + person.name}
                  onClick={() => setChange({ type: 'addOwner', person })}
                >
                  Tornar dono
                </button>
              )}
              {!main && (
                <button
                  className="member-remove icon-btn"
                  title={label}
                  aria-label={label}
                  disabled={busy}
                  onClick={() => setChange({ type: owners ? 'removeOwner' : 'removeParticipant', person })}
                >
                  {owners ? <ShieldMinus size={18} /> : <UserMinus size={18} />}
                </button>
              )}
            </li>
          )
        })}
      </ul>
      {owners && <small>Remover a função de dono preserva o clube do participante.</small>}
    </div>
  )
}
