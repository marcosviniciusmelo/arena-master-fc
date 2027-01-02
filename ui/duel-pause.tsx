'use client'
import { useEffect, useState } from 'react'
import { ArrowLeft, ArrowRightLeft, Play } from 'lucide-react'
import type { Side } from '@/lib/arcade'
import { MAX_PAUSES, type DuelFrame, type DuelCommand } from '@/lib/duel-types'
import { players, Portrait, useGame } from './common'

function Countdown({ until }: { until: number }) {
  const { offset } = useGame()
  const [now, update] = useState(Date.now)
  useEffect(() => {
    const t = setInterval(() => update(Date.now()), 180)
    return () => clearInterval(t)
  }, [])
  return <b className="du-count">{Math.max(0, Math.ceil((until - now - offset) / 1000))}s</b>
}
export function DuelPause({
  frame,
  side,
  request,
  working,
  warning,
}: {
  frame: DuelFrame
  side: Side
  request: (cmd: DuelCommand) => void
  working: boolean
  warning: string
}) {
  const [out, pick] = useState('')
  const mine = frame.pausedBy === side
  const number = frame.pauses[side]
  const list = out
    ? frame.bench?.filter((id) => (players[id].position === 'GOL') === (players[out].position === 'GOL'))
    : frame.starters
  const label =
    frame.phase === 'ready'
      ? 'A partida começa em'
      : frame.phase === 'break'
        ? 'Intervalo'
        : mine
          ? 'Substituição'
          : 'Adversário em pausa'
  return (
    <div className={'du-stop ' + (mine ? 'du-edit' : '')}>
      <section>
        <div className="du-title">
          <h2>{label}</h2>
          <Countdown until={frame.until!} />
        </div>
        {mine ? (
          <>
            <div className="du-swap">
              {out ? (
                <button onClick={() => pick('')}>
                  <ArrowLeft size={16} /> Sai {players[out].shortName} · escolha quem entra
                </button>
              ) : (
                <span>
                  Escolha quem sai · pausa {number} de {MAX_PAUSES}
                </span>
              )}
            </div>
            <div className="du-bench" key={out}>
              {list?.map((id) => {
                const p = players[id]
                return (
                  <button
                    key={id}
                    disabled={working}
                    onClick={() =>
                      out ? request({ command: 'sub', number, outgoing: out, incoming: id }) : pick(id)
                    }
                  >
                    <Portrait p={p} />
                    <span>
                      {p.shortName}
                      <small>
                        {p.position} · {p.rating}
                      </small>
                    </span>
                    <ArrowRightLeft size={14} />
                  </button>
                )
              })}
              {!list?.length && <small>Sem reserva para esta posição.</small>}
            </div>
            {warning && <small role="alert">{warning}</small>}
            <button
              className="primary full"
              disabled={working}
              onClick={() => request({ command: 'resume', number })}
            >
              <Play size={16} />
              Voltar sem trocar
            </button>
          </>
        ) : (
          <small>
            {frame.phase === 'ready'
              ? 'Dois tempos de 5 minutos'
              : frame.phase === 'break'
                ? 'O segundo tempo começa automaticamente.'
                : 'O relógio está parado para os dois.'}
          </small>
        )}
      </section>
    </div>
  )
}
