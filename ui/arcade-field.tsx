'use client'

import { useEffect, useRef, type RefObject } from 'react'
import type { Arcade, Side } from '@/lib/arcade'
import { createPitchRenderer } from './arcade-draw'

export function ArcadeField({ game, side }: { game: RefObject<Arcade | null>; side: Side }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const canvas = ref.current
    const ctx = canvas?.getContext('2d', { alpha: false })
    if (!canvas || !ctx) return

    const draw = createPitchRenderer(ctx, side)
    let width = 0,
      height = 0,
      frame = 0,
      last = 0,
      tick = -1,
      changed = 0
    const resize = () => {
      width = canvas.clientWidth
      height = canvas.clientHeight
      if (!width || !height) return
      // Leave room on the GPU for touch controls and the rest of the page.
      const ratio = Math.min(2, window.devicePixelRatio || 1, Math.sqrt(2250000 / (width * height)))
      canvas.width = Math.round(width * ratio)
      canvas.height = Math.round(height * ratio)
      ctx.setTransform(canvas.width / width, 0, 0, canvas.height / height, 0, 0)
      last = 0
    }
    function paint(now: number) {
      frame = requestAnimationFrame(paint)
      if (!width || !height || !game.current || document.hidden || now - last < 14) return
      if (tick !== game.current.tick || !last) {
        tick = game.current.tick
        changed = now
      } else if (now - changed > 750) return
      draw(game.current, width, height, last ? (now - last) / 1000 : 1)
      last = now
    }
    const observer = new ResizeObserver(resize)
    observer.observe(canvas)
    resize()
    frame = requestAnimationFrame(paint)
    return () => {
      cancelAnimationFrame(frame)
      observer.disconnect()
    }
  }, [game, side])

  return (
    <canvas
      ref={ref}
      style={{
        position: 'absolute',
        inset: 0,
        display: 'block',
        width: '100%',
        height: '100%',
        pointerEvents: 'none',
      }}
      role="img"
      aria-label="Campo de jogo. Seu time ataca para a direita. A seta verde indica quem você controla."
    />
  )
}
