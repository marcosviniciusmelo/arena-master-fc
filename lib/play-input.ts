import { intendedReceiver, type Arcade, type Pad, type Side } from './arcade'

type Aim = { x: number; y: number }
type Touch = { pad: Pad; sent: boolean; played: boolean; expires: number; at?: number }
export type PlayInput = ReturnType<typeof createPlayInput>

// Short, deliberate thumb travel should walk the ball. Reach full pace at
// the rim without a square diagonal boost or a jump out of neutral.
export function stickAxes(x: number, y: number): Aim {
  const length = Math.hypot(x, y)
  if (length <= 0.085) return { x: 0, y: 0 }
  const gain = Math.min(1, (length - 0.085) / 0.915) / length
  return { x: x * gain, y: y * gain }
}

// The left thumb steers continuously. Each press samples its own direction
// exactly once, independently of the next animation frame or network response.
export function createPlayInput(side: Side) {
  const dir = side === 1 ? -1 : 1
  const axes: Pad = { x: 0, y: 0, sprint: false }
  const actions: Touch[] = []
  let lifted: Aim | undefined,
    liftedAt = -Infinity
  let wake: (() => void) | undefined

  let preview: ((now: number) => Pad | undefined) | undefined
  function command(
    action: NonNullable<Pad['action']>,
    power: number | undefined,
    now: number,
    aim?: Aim,
  ): Pad {
    const attack = action === 'pass' || action === 'shoot' || action === 'lob'
    const point = aim
      ? { x: aim.x * dir, y: aim.y * dir }
      : attack && lifted && now >= liftedAt && now - liftedAt <= 85
        ? lifted
        : axes
    const pad: Pad = { x: point.x, y: point.y, sprint: axes.sprint, action }
    if (power !== undefined) pad.power = power
    return pad
  }
  function expire(now: number) {
    for (let i = actions.length - 1; i >= 0; i--)
      if (!actions[i].sent && actions[i].expires < now) actions.splice(i, 1)
  }
  function clear() {
    axes.x = axes.y = 0
    axes.sprint = false
    actions.length = 0
    lifted = undefined
  }
  return {
    axes,
    clear,
    listen(listener?: () => void) {
      wake = listener
    },
    showPass(read?: (now: number) => Pad | undefined) {
      preview = read
    },
    command,
    receiver(game: Arcade, now: number) {
      const pass = preview?.(now)
      return pass ? intendedReceiver(game, side, pass) : -1
    },
    move(x: number, y: number) {
      lifted = undefined
      axes.x = dir * x
      axes.y = dir * y
    },
    lift(now: number, cancel = false) {
      lifted = !cancel && axes.x ** 2 + axes.y ** 2 > 0.18 ** 2 ? { x: axes.x, y: axes.y } : undefined
      liftedAt = now
      axes.x = axes.y = 0
    },
    fire(action: NonNullable<Pad['action']>, power: number | undefined, now: number, aim?: Aim) {
      expire(now)
      if (actions.length >= 3) return
      const pad = command(action, power, now, aim)
      actions.push({ pad, expires: now + 320, sent: false, played: false })
      wake?.()
    },
    pending(now: number) {
      expire(now)
      return actions.find((a) => !a.sent)
    },
    // Only a successful reply anchors a local action to a server step.
    // Two replies in one physics interval can refer to the same tick.
    confirm(tick: number, sent?: Touch) {
      let at = tick
      for (let i = 0; i < actions.length;) {
        const a = actions[i]
        if (a.at !== undefined && a.at <= tick) {
          actions.splice(i, 1)
          continue
        }
        if (a === sent) a.at = at + 1
        if (a.at !== undefined) at = a.at
        a.played = false
        i++
      }
    },
    discard(entry: Touch) {
      const i = actions.indexOf(entry)
      if (i >= 0) actions.splice(i, 1)
    },
    step(tick: number, online: boolean, now: number): Pad {
      expire(now)
      if (!online) return actions.shift()?.pad ?? axes
      for (const a of actions) {
        if (a.played) continue
        if (a.at !== undefined && a.at > tick) break
        a.played = true
        return a.pad
      }
      return axes
    },
  }
}
