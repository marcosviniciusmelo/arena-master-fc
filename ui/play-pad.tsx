'use client'

import { useLayoutEffect, useRef, type CSSProperties, type MutableRefObject } from 'react'
import { ArrowRightLeft, ChevronsRight, Crosshair, MoveUpRight, Shield } from 'lucide-react'
import type { Pad } from '@/lib/arcade'

type Control = 'left' | 'right' | 'up' | 'down' | 'pass' | 'strike' | 'run' | 'stick'
const keys: Record<string, Control> = {
  KeyW: 'up',
  ArrowUp: 'up',
  KeyS: 'down',
  ArrowDown: 'down',
  KeyA: 'left',
  ArrowLeft: 'left',
  KeyD: 'right',
  ArrowRight: 'right',
  KeyJ: 'pass',
  KeyK: 'strike',
  ShiftLeft: 'run',
  ShiftRight: 'run',
}
const chargeMs = 700

export function PlayPad({
  input,
  attack,
  disabled,
}: {
  input: MutableRefObject<Pad>
  attack: boolean
  disabled: boolean
}) {
  const pad = useRef<HTMLDivElement>(null)
  const charging = useRef<number | null>(null)

  // A shot started with the ball must not become a tackle when possession changes.
  useLayoutEffect(() => {
    if (!attack) {
      charging.current = null
      pad.current?.removeAttribute('data-charging')
    }
  }, [attack])

  useLayoutEffect(() => {
    const root = pad.current!
    if (disabled) return
    const thumb = root.querySelector<HTMLElement>('.play-pad-knob')!
    const held = new Map<number | string, Control>()
    const pressed = (control: Control) => [...held.values()].includes(control)
    const attacking = () => root.dataset.attack === 'true'
    let stick: { x: number; y: number; radius: number } | null = null

    function direction(x: number, y: number) {
      const length = Math.hypot(x, y)
      const scale = length > 0.12 ? 1 / Math.max(1, length) : 0
      input.current.x = x * scale
      input.current.y = y * scale
      thumb.style.transform = 'translate(' + x * scale * 60 + '%, ' + y * scale * 60 + '%)'
    }
    function arrows() {
      if (!stick) direction(+pressed('right') - +pressed('left'), +pressed('down') - +pressed('up'))
    }
    function mark(control: Control, down: boolean) {
      root.querySelectorAll('[data-control="' + control + '"]').forEach((node) => {
        node.classList.toggle('is-held', down)
      })
    }
    function fire(action: NonNullable<Pad['action']>, power?: number) {
      input.current.action = action
      if (power !== undefined) input.current.power = power
      else delete input.current.power
    }
    function press(source: number | string, control: Control) {
      const alreadyHeld = pressed(control)
      held.set(source, control)
      if (alreadyHeld) return
      mark(control, true)
      if (control === 'run') input.current.sprint = true
      else if (control === 'pass') fire(attacking() ? 'pass' : 'switch')
      else if (control === 'strike') {
        if (!attacking()) return fire('tackle')
        charging.current = performance.now()
        root.dataset.charging = ''
      } else arrows()
    }
    function release(source: number | string, cancel = false) {
      const control = held.get(source)
      held.delete(source)
      if (!control || pressed(control)) return
      mark(control, false)
      if (control === 'run') input.current.sprint = false
      if (control === 'stick') stick = null
      if (control === 'strike' && charging.current !== null) {
        const fraction = Math.min(1, (performance.now() - charging.current) / chargeMs)
        charging.current = null
        delete root.dataset.charging
        if (!cancel && attacking()) fire('shoot', 0.33 + fraction * 0.67)
      }
      arrows()
    }
    function reset() {
      held.forEach((_, id) => release(id, true))
      input.current.x = input.current.y = 0
      input.current.sprint = false
      delete input.current.action
      delete input.current.power
    }

    function move(e: PointerEvent) {
      if (!stick || held.get(e.pointerId) !== 'stick') return
      direction((e.clientX - stick.x) / stick.radius, (e.clientY - stick.y) / stick.radius)
    }
    function down(e: PointerEvent) {
      const button = (e.target as Element).closest<HTMLButtonElement>('button[data-control]')
      if (!button || e.button !== 0) return
      e.preventDefault()
      const control = button.dataset.control as Control
      if (control === 'stick') {
        if (stick) return
        const box = button.getBoundingClientRect()
        stick = { x: box.left + box.width / 2, y: box.top + box.height / 2, radius: box.width * 0.27 }
      }
      button.setPointerCapture(e.pointerId)
      press(e.pointerId, control)
      move(e)
    }
    function up(e: PointerEvent) {
      release(e.pointerId, e.type !== 'pointerup')
    }
    function key(e: KeyboardEvent) {
      const focused = e.target instanceof HTMLElement ? e.target : null
      const activation = (e.code === 'Space' || e.code === 'Enter') && root.contains(focused)
      const control = activation ? (focused?.dataset.control as Control) : keys[e.code]
      if (e.type === 'keyup' && held.has(e.code)) {
        e.preventDefault()
        return release(e.code)
      }
      if (
        !control ||
        e.type !== 'keydown' ||
        e.metaKey ||
        e.ctrlKey ||
        e.altKey ||
        focused?.isContentEditable ||
        focused?.matches('input, textarea, select')
      )
        return
      e.preventDefault()
      if (!e.repeat && !held.has(e.code)) press(e.code, control)
    }
    const context = (e: Event) => e.preventDefault()
    const listeners = new AbortController()
    const options = { signal: listeners.signal }
    root.addEventListener('pointerdown', down, options)
    root.addEventListener('pointermove', move, options)
    root.addEventListener('pointerup', up, options)
    root.addEventListener('pointercancel', up, options)
    root.addEventListener('lostpointercapture', up, options)
    root.addEventListener('contextmenu', context, options)
    window.addEventListener('keydown', key, options)
    window.addEventListener('keyup', key, options)
    window.addEventListener('blur', reset, options)
    document.addEventListener('visibilitychange', reset, options)
    return () => {
      listeners.abort()
      reset()
    }
  }, [input, disabled])

  const pass = attack ? 'Passe' : 'Trocar'
  const strike = attack ? 'Chute' : 'Desarme'
  return (
    <div
      ref={pad}
      className="play-pad"
      role="group"
      aria-label="Controles da partida"
      aria-disabled={disabled}
      data-attack={attack}
      style={{ '--pad-charge': chargeMs + 'ms' } as CSSProperties}
    >
      <div className="play-pad-touch">
        <button
          type="button"
          className="play-pad-stick"
          data-control="stick"
          disabled={disabled}
          aria-label="Arraste para mover o jogador"
        >
          <span className="play-pad-knob" />
        </button>
        <div className="play-pad-cluster">
          <button type="button" data-control="pass" disabled={disabled}>
            {attack ? <MoveUpRight aria-hidden /> : <ArrowRightLeft aria-hidden />}
            {pass}
          </button>
          <button
            type="button"
            data-control="strike"
            disabled={disabled}
            aria-description={attack ? 'Segure para carregar o chute e solte para chutar.' : undefined}
          >
            {attack ? <Crosshair aria-hidden /> : <Shield aria-hidden />}
            {strike}
            <svg className="play-pad-power" viewBox="0 0 100 100" aria-hidden>
              <circle cx="50" cy="50" r="47" pathLength="1" />
            </svg>
          </button>
          <button type="button" data-control="run" disabled={disabled} aria-description="Segure para correr.">
            <ChevronsRight aria-hidden />
            Correr
          </button>
        </div>
      </div>
      <div className="play-pad-keys">
        <span>
          <kbd data-control="up">W</kbd>
          <kbd data-control="left">A</kbd>
          <kbd data-control="down">S</kbd>
          <kbd data-control="right">D</kbd>
          ou setas
        </span>
        <span>
          <kbd data-control="pass">J</kbd>
          {pass}
        </span>
        <span>
          <kbd data-control="strike">K</kbd>
          {strike}
          {attack && <small>Segure para carregar</small>}
        </span>
        <span>
          <kbd data-control="run">Shift</kbd>Correr
        </span>
      </div>
    </div>
  )
}
