'use client'

import { useId, useState } from 'react'
import { Check, ChevronDown, LockKeyhole, ShieldCheck } from 'lucide-react'
import { minimumClubs, effectiveClubIds, lockedClubIds, canEditFormat } from '@/lib/formats'
import { hasManager } from '@/lib/ownership'
import { clubPreset } from '@/lib/club-preset'
import type { League, LeagueFormat } from '@/lib/types'
import { clubs, Crest, normalize, SearchBox } from './common'

const all = clubs.map((c) => c.id)
const countries = [...new Set(clubs.map((c) => c.country))]
  .sort((a, b) => a.localeCompare(b, 'pt-BR'))
  .map((country) => ({ country, teams: clubs.filter((c) => c.country === country) }))

export function useClubSelection(format: LeagueFormat, league?: League) {
  const [draft, setDraft] = useState<string[]>()
  const saved = league ? effectiveClubIds(league, clubs) : all
  const editable = !league || canEditFormat(league)
  const drawn = !!league && league.status !== 'lobby'
  // A participant may take a club while the organizer has this sheet open.
  const locked = league ? new Set(league.lockedClubIds ?? lockedClubIds(league, clubs)) : new Set<string>()
  const selected = new Set(editable && draft ? draft : saved)
  for (const id of locked) selected.add(id)
  const ids = all.filter((id) => selected.has(id))
  const minimum = minimumClubs(format)
  const error = editable && ids.length < minimum ? `Selecione pelo menos ${minimum} clubes.` : ''
  const unfilled = !!league && !league.fillAI && (!drawn || league.teams.some((team) => !hasManager(team)))
  const legacy = unfilled && draft === undefined
  const changed =
    editable &&
    ((unfilled && draft !== undefined) ||
      saved.length !== ids.length ||
      saved.some((id) => !selected.has(id)))
  // A new tournament always reserves one club for its creator. Protected
  // clubs with a transfer history may belong to the AI, so count actual managers.
  const humans = league ? league.teams.filter(hasManager).length : Math.min(1, ids.length)
  const ai = Math.max(0, ids.length - humans)
  return { ids, drawn, selected, locked, setDraft, error, changed, legacy, humans, ai }
}

export function ClubSelection({
  selection,
  creatorClubId,
}: {
  selection: ReturnType<typeof useClubSelection>
  creatorClubId?: string
}) {
  const { ids, selected, locked, setDraft, error } = selection
  const [expanded, toggle] = useState(true)
  const [search, setSearch] = useState('')
  const term = normalize(search.trim())
  const shown = term
    ? countries
        .map(({ country, teams }) => ({
          country,
          teams: teams.filter((c) => normalize(c.name + ' ' + c.code + ' ' + country).includes(term)),
        }))
        .filter((group) => group.teams.length)
    : countries
  const panelId = useId()
  const full = ids.length === all.length
  const sixteen = clubPreset(all, ids, locked, creatorClubId)
  const { humans, ai } = selection
  function applyPreset(next: string[]) {
    setDraft(next)
    setSearch('')
  }
  function change(targets: string[]) {
    const next = new Set(selected)
    const remove = targets.every((id) => selected.has(id))
    for (const id of targets) {
      if (locked.has(id)) continue
      if (remove) next.delete(id)
      else next.add(id)
    }
    setDraft([...next])
  }
  return (
    <div className="allowed">
      <button
        type="button"
        className="allowed-heading"
        aria-expanded={expanded}
        aria-controls={panelId}
        onClick={() => toggle(!expanded)}
      >
        <ShieldCheck size={19} aria-hidden />
        Times participantes
        <span aria-live="polite">
          {ids.length} de {all.length}
        </span>
        <ChevronDown size={17} aria-hidden />
      </button>
      {!expanded && ids.length > 0 && (
        <button
          type="button"
          className="allowed-summary"
          onClick={() => toggle(true)}
          aria-label="Alterar times participantes"
        >
          {ids.slice(0, 7).map((id) => (
            <Crest id={id} size={25} key={id} />
          ))}
          {ids.length > 7 && <small>+{ids.length - 7}</small>}
          <b>Alterar</b>
        </button>
      )}
      <small className="ai-note" role="status">
        {selection.legacy ? (
          'Confirme a seleção para a IA assumir os times livres.'
        ) : (
          <>
            <b>
              {humans} {humans === 1 ? 'participante' : 'participantes'}
            </b>
            {' · '}
            {ai} com IA{!selection.drawn && ai > 0 && ' se as vagas continuarem livres.'}
          </>
        )}
      </small>
      <div id={panelId} hidden={!expanded}>
        <div className="allowed-tools" role="group" aria-label="Seleção rápida de clubes">
          <button
            type="button"
            aria-pressed={ids.length === 16 && !selection.legacy}
            disabled={!sixteen || (ids.length === 16 && !selection.legacy)}
            onClick={() => sixteen && applyPreset(sixteen)}
          >
            16 clubes
          </button>
          <button
            type="button"
            aria-label="Selecionar todos"
            aria-pressed={full && !selection.legacy}
            disabled={full && !selection.legacy}
            onClick={() => applyPreset(all)}
          >
            Todos
          </button>
          <button
            type="button"
            disabled={ids.length === locked.size}
            onClick={() => applyPreset([...locked])}
          >
            Limpar
          </button>
        </div>
        <div
          className="allowed-search"
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.preventDefault()
          }}
        >
          <SearchBox value={search} onChange={setSearch} placeholder="Buscar time ou país" />
        </div>
        {locked.size > 0 && (
          <small className="allowed-note">
            <LockKeyhole size={13} aria-hidden />{' '}
            {locked.size > 16
              ? `Há ${locked.size} clubes protegidos. Não é possível reduzir para 16.`
              : selection.drawn
                ? 'Times com treinador, negociações ou histórico no jogo ficam marcados.'
                : 'Times com treinador ficam marcados.'}
          </small>
        )}
        <div className="allowed-list" key={term}>
          {!shown.length && <small role="status">Nenhum time encontrado.</small>}
          {shown.map(({ country, teams }) => {
            const keys = teams.map((c) => c.id)
            const count = keys.filter((id) => selected.has(id)).length
            const complete = count === keys.length
            return (
              <div role="group" aria-label={country} key={country}>
                <button
                  type="button"
                  className="allowed-country"
                  disabled={keys.every((id) => locked.has(id))}
                  aria-pressed={complete ? 'true' : count ? 'mixed' : 'false'}
                  onClick={() => change(keys)}
                >
                  {country}{' '}
                  <span>
                    {count}/{keys.length}
                  </span>
                  <b>{complete ? 'Desmarcar' : 'Marcar todos'}</b>
                </button>
                <div className="allowed-grid">
                  {teams.map(({ id, name }) => (
                    <button
                      type="button"
                      key={id}
                      aria-label={name}
                      aria-pressed={selected.has(id)}
                      disabled={locked.has(id)}
                      onClick={() => change([id])}
                    >
                      <Crest id={id} size={25} />
                      <span>{name}</span>
                      <i>
                        {locked.has(id) ? (
                          <LockKeyhole size={12} aria-hidden />
                        ) : (
                          selected.has(id) && <Check size={14} strokeWidth={3} aria-hidden />
                        )}
                      </i>
                    </button>
                  ))}
                </div>
              </div>
            )
          })}
        </div>
        <button
          type="button"
          className="allowed-done"
          disabled={!!error}
          onClick={() => {
            toggle(false)
            setSearch('')
          }}
        >
          <Check size={16} aria-hidden /> Concluir seleção
        </button>
      </div>
      {error && (
        <small role="alert" className="danger">
          {error}
        </small>
      )}
    </div>
  )
}
