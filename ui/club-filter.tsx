'use client'
import { useState } from 'react'
import { clubs, normalize, SearchBox } from './common'

const countries = [...new Set(clubs.map((c) => c.country))].sort((a, b) => a.localeCompare(b, 'pt-BR'))

export function useClubFilter() {
  const [query, search] = useState('')
  const [country, choose] = useState('')
  const term = normalize(query.trim())
  const visible = clubs.filter(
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
        <option value="">Todos ({clubs.length})</option>
        {countries.map((name) => (
          <option key={name} value={name}>
            {name} ({clubs.filter((c) => c.country === name).length})
          </option>
        ))}
      </select>
      {!visible.length && (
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
