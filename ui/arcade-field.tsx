'use client'

import { useEffect, useRef, useState, type RefObject } from 'react'
import { bufferDensity, renderBudget } from '@/lib/render-budget'
import { Camera } from 'lucide-react'
import type { PlayInput } from '@/lib/play-input'
import type { Arcade, Side } from '@/lib/arcade'
import type { createPlayScene } from './arcade-scene'
import type { createPitchRenderer } from './arcade-draw'

export type FieldMode = 'tv' | 'close' | 'light'
type Status = 'loading' | '3d' | 'light' | 'fallback'
const storageKey = 'arena:play-camera'

export function prefetchField() {
  try {
    if (localStorage.getItem(storageKey) === 'light' || !window.WebGL2RenderingContext) return
    void import('./arcade-scene').catch(() => {})
  } catch {}
}

export function usePlayView() {
  const [mode, change] = useState<FieldMode>('tv')
  const [status, setStatus] = useState<Status>('loading')
  useEffect(() => {
    try {
      const value = localStorage.getItem(storageKey)
      if (value === 'light' || value === 'close') change(value)
    } catch {}
  }, [])
  function choose(value: FieldMode) {
    change(value)
    try {
      localStorage.setItem(storageKey, value)
    } catch {}
  }
  return { mode, choose, status, setStatus }
}
type View = ReturnType<typeof usePlayView>
export function CameraButton({ view }: { view: View }) {
  if (view.status === 'loading') return null
  const close = view.mode === 'close',
    light = view.status !== '3d'
  const next = light || close ? 'tv' : 'close'
  const label = light ? 'Ativar câmera 3D' : close ? 'Abrir câmera de TV' : 'Aproximar câmera'
  if (view.status === 'fallback') return <span className="pg-fallback">Modo leve</span>
  return (
    <button
      type="button"
      className="pg-camera"
      title={label}
      aria-label={label}
      onClick={() => view.choose(next)}
    >
      <Camera size={16} aria-hidden />
      {light ? 'Leve' : close ? 'Perto' : 'TV 3D'}
    </button>
  )
}
export function CameraSettings({ view }: { view: View }) {
  return (
    <div className="pg-settings">
      <div role="group" aria-label="Câmera">
        {(['tv', 'close', 'light'] as const).map((id) => (
          <button
            key={id}
            type="button"
            disabled={view.status === 'fallback' && id !== 'light'}
            aria-pressed={view.status === 'fallback' ? id === 'light' : id === view.mode}
            onClick={() => view.choose(id)}
          >
            {id === 'tv' ? 'TV 3D' : id === 'close' ? 'Perto' : 'Leve'}
          </button>
        ))}
      </div>
      {view.status === 'fallback' && (
        <small>O 3D ficou indisponível. Você pode continuar no modo leve.</small>
      )}
    </div>
  )
}

export function ArcadeField({
  game,
  side,
  view,
  input,
  watch = false,
}: {
  game: RefObject<Arcade | null>
  side: Side
  view: View
  input?: PlayInput
  watch?: boolean
}) {
  const holder = useRef<HTMLDivElement>(null)
  const marker = useRef<HTMLSpanElement>(null)
  const { mode, status, setStatus } = view
  const angle = useRef(mode)
  const light = mode === 'light'
  useEffect(() => {
    angle.current = mode
  }, [mode])
  useEffect(() => {
    const root = holder.current!,
      pointer = marker.current!
    let stopped = false,
      ready = false,
      pending = false
    let width = 0,
      height = 0,
      raf = 0,
      last = 0,
      tick = -1,
      changed = 0,
      target = -1,
      previous = angle.current
    let scene: ReturnType<typeof createPlayScene> | undefined
    let ctx: CanvasRenderingContext2D | null = null
    let draw: ReturnType<typeof createPitchRenderer> | undefined
    let canvas: HTMLCanvasElement | undefined
    setStatus('loading')
    function attach() {
      canvas = document.createElement('canvas')
      root.appendChild(canvas)
      return canvas
    }
    const lightBudget = renderBudget(window.devicePixelRatio >= 1.75)
    function lightSize() {
      if (!ctx || !canvas || !width || !height) return
      const dpr = bufferDensity(width, height, window.devicePixelRatio, lightBudget.scale, 'light')
      const w = Math.round(width * dpr),
        h = Math.round(height * dpr)
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w
        canvas.height = h
      }
      ctx.setTransform(w / width, 0, 0, h / height, 0, 0)
    }
    function resize() {
      const w = root.clientWidth,
        h = root.clientHeight
      if (ready && w === width && h === height) return
      width = w
      height = h
      if (!width || !height) return
      if (scene) scene.resize(width, height)
      lightBudget.reset()
      lightSize()
      last = 0
    }
    function clear() {
      canvas?.removeEventListener('webglcontextlost', lost)
      scene?.dispose()
      scene = undefined
      canvas?.remove()
      canvas = undefined
      ctx = null
      draw = undefined
      pointer.hidden = true
      ready = false
    }
    // Swap only the renderer. Losing the GL context must never reset the score,
    // controls, match clock or the participant's connection to the league.
    async function fallback() {
      pending = true
      clear()
      const mod = await import('./arcade-draw')
      if (stopped) return
      ctx = attach().getContext('2d', { alpha: false })
      if (!ctx) return
      draw = mod.createPitchRenderer(ctx, side)
      resize()
      pending = false
    }
    function lost(e: Event) {
      e.preventDefault()
      if (!stopped) void fallback()
    }
    async function launch() {
      if (light || !window.WebGL2RenderingContext) return fallback()
      pending = true
      try {
        const { createPlayScene } = await import('./arcade-scene')
        if (stopped) return
        scene = createPlayScene(attach(), pointer, side)
        canvas!.addEventListener('webglcontextlost', lost)
        resize()
        if (game.current) scene.prepare(game.current)
        pending = false
      } catch {
        if (!stopped) await fallback()
      }
    }
    function paint(now: number) {
      raf = requestAnimationFrame(paint)
      const state = game.current
      if (!width || !height || !state || document.hidden || (last && now - last < 10) || pending) return
      if (!scene && !draw) {
        void launch()
        return
      }
      const mode = angle.current
      const recipient = input?.receiver(state, now) ?? -1
      if (tick !== state.tick || !last || previous !== mode || target !== recipient) {
        target = recipient
        tick = state.tick
        changed = now
        previous = mode
      } else if (now - changed > 780) return
      const dt = last ? (now - last) / 1000 : 1
      last = now
      if (scene) {
        try {
          scene.render(state, mode === 'close' ? 'close' : 'tv', dt, watch, recipient)
        } catch {
          void fallback()
          return
        }
      } else if (draw) {
        if (lightBudget.sample(dt)) lightSize()
        draw(state, width, height, dt, recipient)
      }
      if (!ready) {
        ready = true
        setStatus(scene ? '3d' : light ? 'light' : 'fallback')
      }
    }
    const resizeObserver = new ResizeObserver(resize)
    resizeObserver.observe(root)
    resize()
    raf = requestAnimationFrame(paint)
    return () => {
      stopped = true
      cancelAnimationFrame(raf)
      resizeObserver.disconnect()
      clear()
    }
  }, [game, side, light, watch, setStatus, input])

  return (
    <>
      <div
        className="pg-surface"
        data-render={status}
        data-camera={mode}
        ref={holder}
        role="img"
        aria-label={
          watch ? 'Partida ao vivo' : 'Seu time ataca para a direita. A seta verde indica quem você controla.'
        }
      />
      <span className="pg-selector" ref={marker} hidden aria-hidden />
      {status === 'loading' && (
        <div className="pg-boot" role="status">
          <i />
          Preparando o campo…
        </div>
      )}
    </>
  )
}
