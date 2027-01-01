'use client'

import { useState } from 'react'
import { ChevronDown, Coins, Trophy } from 'lucide-react'
import {
  CHAMPION,
  DEFAULT_DRAW_PRIZE,
  DEFAULT_WIN_PRIZE,
  GROUP_PRIZES,
  GROUP_SPOTS,
  GROUP_SIZE,
  MAX_GROUP_CLUBS,
  legacyGroupDraw,
  RUNNER_UP,
  STAGES,
} from '@/lib/formats'
import type { League } from '@/lib/types'
import { club, ClubLink, Crest, euros, Head, useGame } from './common'

export function PrizeRules({
  format,
  winPrize,
  drawPrize,
  league,
}: Pick<League, 'format' | 'winPrize' | 'drawPrize'> & { league?: League }) {
  if (!format) return null
  if (format === 'points')
    return (
      <div className="payout-scores">
        <div>
          <span>Vitória</span>
          <strong>{euros(winPrize ?? DEFAULT_WIN_PRIZE)}</strong>
        </div>
        <div>
          <span>Empate</span>
          <strong>{euros(drawPrize ?? DEFAULT_DRAW_PRIZE)}</strong>
        </div>
      </div>
    )
  const legacy = league && legacyGroupDraw(league)
  const entrants = legacy
    ? league.teams.length
    : (league?.groups?.length || MAX_GROUP_CLUBS / GROUP_SIZE) * GROUP_SPOTS
  return (
    <details className="payout-rules">
      <summary>
        <Coins size={17} />
        Prêmios por fase
        <ChevronDown size={17} />
      </summary>
      <div>
        <b>Posição no grupo</b>
        <div className="payout-ranks">
          {GROUP_PRIZES.map((n, i) => (
            <div key={i}>
              <span>{i + 1}º</span>
              <b>{euros(n)}</b>
            </div>
          ))}
        </div>
        <p>
          {legacy
            ? 'Este mata-mata já foi sorteado com todos os clubes.'
            : 'Só o 1º e o 2º de cada grupo avançam.'}
          {!legacy && entrants === 6 && ' Os dois melhores líderes vão direto à semifinal.'}
          {!legacy &&
            entrants > 8 &&
            entrants < 16 &&
            ' Os ' + (16 - entrants) + ' melhores classificados vão direto às quartas.'}
        </p>
        <b>Por fase alcançada</b>
        {STAGES.filter((s) => s.size / 2 < entrants).map((s) => (
          <div className="payout-line" key={s.size}>
            <span>{s.label}</span>
            <b>+ {euros(s.amount)}</b>
          </div>
        ))}
        <div className="payout-line">
          <span>Vice-campeão</span>
          <b>+ {euros(RUNNER_UP)}</b>
        </div>
        <div className="payout-line payout-gold">
          <span>Campeão</span>
          <b>+ {euros(CHAMPION)}</b>
        </div>
        <p>
          Os prêmios se somam. Além dos € 50 mi pela vaga na final, cada clube recebe o prêmio pelo resultado.
        </p>
      </div>
    </details>
  )
}

export function LeaguePrizes() {
  const { league, mine } = useGame()
  const [selected, select] = useState('')
  if (!league.format) return null
  const entries = league.rounds.flatMap(
    (r) => r.prizes?.map((p) => ({ ...p, label: r.label, number: r.number })) ?? [],
  )
  const id =
    league.teams.find((t) => t.clubId === selected)?.clubId ?? mine?.clubId ?? league.teams[0]?.clubId
  const credits = entries.filter((p) => p.clubId === id).reverse()
  const total = credits.reduce((sum, p) => sum + p.amount, 0)
  return (
    <section className="panel block payout-panel">
      <Head title="Premiações">
        <Trophy size={21} className="lime" />
      </Head>
      <PrizeRules
        league={league}
        format={league.format}
        winPrize={league.winPrize}
        drawPrize={league.drawPrize}
      />
      {entries.length && id ? (
        <>
          <div className="payout-team">
            <ClubLink id={id}>
              <Crest id={id} size={35} />
            </ClubLink>
            <label>
              <span>Prêmios recebidos</span>
              <select
                value={id}
                aria-label="Consultar prêmios por clube"
                onChange={(e) => select(e.target.value)}
              >
                {league.teams.map((t) => (
                  <option key={t.clubId} value={t.clubId}>
                    {club[t.clubId].name}
                  </option>
                ))}
              </select>
            </label>
            <strong>{euros(total)}</strong>
          </div>
          {credits.length > 0 && (
            <details className="payout-log" key={id}>
              <summary>
                Ver créditos no caixa
                <ChevronDown size={16} />
              </summary>
              {credits.map((p) => (
                <div key={p.number + '-' + p.reason} className="payout-line">
                  <span>
                    {p.reason}
                    <small>{p.label}</small>
                  </span>
                  <b>+ {euros(p.amount)}</b>
                </div>
              ))}
            </details>
          )}
        </>
      ) : (
        <small>
          {league.format === 'points'
            ? 'O prêmio entra no caixa ao fim de cada partida.'
            : 'O primeiro pagamento acontece ao fim da fase de grupos.'}
        </small>
      )}
    </section>
  )
}
