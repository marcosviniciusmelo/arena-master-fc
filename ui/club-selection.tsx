'use client'

import { useId, useState } from 'react'
import { Check, ChevronDown, LockKeyhole, ShieldCheck } from 'lucide-react'
import { minimumClubs, effectiveClubIds, lockedClubIds, canEditFormat } from '@/lib/formats'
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
  const legacy = !!league && !drawn && !league.fillAI && draft === undefined
  const changed =
    editable &&
    ((!!league && !drawn && !league.fillAI && draft !== undefined) ||
      saved.length !== ids.length ||
      saved.some((id) => !selected.has(id)))
  return { ids, drawn, selected, locked, setDraft, error, changed, legacy }
}

export function ClubSelection({ selection }: { selection: ReturnType<typeof useClubSelection> }) {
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
      <small className="ai-note">
        {selection.legacy
          ? 'Confirme a seleção para a IA assumir os times livres.'
          : selection.drawn
            ? 'A IA assume os novos times.'
            : 'Os convidados escolhem entre estes times. A IA assume os que sobrarem.'}
      </small>
      <div id={panelId} hidden={!expanded}>
        <div className="allowed-tools">
          <button type="button" disabled={full && !selection.legacy} onClick={() => setDraft(all)}>
            <Check size={16} aria-hidden /> Selecionar todos
          </button>
          <button type="button" disabled={ids.length === locked.size} onClick={() => setDraft([...locked])}>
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
            {selection.drawn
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
