import type { Arcade, Side } from './arcade'
import { athleteProfile } from './athlete-profile'
import type { PitchActor, PitchFrame } from './pitch-motion'
import type { MatchEvent } from './types'

type Runner = Arcade['players'][number]
type Ball = PitchFrame['ball']
const step = 1 / 20
const clamp = (v: number, a = 0, b = 1) => Math.max(a, Math.min(v, b))
const mix = (a: number, b: number, u: number) => a + (b - a) * u
const arc = (n: number) => Math.atan2(Math.sin(n), Math.cos(n))
const ease = (t: number) => {
  const u = clamp(t)
  return u * u * (3 - 2 * u)
}

// Stable, original builds by position. A roster change only changes the shirt's identity.
const bodies = Array.from({ length: 22 }, (_, i) => {
  const slot = i % 11
  const base = athleteProfile('arcade-slot-' + i, undefined, slot === 0)
  const height = slot === 0 ? 189 + (i % 7) : 169 + ((i * 13) % 19) + (slot <= 4 ? 5 : 0)
  const relative = height / base.height
  const build = 0.92 + ((7 * i) % 15) / 100
  return {
    ...base,
    height,
    build,
    scale: base.scale * relative,
    width: base.width * relative ** 0.67 * build,
    headSize: base.headSize * relative ** 0.38,
    stride: base.stride * relative,
  }
})

function atFoot(p: { x: number; y: number }, yaw: number, lateral: number, forward: number) {
  const dx = Math.sin(yaw),
    dy = Math.cos(yaw)
  return { x: p.x + dx * forward + dy * lateral, y: p.y + dy * forward - dx * lateral }
}

function strikeAt(
  g: Arcade,
  i: number,
  actor: PitchActor,
  prev: PitchActor | undefined,
  lag: number,
  dt: number,
) {
  const p = g.players[i]
  // Retain one plant point in world space until the follow-through ends.
  const old = prev?.strike
  const isKick = g.kicker === i && g.flight > 0 && g.flight <= 4 && !g.restart
  const tackle = !g.restart && p.recovery >= 12 && p.kick > 0.4
  if (old && old.time + dt <= 0.19) return { ...old, time: old.time + dt }
  if (!isKick && !tackle) return
  const t = (isKick ? g.flight - 1 : 14 - p.recovery) * step + lag - 0.035
  const yaw = isKick ? Math.atan2(g.ball.vx, g.ball.vy) : Math.atan2(g.ball.x - p.x, g.ball.y - p.y)
  const foot = Math.cos(actor.stride + 0.75) >= 0 ? 1 : -1
  return {
    time: t,
    yaw,
    foot,
    power: tackle ? 0.4 : clamp(Math.hypot(g.ball.vx, g.ball.vy) / 33, 0.27, 1),
    plant: atFoot(actor, yaw, -0.18 * foot, 0.055),
  }
}

function keeperReach(g: Arcade, p: Runner, age: number) {
  if (g.restart) return p.dive * (1 - ease(age / 0.52))
  if (!g.shooting || p.side === g.possession || !g.ball.vx) return p.dive
  const b = g.ball
  const arrival = (p.x - b.x) / b.vx
  if (arrival < 0 || arrival > 0.38) return p.dive
  const gap = b.y + b.vy * arrival - p.y
  // Anticipate the crossing before the discrete simulation records the contact.
  return mix(p.dive, clamp(gap / 1.15, -1, 1), ease((0.38 - arrival) / 0.27))
}

function pose(
  g: Arcade,
  i: number,
  previous: PitchActor | undefined,
  lag: number,
  dt: number,
  timing: { travel: number; correction: number; offset: number; turn: number },
  goalAge: number,
): PitchActor {
  const p = g.players[i],
    physique = bodies[i]
  const actor: PitchActor = {
    id: p.id,
    team: g.teams[p.side],
    dir: p.side ? -1 : 1,
    slot: i % 11,
    physique,
    x: p.x,
    y: p.y,
    vx: p.vx,
    vy: p.vy,
    stride: p.stride,
    heading: p.heading,
    turn: 0,
    acceleration: 0,
    kick: 0,
    control: g.owner === i ? 1 : 0,
    dive: i % 11 === 0 ? keeperReach(g, p, goalAge) : 0,
  }
  // On the launch tick the kicking foot is planted. The engine preserves the
  // player's previous velocity for the next step, without advancing his body.
  if (g.restart || p.kick === 1) actor.vx = actor.vy = 0
  const prev = previous?.id === p.id ? previous : undefined
  if (prev && Math.hypot(p.x - prev.x, p.y - prev.y) < 5) {
    // The motor already provides velocity. Move at that speed immediately
    // and ease only the residual from collisions or a corrected network pose.
    // Feeding the previous correction back as velocity causes overshoot.
    const { travel, correction, offset } = timing
    const dx = mix(actor.vx * travel, p.x + offset * actor.vx - prev.x, correction)
    const dy = mix(actor.vy * travel, p.y + offset * actor.vy - prev.y, correction)
    const bound = Math.min(1, (dt * 10.4) / Math.max(1e-6, Math.hypot(dx, dy)))
    actor.x = clamp(prev.x + dx * bound, 0.5, 104.5)
    actor.y = clamp(prev.y + dy * bound, 0.5, 67.5)
    actor.vx = (actor.x - prev.x) / dt
    actor.vy = (actor.y - prev.y) / dt
    const speed = Math.hypot(actor.vx, actor.vy)
    const oldSpeed = Math.hypot(prev.vx, prev.vy)
    // A sideways reconciliation or a keeper's shuffle must not turn the body.
    const turn = clamp(arc(p.heading - prev.heading) * timing.turn, -13 * dt, 13 * dt)
    actor.heading = prev.heading + turn
    actor.turn = mix(prev.turn, turn / (13 * dt), 1 - Math.exp(-dt * 12))
    actor.acceleration = mix(
      prev.acceleration ?? 0,
      clamp((speed - oldSpeed) / (24 * dt), -1, 1),
      1 - Math.exp(-dt * 10),
    )
    actor.control = mix(prev.control, actor.control, correction)
    actor.dive = mix(
      prev.dive,
      actor.dive,
      1 - Math.exp(-dt * (Math.abs(actor.dive) > Math.abs(prev.dive) ? 22 : 9)),
    )
    // Integrate the path actually displayed, not the accumulated server stride.
    actor.metresPerRadian = (0.226 + 0.031 * speed) * physique.stride
    actor.stride = prev.stride + (speed * dt) / actor.metresPerRadian
  }
  actor.strike = strikeAt(g, i, actor, prev, lag, dt)
  if (actor.strike) actor.kick = ease(1 - Math.abs(actor.strike.time) / 0.1)
  return actor
}

function controlled(a: PitchActor, caught: boolean, age: number): Ball {
  const pulse = Math.cos(a.stride + 0.75)
  const contact = Math.abs(pulse)
  const moving = clamp(Math.hypot(a.vx, a.vy) / 6)
  const point = atFoot(a, a.heading, 0.145 * pulse, 0.56 + 0.1 * moving * (1 - contact))
  point.x = clamp(point.x, 0.08, 104.92)
  point.y = clamp(point.y, 0.08, 67.92)
  const tap = 0.045 * moving * (1 - contact * contact)
  if (!caught) return { ...point, z: tap }
  const release = ease((age - 0.18) / 0.34)
  return {
    x: mix(a.x + a.dir * 0.28, point.x, release),
    y: mix(a.y + a.dive * 0.79, point.y, release),
    z: mix(0.93 - 0.29 * (1 - Math.abs(a.dive)), tap, release),
  }
}

function ballAt(g: Arcade, actors: PitchActor[], lag: number, goalAge: number, caught: boolean): Ball {
  const b = g.ball
  if (g.restart) {
    const dir = g.possession === 0 ? 1 : -1
    const rebound = 1.32 * ease(goalAge / 0.16) - 0.56 * ease((goalAge - 0.16) / 0.35)
    return {
      x: b.x + dir * rebound,
      y: b.y,
      z: b.z + 0.2 * Math.sin(Math.PI * ease((goalAge - 0.22) / 0.32)),
    }
  }
  if (g.owner >= 0) return controlled(actors[g.owner], caught, g.held * step + lag)
  const shooter = actors[g.kicker]
  const strike = shooter?.strike
  if (strike && g.flight <= 4) {
    const contact = atFoot(shooter, strike.yaw, strike.foot * 0.15, 0.62)
    const t = Math.max(0, strike.time)
    const u = ease(t / 0.14)
    return {
      x: mix(contact.x + b.vx * t, b.x + b.vx * lag, u),
      y: mix(contact.y + b.vy * t, b.y + b.vy * lag, u),
      z: Math.max(0, mix(b.vz * t, b.z + b.vz * lag, u)),
    }
  }
  return { x: b.x + b.vx * lag, y: b.y + b.vy * lag, z: Math.max(0, b.z + b.vz * lag - 4.9 * lag * lag) }
}

/** Per-view pose sampler. World coordinates stay fixed, even for the away camera.
 * The existing pose and net solvers use 'minute' as a continuous animation clock.
 * Keep the display clock separate from the league's score and event log. */
export function createArcadeMotion() {
  let last: PitchFrame | undefined
  let tick = -1,
    restart = 0,
    minute = 0,
    display = 0
  return (game: Arcade, side: Side, dt: number): { frame: PitchFrame; minute: number } => {
    const now = game.tick * step
    if (dt > 0.2 || game.tick < tick - 4 || game.tick > tick + 6 || (restart > 0 && !game.restart))
      last = undefined
    const delta = Number.isFinite(dt) ? clamp(dt, 0.001, 0.15) : step
    const lag = last ? clamp(minute + delta - now, -step, 0) : 0
    // Bridge at most one missing 50 ms sample. Settle any visual lead
    // gradually, without advancing possession, contact or the event clock.
    const carry = last && game.tick > 0 && !game.restart
    const next = carry
      ? clamp(display + delta - (display - minute) * (1 - Math.exp(-delta * 3)), now + lag, now + step)
      : now + lag
    const travel = clamp(next - display, 0, delta)
    const correction = 1 - Math.exp(-delta * 15)
    const timing = { travel, correction, offset: next - now, turn: 1 - Math.exp(-38 * delta) }
    display = next
    minute = now + lag
    const age = Math.max(0, (34 - game.restart) * step + lag)
    const actors = game.players.map((_, i) => pose(game, i, last?.actors[i], lag, delta, timing, age))
    const source = game.kicker >= 0 ? game.kicker : game.owner
    const target = game.receiver >= 0 ? game.receiver : game.shooting ? (game.possession ? 0 : 11) : -1
    const previous = game.events.at(-1)
    const caught =
      game.owner >= 0 &&
      game.owner % 11 === 0 &&
      game.held < 13 &&
      previous?.type === 'save' &&
      previous.player === actors[game.owner].id
    const event: MatchEvent = {
      type: game.restart
        ? 'goal'
        : caught
          ? 'save'
          : game.shooting
            ? 'shot'
            : game.owner < 0
              ? 'pass'
              : 'chance',
      player: actors[source].id,
      team: actors[source].team,
      minute: game.restart ? minute - age : caught ? now - game.held * step - 0.3 : now - game.flight * step,
    }
    const ball = ballAt(game, actors, game.flight > 4 && !game.restart ? timing.offset : lag, age, caught)
    if (last && !game.restart) {
      const before = last.ball
      // Damp tiny differences between predicted and confirmed passes in
      // flight. Contact and changes of ownership stay on the animated foot.
      if (
        game.owner < 0 &&
        game.flight > 4 &&
        last.source === source &&
        last.event.type === event.type &&
        Math.hypot(ball.x - before.x, ball.y - before.y) < 6
      ) {
        ball.x = mix(before.x + game.ball.vx * travel, ball.x, correction)
        ball.y = mix(before.y + game.ball.vy * travel, ball.y, correction)
      }
      const gap = Math.hypot(ball.x - before.x, ball.y - before.y, ball.z - before.z)
      if (gap < 8 && gap > 0.01) {
        const k = Math.min(1, ((game.owner < 0 ? 40 : 22) * delta) / gap)
        ball.x = mix(before.x, ball.x, k)
        ball.y = mix(before.y, ball.y, k)
        ball.z = mix(before.z, ball.z, k)
      }
      ball.x = clamp(ball.x, 0, 105)
      ball.y = clamp(ball.y, 0, 68)
    }
    const frame: PitchFrame = {
      actors,
      ball,
      event,
      source,
      target,
      active: game.selected[side],
      impact: game.restart ? 0 : caught ? 0.3 : 0.68,
      illustration: false,
    }
    last = frame
    tick = game.tick
    restart = game.restart
    return { frame, minute }
  }
}
