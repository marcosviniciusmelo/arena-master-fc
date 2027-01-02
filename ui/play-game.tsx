'use client'
import { useEffect, useRef, useState, type RefObject } from 'react'
import {
  ArrowRight,
  CircleHelp,
  Gamepad2,
  Maximize,
  Minimize,
  Pause,
  Play,
  Radio,
  RefreshCw,
  X,
} from 'lucide-react'
import type { PlayInput } from '@/lib/play-input'
import type { Arcade, Side } from '@/lib/arcade'
import { uniforms } from './footballer'
import { ArcadeField, CameraButton, CameraSettings, usePlayView } from './arcade-field'
import { PlayPad } from './play-pad'
import { usePlaySession } from './play-session'
import { club, players, Crest, useGame, type Modal } from './common'
import type { League, Match } from '@/lib/types'
import { useVideoFullscreen } from './video-fullscreen'
import { HALF_TICKS, DT_MS } from '@/lib/arcade'
import { MAX_PAUSES } from '@/lib/duel-types'
import { DuelPause } from './duel-pause'
import { euros } from '@/lib/money'

type PlayModal = Extract<Modal, { kind: 'play' }>

export function WatchPlay({ match, live }: { match: Match; live: NonNullable<League['live']> }) {
  const { league } = useGame()
  const view = usePlayView()
  const video = useVideoFullscreen()
  const { game, warning } = usePlaySession({ match, live, leagueId: league.id, side: 0, watch: true })
  return (
    <div
      className="pg-watch"
      ref={video.pitch}
      data-full-video={video.active || undefined}
      tabIndex={0}
      onPointerMove={video.active ? video.reveal : undefined}
      onClick={video.active ? video.reveal : undefined}
      onKeyDown={(e) => {
        if (video.active && (e.key === 'Enter' || e.key === ' ')) video.reveal()
      }}
    >
      <ArcadeField game={game} side={0} view={view} watch />
      {!video.active && <CameraButton view={view} />}
      {warning && <small>{warning}</small>}
      <button
        style={{ opacity: video.active && !video.visible ? 0 : 1 }}
        onFocus={video.reveal}
        type="button"
        data-exit-video={video.active || undefined}
        onClick={(e) => {
          e.stopPropagation()
          if (video.active) video.leave()
          else video.enter()
        }}
        aria-label={video.active ? 'Sair da tela cheia' : 'Tela cheia'}
      >
        {video.active ? (
          <Minimize size={17} />
        ) : (
          <>
            <Maximize size={16} /> Tela cheia
          </>
        )}
      </button>
    </div>
  )
}

// Compact overview for choosing a pass even when the camera is zoomed in on a phone.
function MiniPitch({
  game,
  input,
  side,
  home,
  away,
}: {
  game: RefObject<Arcade | null>
  side: Side
  input: PlayInput
  home: string
  away: string
}) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const ctx = ref.current?.getContext('2d')
    if (!ctx) return
    function draw() {
      const state = game.current
      if (!state || !ctx || document.hidden) return
      ctx.clearRect(0, 0, 230, 148)
      ctx.strokeStyle = '#ffffff54'
      ctx.lineWidth = 1.5
      ctx.strokeRect(8, 6, 214, 136)
      ctx.beginPath()
      ctx.moveTo(115, 6)
      ctx.lineTo(115, 142)
      ctx.moveTo(133, 74)
      ctx.arc(115, 74, 18, 0, 2 * Math.PI)
      ctx.stroke()
      ctx.strokeRect(8, 34, 31, 80)
      ctx.strokeRect(191, 34, 31, 80)
      function mark(x: number, y: number, color: string, r: number) {
        ctx!.beginPath()
        ctx!.fillStyle = color
        ctx!.arc(8 + (214 * (side ? 105 - x : x)) / 105, 6 + 2 * (side ? 68 - y : y), r, 0, 2 * Math.PI)
        ctx!.fill()
      }
      const receiver = input.receiver(state, performance.now())
      state.players.forEach((p, i) => {
        if (i === receiver) mark(p.x, p.y, '#69efff', 10)
        const active = i === state.selected[side]
        mark(p.x, p.y, active ? '#baff39' : p.side === 0 ? home : away, active ? 7 : 4.5)
      })
      mark(state.ball.x, state.ball.y, 'white', 3.5)
    }
    draw()
    const timer = setInterval(draw, 120)
    return () => clearInterval(timer)
  }, [game, side, home, away, input])
  return (
    <canvas className="pg-overview" ref={ref} width={230} height={148} aria-label="Posições dos dois times" />
  )
}

function Guide() {
  return (
    <div className="pg-guide">
      <div>
        <strong className="pg-touch">Joystick</strong>
        <strong className="pg-keys">WASD / Setas</strong>
        <span>Mude de direção rápido para cortar com a bola.</span>
      </div>
      <div>
        <strong>
          <i className="pg-keys">J · </i>Passe
        </strong>
        <span className="pg-touch">Arraste para mirar no colega em azul. Na defesa, toque para trocar.</span>
        <span className="pg-keys">Mire e toque. Na defesa, troca o marcador.</span>
      </div>
      <div>
        <strong>
          <i className="pg-keys">K · </i>Chute
        </strong>
        <span className="pg-touch">
          Arraste até o canto desejado. Segure para dar força. Na defesa, desarma.
        </span>
        <span className="pg-keys">Segure e solte para chutar. Na defesa, desarma.</span>
      </div>
      <div>
        <strong>
          <i className="pg-keys">L · </i>Lançar
        </strong>
        <span>Mire e segure para ir mais longe. Na ponta, solte sem mirar para cruzar.</span>
      </div>
      <div>
        <strong>
          <i className="pg-keys">K · </i>Cabecear
        </strong>
        <span>Toque com a bola no alto. O jogador salta no círculo para finalizar ou afastar.</span>
      </div>
      <div>
        <strong>
          <i className="pg-keys">L · </i>Carrinho
        </strong>
        <span>Mire na bola e toque. Se errar, leva um instante para levantar.</span>
      </div>
      <div>
        <strong className="pg-keys">Shift</strong>
        <strong className="pg-touch">Correr</strong>
        <span>Segure para acelerar. Solte para recuperar fôlego.</span>
      </div>
    </div>
  )
}

function Session({ modal, close, restart }: { modal: PlayModal; close: () => void; restart: () => void }) {
  const { league, mine } = useGame()
  const { match, clubId, live, duelId } = modal
  const friendly = league.duels?.find((item) => item.id === duelId)
  const view = usePlayView()
  const kits = uniforms(match.home, match.away)
  const colors = kits.map((k) => k.shirt)
  const contrast = (color: string) => {
    const n = parseInt(color.slice(1), 16)
    return 0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255) > 145 ? '#071725' : '#fff'
  }
  const side = match.home === clubId ? 0 : 1
  const [menu, pause] = useState(false)
  const { game, input, hud, started, warning, ended, duel, request, working } = usePlaySession({
    duelId,
    match,
    live,
    side,
    leagueId: league.id,
    paused: menu,
  })
  const dialog = useRef<HTMLDialogElement>(null)
  const finalRound = live && league.rounds.find((r) => r.number === live.round)
  const finalMatch = finalRound?.playedAt ? finalRound.matches.find((m) => m.home === match.home) : undefined
  const finished =
    (duelId && friendly?.status !== 'playing') ||
    ended ||
    !!finalMatch ||
    (live && live.startsAt !== league.live?.startsAt)
  const attack = hud?.possession === side
  const runner = hud && players[hud.runner]
  const score = friendly?.score ?? (finalMatch ? [finalMatch.hg!, finalMatch.ag!] : (hud?.score ?? [0, 0]))
  const tick = hud?.tick ?? 0
  const second = tick >= HALF_TICKS
  const seconds = Math.floor(((tick - (second ? HALF_TICKS : 0)) * DT_MS) / 1000)
  const clock =
    (second ? '2º' : '1º') + ' ' + Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0')
  const stopped = duel && duel.phase !== 'first' && duel.phase !== 'second' && duel.phase !== 'finished'
  const canPause = duel && duel.pauses[side] < MAX_PAUSES && !stopped
  const paid = friendly?.credits?.[side]
  const online = !!live || !!duelId
  const right = side === 0 ? 1 : 0
  const ids = [match.home, match.away]
  const goal = hud?.goal && players[hud.goal]
  useEffect(() => {
    const node = dialog.current!
    node.showModal()
    const previous = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      node.close()
      document.body.style.overflow = previous
    }
  }, [])
  const result = finalMatch?.winner
    ? finalRound?.stage === 'final'
      ? finalMatch.winner === clubId
        ? 'Campeão'
        : 'Vice-campeão'
      : finalMatch.winner === clubId
        ? 'Classificado'
        : 'Eliminado'
    : score[0] === score[1]
      ? 'Empate'
      : score[side] > score[right]
        ? 'Vitória'
        : 'Derrota'
  const yours = mine?.clubId === clubId
  return (
    <dialog
      className="pg-game"
      ref={dialog}
      aria-label="Jogar partida"
      data-live={online}
      onCancel={(e) => {
        e.preventDefault()
        if (finished) close()
        else if (!stopped) pause((v) => !v)
      }}
    >
      <div className="pg-scene">
        <div className="pg-pitch">
          <ArcadeField game={game} side={side} view={view} input={input} />
        </div>
        <CameraButton view={view} />
        <div className="pg-hud" inert={!!(finished || stopped || menu)}>
          <button
            aria-label={
              canPause ? 'Pausar para substituir' : online ? 'Controles e menu' : 'Pausar e ver controles'
            }
            disabled={working || !!stopped}
            onClick={() =>
              canPause ? request({ command: 'pause', number: duel.pauses[side] + 1 }) : pause(true)
            }
          >
            {online && !canPause ? <CircleHelp /> : <Pause />}
          </button>
          <div className="pg-board">
            <span data-side={side} style={{ '--kit': colors[side] } as React.CSSProperties}>
              <Crest id={clubId} size={24} />
              {club[clubId].code}
            </span>
            <b>
              {score[side]} <i>–</i> {score[right]}
            </b>
            <span data-side={right} style={{ '--kit': colors[right] } as React.CSSProperties}>
              {club[ids[right]].code}
              <Crest id={ids[right]} size={24} />
            </span>
          </div>
          <button
            aria-label={duelId ? 'Voltar à liga' : live ? 'Voltar para a simulação' : 'Sair do treino'}
            onClick={close}
          >
            <X />
          </button>
        </div>
        <div className="pg-clock">
          <b>{finished ? 'Fim' : clock}</b>
          <span>
            {friendly
              ? friendly.ai
                ? 'Contra IA'
                : '1 × 1 online'
              : live
                ? hud?.rival
                  ? '1 × 1 online'
                  : 'Ao vivo · IA'
                : 'Treino · IA'}
          </span>
        </div>
        {hud && <MiniPitch game={game} side={side} input={input} home={colors[0]} away={colors[1]} />}
        {hud && (
          <div className="pg-player">
            <b
              data-side={side}
              style={{ '--kit': colors[side], color: contrast(colors[side]) } as React.CSSProperties}
            >
              {runner?.number}
            </b>
            <strong>
              {runner?.shortName}
              <i>
                <em style={{ width: 100 * hud.stamina + '%' }} />
              </i>
            </strong>
            <ArrowRight size={14} />
          </div>
        )}
        {!started && !online && !menu && view.status !== 'loading' && (
          <div className="pg-hint">
            <span className="pg-touch">Mova o joystick para começar</span>
            <span className="pg-keys">Use WASD ou as setas para começar</span>
            <ArrowRight size={16} />
          </div>
        )}
        {goal && !finished && (
          <div className="pg-goal" role="status">
            <b>GOL!</b>
            <span>{goal.shortName}</span>
          </div>
        )}
        {warning && (
          <div className="pg-warning" role="status">
            {warning}
          </div>
        )}
        <PlayPad
          input={input}
          attack={attack}
          aerial={!!hud?.aerial}
          disabled={!!(menu || stopped || finished || !hud || !yours || view.status === 'loading')}
        />
        {!finished && stopped && (
          <DuelPause
            key={duel.phase}
            frame={duel}
            side={side}
            working={working}
            request={request}
            warning={warning}
          />
        )}
        {((!stopped && menu) || finished) && (
          <div className="pg-shade">
            <section className="pg-menu">
              <div className="pg-caption">
                {friendly ? (
                  <>
                    <Gamepad2 size={17} />
                    {friendly.ai ? 'Contra IA' : 'Desafio online'}
                  </>
                ) : live ? (
                  <>
                    <Radio size={15} />
                    {finished ? 'Fim de jogo' : 'A IA joga por você enquanto lê'}
                  </>
                ) : (
                  <>
                    <Gamepad2 size={17} />
                    Treino · sem pontos
                  </>
                )}
              </div>
              <h2>{finished ? (live && !finalMatch ? 'Fim de jogo' : result) : 'Como jogar'}</h2>
              {finished ? (
                <div className="pg-result">
                  <Crest id={clubId} size={44} />
                  <b>
                    {score[side]} – {score[right]}
                  </b>
                  <Crest id={ids[right]} size={44} />
                </div>
              ) : (
                <>
                  <CameraSettings view={view} />
                  <Guide />
                </>
              )}
              {finished && friendly && (
                <p>
                  {friendly.status === 'cancelled'
                    ? 'Jogo cancelado'
                    : paid === undefined
                      ? 'Confirmando placar…'
                      : paid
                        ? '+' + euros(paid) + ' no caixa'
                        : 'Sem prêmio'}
                </p>
              )}
              {finalMatch?.penalties && (
                <p>
                  Pênaltis · {finalMatch.penalties[side]} – {finalMatch.penalties[right]}
                </p>
              )}
              {!finished && (
                <button className="primary full" onClick={() => pause(false)}>
                  <Play size={18} />
                  Voltar ao jogo
                </button>
              )}
              {finished && !online && (
                <button className="primary full" onClick={restart}>
                  <RefreshCw size={17} />
                  Jogar de novo
                </button>
              )}
              <button className={finished && online ? 'primary full' : 'secondary full'} onClick={close}>
                {friendly
                  ? 'Voltar à liga'
                  : live
                    ? finished
                      ? 'Voltar à liga'
                      : 'Continuar na simulação'
                    : 'Sair do treino'}
              </button>
            </section>
          </div>
        )}
      </div>
    </dialog>
  )
}

export function PlayGame({ modal }: { modal: PlayModal }) {
  const { show } = useGame()
  const [attempt, next] = useState(0)
  return <Session key={attempt} modal={modal} close={() => show(null)} restart={() => next((n) => n + 1)} />
}
