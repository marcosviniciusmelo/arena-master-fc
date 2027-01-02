'use client'

import { useId, useState } from 'react'
import { Check, ChevronDown, LockKeyhole, ShieldCheck } from 'lucide-react'
import { minimumClubs } from '@/lib/formats'
import type { League, LeagueFormat } from '@/lib/types'
import { clubs, Crest } from './common'

const all = clubs.map((c) => c.id)
const countries = [...new Set(clubs.map((c) => c.country))]
  .sort((a, b) => a.localeCompare(b, 'pt-BR'))
  .map((country) => ({ country, teams: clubs.filter((c) => c.country === country) }))

export function useClubSelection(format: LeagueFormat, league?: League) {
  const [draft, setDraft] = useState<string[]>()
  const saved = league?.allowedClubIds ?? all
  const editable = !league || league.status === 'lobby'
  // A participant may take a club while the organizer has this sheet open.
  const locked = new Set(league?.teams.map((t) => t.clubId))
  const selected = new Set(editable && draft ? draft : saved)
  for (const id of locked) selected.add(id)
  const ids = all.filter((id) => selected.has(id))
  const minimum = minimumClubs(format)
  const error = editable && ids.length < minimum ? `Selecione pelo menos ${minimum} clubes.` : ''
  const legacy = !!league && !league.fillAI && draft === undefined
  const changed =
    editable &&
    ((!!league && !league.fillAI && draft !== undefined) ||
      saved.length !== ids.length ||
      saved.some((id) => !selected.has(id)))
  return { ids, selected, locked, setDraft, error, changed, legacy }
}

export function ClubSelection({ selection }: { selection: ReturnType<typeof useClubSelection> }) {
  const { ids, selected, locked, setDraft, error } = selection
  const [expanded, toggle] = useState(false)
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
        Clubes permitidos
        <span aria-live="polite">
          {ids.length} de {all.length}
        </span>
        <ChevronDown size={17} aria-hidden />
      </button>
      <small className="ai-note">
        {selection.legacy
          ? 'Confirme a seleção para a IA assumir os clubes livres.'
          : 'A IA assume os clubes livres quando o campeonato começa.'}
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
        {locked.size > 0 && (
          <small className="allowed-note">
            <LockKeyhole size={13} aria-hidden /> Clubes com treinador ficam marcados.
          </small>
        )}
        <div className="allowed-list">
          {countries.map(({ country, teams }) => {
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
      </div>
      {error && (
        <small role="alert" className="danger">
          {error}
        </small>
      )}
    </div>
  )
}
