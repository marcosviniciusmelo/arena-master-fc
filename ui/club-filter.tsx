'use client'
import { useState } from 'react'
import { clubs, normalize, SearchBox } from './common'

export function useClubFilter(allowedClubIds?: string[]) {
  const options = allowedClubIds ? clubs.filter((c) => allowedClubIds.includes(c.id)) : clubs
  const countries = [...new Set(options.map((c) => c.country))].sort((a, b) => a.localeCompare(b, 'pt-BR'))
  const [query, search] = useState('')
  const [selected, choose] = useState('')
  const country = countries.includes(selected) ? selected : ''
  const term = normalize(query.trim())
  const visible = options.filter(
    (c) =>
      (!country || country === c.country) &&
      (!term || normalize(c.name + ' ' + c.code + ' ' + c.country).includes(term)),
  )
  const filters = (
    <div
      className="club-filter"
      onKeyDown={(e) => {
        if (e.key === 'Enter' && e.target instanceof HTMLInputElement) e.preventDefault()
      }}
    >
      <SearchBox value={query} onChange={search} placeholder="Buscar clube" />
      <select aria-label="País do clube" value={country} onChange={(e) => choose(e.target.value)}>
        <option value="">Todos ({options.length})</option>
        {countries.map((name) => (
          <option key={name} value={name}>
            {name} ({options.filter((c) => c.country === name).length})
          </option>
        ))}
      </select>
      {!!options.length && !visible.length && (
        <div role="status">
          Nenhum clube encontrado.{' '}
          <button
            type="button"
            onClick={() => {
              search('')
              choose('')
            }}
          >
            Limpar filtros
          </button>
        </div>
      )}
    </div>
  )
  return { filters, visible }
}
