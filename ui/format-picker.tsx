'use client'
import { useState } from 'react'
import { Check, LayoutGrid, ListOrdered } from 'lucide-react'
import { DEFAULT_DRAW_PRIZE, DEFAULT_WIN_PRIZE } from '@/lib/formats'
import { fromMillions, millions } from '@/lib/money'
import type { League, LeagueFormat } from '@/lib/types'
import { useGame } from './common'
import { ClubSelection, useClubSelection } from './club-selection'
import { PrizeRules } from './prizes'

const choices = [
  { id: 'groups', title: 'Fase de grupos', Icon: LayoutGrid, minimum: 4 },
  { id: 'points', title: 'Pontos corridos', Icon: ListOrdered, minimum: 2 },
] as const

export function useFormatPicker(league?: League) {
  const [format, choose] = useState<LeagueFormat>(league?.format ?? 'groups')
  const [win, setWin] = useState(() => millions(league?.winPrize ?? DEFAULT_WIN_PRIZE))
  const [draw, setDraw] = useState(() => millions(league?.drawPrize ?? DEFAULT_DRAW_PRIZE))
  const selection = useClubSelection(format, league)
  const winPrize = fromMillions(win) ?? 0
  const drawPrize = fromMillions(draw) ?? 0
  const config = {
    format,
    ...(format === 'points' ? { winPrize, drawPrize } : {}),
    ...(selection.changed ? { allowedClubIds: selection.ids } : {}),
  }
  let error = ''
  if (format === 'points') {
    if (winPrize <= 0 || drawPrize <= 0 || winPrize > 1_000_000_000 || drawPrize > 1_000_000_000)
      error = 'Use valores positivos de até € 1.000 mi, com até 6 casas decimais.'
    else if (winPrize <= drawPrize) error = 'O prêmio por vitória deve ser maior que o de empate.'
  } else if (league && league.status !== 'lobby' && league.teams.length < 4) {
    error = 'A fase de grupos exige pelo menos 4 clubes.'
  }
  const changed =
    selection.changed ||
    format !== league?.format ||
    (format === 'points' &&
      (winPrize !== (league?.winPrize ?? DEFAULT_WIN_PRIZE) ||
        drawPrize !== (league?.drawPrize ?? DEFAULT_DRAW_PRIZE)))
  return {
    format,
    choose,
    win,
    setWin,
    draw,
    setDraw,
    config,
    error,
    selection,
    changed,
    invalid: !!error || !!selection.error,
  }
}

export function FormatPicker({ picker }: { picker: ReturnType<typeof useFormatPicker> }) {
  const { format, choose, win, setWin, draw, setDraw, error } = picker
  return (
    <div className="fmt-picker">
      <fieldset>
        <legend>Formato do campeonato</legend>
        <div className="fmt-options">
          {choices.map(({ id, title, Icon, minimum }) => (
            <label key={id} className="fmt-choice">
              <input
                type="radio"
                name="format"
                aria-label={title}
                value={id}
                checked={format === id}
                onChange={() => choose(id)}
              />
              <span>
                <Icon size={19} aria-hidden="true" />
                <b>{title}</b>
                <small>Mín. {minimum} clubes</small>
                <i aria-hidden="true">{format === id && <Check size={12} strokeWidth={3} />}</i>
              </span>
            </label>
          ))}
        </div>
      </fieldset>
      {format === 'groups' ? (
        <>
          <small>O 1º e o 2º de cada grupo avançam ao mata-mata.</small>
          <PrizeRules format={format} />
        </>
      ) : (
        <fieldset>
          <legend>Prêmio por jogo em milhões de euros</legend>
          <div className="fmt-options">
            <label>
              Vitória
              <input required inputMode="decimal" value={win} onChange={(e) => setWin(e.target.value)} />
            </label>
            <label>
              Empate
              <input required inputMode="decimal" value={draw} onChange={(e) => setDraw(e.target.value)} />
            </label>
          </div>
        </fieldset>
      )}
      {error && (
        <small role="alert" className="danger">
          {error}
        </small>
      )}
    </div>
  )
}

export function FormatEditor({ cancel }: { cancel: () => void }) {
  const { league, busy, act } = useGame()
  const picker = useFormatPicker(league)
  return (
    <form
      className="stack"
      onSubmit={(e) => {
        e.preventDefault()
        if (picker.changed && !picker.invalid && !busy)
          void act({ type: 'edit', ...picker.config }, 'Campeonato atualizado')
      }}
    >
      <h3>{league.name}</h3>
      <FormatPicker picker={picker} />
      {league.status === 'lobby' && <ClubSelection selection={picker.selection} />}
      {league.status !== 'lobby' && picker.format !== league.format && (
        <small>Ao mudar de formato, os confrontos serão sorteados novamente.</small>
      )}
      <button className="primary full" disabled={busy || picker.invalid || !picker.changed}>
        <Check size={17} /> Salvar alterações
      </button>
      <button type="button" className="secondary full" disabled={busy} onClick={cancel}>
        Cancelar
      </button>
    </form>
  )
}
