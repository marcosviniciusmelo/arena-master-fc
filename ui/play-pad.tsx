'use client'

import { memo, useLayoutEffect, useRef, type CSSProperties } from 'react'
import { ArrowRightLeft, ChevronsRight, Crosshair, MoveUpRight, Shield } from 'lucide-react'
import { stickAxes, type PlayInput } from '@/lib/play-input'

type Trigger = 'pass' | 'strike' | 'lob'
type Control = 'left' | 'right' | 'up' | 'down' | Trigger | 'run' | 'stick'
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
  KeyL: 'lob',
  ShiftLeft: 'run',
  ShiftRight: 'run',
}
const chargeMs = { pass: 465, strike: 565, lob: 585 }
const tapMs = 90
const tapPower = { pass: 0.25, strike: 0.33, lob: 0.5 }
const onAttack = { pass: 'pass', strike: 'shoot', lob: 'lob' } as const
const onDefense = { pass: 'switch', strike: 'tackle', lob: 'slide' } as const
const isTrigger = (control?: string): control is Trigger =>
  control === 'pass' || control === 'strike' || control === 'lob'
function powerAt(control: Trigger, elapsed: number) {
  const fraction = Math.max(0, Math.min(1, (elapsed - tapMs) / (chargeMs[control] - tapMs)))
  const base = tapPower[control]
  return base + fraction * (1 - base)
}
const swipeId = (id: number) => 'slide-' + id
const chargeStyle = {
  '--pad-tap': tapMs + 'ms',
  '--pass-ms': chargeMs.pass - tapMs + 'ms',
  '--strike-ms': chargeMs.strike - tapMs + 'ms',
  '--lob-ms': chargeMs.lob - tapMs + 'ms',
  '--pass-base': tapPower.pass,
  '--strike-base': tapPower.strike,
  '--lob-base': tapPower.lob,
} as CSSProperties

function SkillIcon({ action }: { action: 'lob' | 'slide' | 'header' }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      {action === 'lob' ? (
        <>
          <circle cx="4.5" cy="17" r="2.5" />
          <path d="M6 10C10 2 19 3 21 14m-5-3 5 3 1-6" />
        </>
      ) : action === 'slide' ? (
        <>
          <circle cx="4.5" cy="7" r="2.5" />
          <path d="m6 11 6 7h10M8 13l-6 4m10 1 3-6 4 1" />
          <circle cx="20" cy="6" r="2" />
        </>
      ) : (
        <>
          <circle cx="10" cy="10" r="3.5" />
          <path d="M2 21c1-6 9-7 12-2l1 2M3 8l2-4" />
          <circle cx="19" cy="5" r="3" />
        </>
      )}
    </svg>
  )
}

function PowerMeter() {
  return (
    <svg className="play-pad-power" viewBox="0 0 100 100" aria-hidden>
      <circle cx="50" cy="50" r="47" pathLength="1" />
    </svg>
  )
}

export const PlayPad = memo(function PlayPad({
  input,
  attack,
  aerial,
  disabled,
}: {
  input: PlayInput
  attack: boolean
  aerial: boolean
  disabled: boolean
}) {
  const pad = useRef<HTMLDivElement>(null)
  const charging = useRef<{
    control: Trigger
    start: number
    pointer?: { id: number; x: number; y: number }
    aim?: { x: number; y: number }
  } | null>(null)

  // An offensive gesture must never turn into a defensive action on a turnover.
  useLayoutEffect(() => {
    if (!attack || (aerial && charging.current?.control === 'strike')) {
      charging.current = null
      pad.current?.removeAttribute('data-charging')
      pad.current?.removeAttribute('data-aim')
    }
  }, [attack, aerial])

  useLayoutEffect(() => {
    const root = pad.current!
    if (disabled) return
    const thumb = root.querySelector<HTMLElement>('.play-pad-knob')!
    const held = new Map<number | string, Control>()
    const pressed = (control: Control) => [...held.values()].includes(control)
    const attacking = () => root.dataset.attack === 'true'
    const aerialBall = () => root.dataset.aerial === 'true'
    let stick: { x: number; y: number; radius: number } | null = null
    const cluster = root.querySelector<HTMLElement>('.play-pad-cluster')!

    input.showPass((now) => {
      const shot = charging.current
      if (!shot || shot.control === 'strike') return
      return input.command(onAttack[shot.control], powerAt(shot.control, now - shot.start), now, shot.aim)
    })
    const buttons = Array.from(cluster.querySelectorAll<HTMLButtonElement>('button[data-control]'))
    // Read layout once at the beginning of the sprint swipe. Pointer moves
    // no longer force a layout after updating the stick or charging ring.
    let swipeZones: { x: number; y: number; radius: number; control: string }[] = []
    function paintStick(dx: number, dy: number) {
      const magnitude = dx * dx + dy * dy
      thumb.style.transform = 'translate3d(' + dx * 60 + '%, ' + dy * 60 + '%, 0)'
      const base = thumb.parentElement!
      base.classList.toggle('is-aiming', magnitude > 0)
      if (magnitude > 0) base.style.setProperty('--aim', Math.atan2(dy, dx) + 'rad')
    }
    function direction(x: number, y: number) {
      const axes = stickAxes(x, y)
      input.move(axes.x, axes.y)
      paintStick(axes.x, axes.y)
    }
    function arrows() {
      if (!stick) direction(+pressed('right') - +pressed('left'), +pressed('down') - +pressed('up'))
    }
    function mark(control: Control, down: boolean) {
      root.querySelectorAll('[data-control="' + control + '"]').forEach((node) => {
        node.classList.toggle('is-held', down)
      })
    }
    function press(source: number | string, control: Control, event?: PointerEvent) {
      const alreadyHeld = pressed(control)
      held.set(source, control)
      if (alreadyHeld) return
      mark(control, true)
      if (control === 'run') input.axes.sprint = true
      else if (isTrigger(control)) {
        if (control === 'strike' && aerialBall()) {
          charging.current = null
          delete root.dataset.charging
          delete root.dataset.aim
          return input.fire('header', undefined, performance.now())
        }
        if (!attacking()) return input.fire(onDefense[control], undefined, performance.now())
        delete root.dataset.aim
        charging.current = {
          control,
          start: event?.timeStamp ?? performance.now(),
          pointer:
            event && typeof source === 'number'
              ? { id: source, x: event.clientX, y: event.clientY }
              : undefined,
        }
        root.dataset.charging = control
      } else arrows()
    }
    function release(source: number | string, cancel = false, event?: PointerEvent) {
      const control = held.get(source)
      held.delete(source)
      if (!control || pressed(control)) return
      mark(control, false)
      if (control === 'run') input.axes.sprint = false
      if (control === 'stick') {
        stick = null
        input.lift(performance.now(), cancel)
        paintStick(0, 0)
        if (pressed('up') || pressed('down') || pressed('left') || pressed('right')) arrows()
        return
      }
      const shot = charging.current
      if (shot && control === shot.control) {
        charging.current = null
        delete root.dataset.charging
        delete root.dataset.aim
        if (!cancel && attacking()) {
          const elapsed = (event?.timeStamp ?? performance.now()) - shot.start
          input.fire(onAttack[control], powerAt(control, elapsed), performance.now(), shot.aim)
        }
      }
      if (control !== 'run' && !isTrigger(control)) arrows()
    }
    function reset() {
      held.forEach((_, id) => release(id, true))
      input.clear()
      delete root.dataset.aim
    }

    // Drag an action button to aim separately from the run. The dead zone
    // allows a tap or a long press with a small amount of thumb drift.
    function aim(e: PointerEvent) {
      const shot = charging.current
      if (!shot?.pointer || shot.pointer.id !== e.pointerId) return
      const x = e.clientX - shot.pointer.x,
        y = e.clientY - shot.pointer.y
      const d = Math.hypot(x, y)
      if (d < (shot.aim ? 11 : 18)) {
        shot.aim = undefined
        delete root.dataset.aim
        return
      }
      shot.aim = { x: x / d, y: y / d }
      root.dataset.aim = shot.control
      cluster.style.setProperty('--pad-direction', Math.atan2(y, x) + 'rad')
    }

    function move(e: PointerEvent) {
      const origin = held.get(e.pointerId)
      if (isTrigger(origin)) return aim(e)
      if (origin === 'stick' && stick) {
        return direction((e.clientX - stick.x) / stick.radius, (e.clientY - stick.y) / stick.radius)
      }
      // Keep sprint held while the same thumb slides onto another action.
      // Pointer capture routes the release back here even outside the panel.
      if (origin !== 'run' || (!attacking() && !aerialBall())) return
      const trigger = swipeZones.find(
        (z) => (z.x - e.clientX) ** 2 + (z.y - e.clientY) ** 2 <= z.radius ** 2,
      )?.control
      if (!trigger) return
      const source = swipeId(e.pointerId)
      if (held.get(source) === trigger) return
      release(source, true)
      if (!attacking() && trigger !== 'strike') return
      if (isTrigger(trigger) && !pressed(trigger)) press(source, trigger)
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
      if (control === 'run')
        swipeZones = buttons.map((node) => {
          const rect = node.getBoundingClientRect()
          return {
            x: rect.left + rect.width / 2,
            y: rect.top + rect.height / 2,
            radius: rect.width * 0.53,
            control: node.dataset.control!,
          }
        })
      button.setPointerCapture(e.pointerId)
      press(e.pointerId, control, e)
      move(e)
    }
    function up(e: PointerEvent) {
      const cancel = e.type !== 'pointerup'
      if (!cancel) aim(e)
      release(swipeId(e.pointerId), cancel)
      release(e.pointerId, cancel, e)
    }
    // Assistive technology can activate buttons without sending pointer events.
    function activate(e: MouseEvent) {
      if (e.detail !== 0) return
      const control = (e.target as Element).closest<HTMLElement>('button[data-control]')?.dataset.control
      if (!isTrigger(control)) return
      press('activate', control)
      release('activate')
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
    cluster.addEventListener('click', activate, options)
    root.addEventListener('pointercancel', up, options)
    root.addEventListener('lostpointercapture', up, options)
    root.addEventListener('contextmenu', context, options)
    window.addEventListener('keydown', key, options)
    window.addEventListener('keyup', key, options)
    window.addEventListener('blur', reset, options)
    window.addEventListener('pagehide', reset, options)
    window.addEventListener('orientationchange', reset, options)
    document.addEventListener('visibilitychange', reset, options)
    return () => {
      listeners.abort()
      input.showPass()
      reset()
    }
  }, [input, disabled])

  const pass = attack ? 'Passe' : 'Trocar'
  const strike = aerial ? 'Cabecear' : attack ? 'Chute' : 'Desarme'
  const lob = attack ? 'Lançar' : 'Carrinho'
  return (
    <div
      ref={pad}
      className="play-pad"
      role="group"
      aria-label="Controles da partida"
      aria-disabled={disabled}
      data-attack={attack}
      data-aerial={aerial}
      style={chargeStyle}
    >
      <div className="play-pad-touch">
        <button
          type="button"
          className="play-pad-stick"
          data-control="stick"
          disabled={disabled}
          aria-label="Arraste para mover o jogador"
        >
          <span className="play-pad-aim" aria-hidden />
          <span className="play-pad-knob" />
        </button>
        <div className="play-pad-cluster">
          <button
            type="button"
            data-control="pass"
            disabled={disabled}
            aria-keyshortcuts="J"
            aria-description={
              attack ? 'Toque para passar. Arraste para mirar e segure para dar força.' : 'Troque de jogador.'
            }
          >
            {attack ? <MoveUpRight aria-hidden /> : <ArrowRightLeft aria-hidden />}
            {pass}
            <PowerMeter />
          </button>
          <button
            type="button"
            data-control="strike"
            disabled={disabled}
            aria-keyshortcuts="K"
            aria-description={
              aerial
                ? 'Toque para disputar a bola no alto.'
                : attack
                  ? 'Arraste para escolher o canto e segure para chutar forte.'
                  : undefined
            }
          >
            {aerial ? (
              <SkillIcon action="header" />
            ) : attack ? (
              <Crosshair aria-hidden />
            ) : (
              <Shield aria-hidden />
            )}
            {strike}
            <PowerMeter />
          </button>
          <button
            type="button"
            data-control="lob"
            disabled={disabled}
            aria-keyshortcuts="L"
            aria-description={
              attack
                ? 'Toque para levantar a bola. Segure e solte para lançar mais longe.'
                : 'Toque para dar um carrinho.'
            }
          >
            <SkillIcon action={attack ? 'lob' : 'slide'} />
            {lob}
            <PowerMeter />
          </button>
          <button
            type="button"
            data-control="run"
            disabled={disabled}
            aria-keyshortcuts="Shift"
            aria-description={
              attack ? 'Segure para correr. Deslize até outro botão e solte.' : 'Segure para correr.'
            }
          >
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
          <span>
            {pass}
            {attack && <small>Segure para dar força</small>}
          </span>
        </span>
        <span>
          <kbd data-control="strike">K</kbd>
          <span>
            {strike}
            {attack && !aerial && <small>Segure para carregar</small>}
          </span>
        </span>
        <span>
          <kbd data-control="lob">L</kbd>
          <span>
            {lob}
            {attack && <small>Segure para ir longe</small>}
          </span>
        </span>
        <span>
          <kbd data-control="run">Shift</kbd>Correr
        </span>
      </div>
    </div>
  )
})
