import { slotHeight, type Arcade, type Side } from './arcade'
import { bodyTime, trapHeading } from './ball-contact'
import { diveAt, tuckedBall } from './goalkeeping'
import { strideLength, touchDistance, cutTouch } from './locomotion'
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

// Use the same stature as the aerial duel. Older games without measurements
// keep a stable fallback by position.
function bodyAt(i: number, heightCm?: number) {
  const slot = i % 11
  const base = athleteProfile('arcade-slot-' + i, undefined, slot === 0)
  const height = heightCm ?? slotHeight(i)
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
}
const bodies = Array.from({ length: 22 }, (_, i) => bodyAt(i))

function atFoot(p: { x: number; y: number }, yaw: number, lateral: number, forward: number) {
  const dx = Math.sin(yaw),
    dy = Math.cos(yaw)
  return { x: p.x + dx * forward + dy * lateral, y: p.y + dy * forward - dx * lateral }
}

// In the last steps of a ground pass, open the hips to the incoming ball,
// shorten the stride and time the instep to meet it. Use relative closing
// speed so a pass running away from its receiver never triggers a trap.
function meetPass(g: Arcade, actor: PitchActor, dt: number, offset: number) {
  const b = g.ball
  const x = b.x + offset * b.vx - actor.x,
    y = b.y + offset * b.vy - actor.y
  const gap = Math.hypot(x, y)
  if (gap < 0.1 || gap > 13 || b.z > 0.4) return
  const closing = ((actor.vx - b.vx) * x + (actor.vy - b.vy) * y) / gap
  if (closing <= 1) return
  const eta = (gap - 0.65) / closing
  const ready = ease((0.36 - eta) / 0.25)
  if (!ready) return
  const toward = Math.atan2(x, y)
  const open = toward + 0.33 * clamp(arc((actor.dir * Math.PI) / 2 - toward), -1.3, 1.3)
  actor.heading += clamp(arc(open - actor.heading) * ready, -6 * dt, 6 * dt)
  actor.acceleration = mix(actor.acceleration ?? 0, -0.65, 0.75 * ready)
  actor.control = Math.max(actor.control, ease((0.2 - eta) / 0.15))
  const rate = Math.min(18, Math.hypot(actor.vx, actor.vy) / (actor.metresPerRadian ?? 0.35))
  const phase = actor.stride + 0.75 + rate * Math.max(0, eta)
  const error = Math.round(phase / Math.PI) * Math.PI - phase
  actor.stride += clamp(error / (0.05 + Math.max(0, eta)), -0.64 * rate, 6) * ready * dt
}

// A fast runner cannot take the planted boot with him while the kicking
// leg swings. Keep the hips within that leg's reach until the boot rolls
// off its toe. Only the rendered pose changes, never the simulation.
function brace(actor: PitchActor, support: NonNullable<PitchActor['strike']>, dt: number) {
  const hold = 1 - ease((support.time + dt - 0.055) / 0.115)
  if (!hold) return
  const { yaw, plant, foot } = support
  const sin = Math.sin(yaw),
    cos = Math.cos(yaw)
  const dx = actor.x - plant.x,
    dy = actor.y - plant.y
  const side = clamp((dx * cos - dy * sin) * foot, 0.14, 0.205) * foot
  const forward = clamp(dx * sin + dy * cos, -0.16, 0.22)
  actor.x = mix(actor.x, plant.x + sin * forward + cos * side, hold)
  actor.y = mix(actor.y, plant.y + cos * forward - sin * side, hold)
}

// Start at the current stride and pull the knee back before accelerating
// through impact. Only compress the early wind-up, not the flight clock.
const swingTime = (t: number) => (t < -0.04 ? -0.04 + (t + 0.04) * 2.4 : t)
const swingClock = (t: number) => (t < -0.04 ? -0.04 + (t + 0.04) / 2.4 : t)

function strikeAt(
  g: Arcade,
  i: number,
  actor: PitchActor,
  prev: PitchActor | undefined,
  lag: number,
  dt: number,
) {
  const p = g.players[i]
  if (actor.jump || actor.slideTime !== undefined || actor.save) return
  if (g.kicker === i && (g.contact === 'header' || g.contact === 'slide' || g.contact === 'block')) return
  // Retain one plant point in world space until the follow-through ends.
  const old = prev?.strike
  const isKick = g.kicker === i && g.flight > 0 && g.flight <= 4 && !g.restart
  const tackle = !g.restart && p.recovery >= 12 && p.kick > 0.4
  if (old) {
    const next = actor.slot && !p.recovery ? swingTime(swingClock(old.time) + dt) : old.time + dt
    // A stalled snapshot must not replay the original swing.
    if (next <= 0.19 || (actor.slot && (isKick || tackle))) return { ...old, time: Math.min(0.19, next) }
  }
  if (!isKick && !tackle) return
  const t =
    (isKick ? g.flight - 1 : 14 - p.recovery) * step + lag - (isKick && actor.slot && prev ? 0.057 : 0.035)
  const yaw = isKick ? Math.atan2(g.ball.vx, g.ball.vy) : Math.atan2(g.ball.x - p.x, g.ball.y - p.y)
  const foot = Math.cos(actor.stride + 0.75) >= 0 ? 1 : -1
  return {
    time: isKick && actor.slot ? swingTime(t) : t,
    yaw,
    foot,
    lofted: isKick && g.contact === 'lob',
    power: tackle ? 0.4 : clamp(Math.hypot(g.ball.vx, g.ball.vy) / 33, 0.27, 1),
    plant: atFoot(actor, yaw, -0.18 * foot, 0.055),
  }
}

type SampleTiming = { travel: number; correction: number; offset: number; turn: number; velocity: number }
type Centre = { x: number; y: number }

// A runner squeezed against the line must yield along it, never beyond it.
function alongLine(origin: number, desired: number, distance: number, limit: number) {
  const delta = desired < 0 ? -distance : distance
  const target = origin + delta
  return target < 0.5 || target > limit ? origin - delta : target
}

// Prediction, network reconciliation and a kick's planted foot can put two
// visible centres on top of each other, even when the server poses are clear.
// Keep the previous contact normal, allowing runners to slide along it.
// Resolve before measuring strides so the blocked step doesn't skate in place.
export function separatePoses(
  g: Arcade,
  actors: Centre[],
  previous: Centre[],
  dt: number,
  travel = 10.4 * dt,
) {
  const gap = 0.98
  const anchor = g.owner >= 0 ? g.owner : g.flight <= 4 ? g.kicker : -1
  // Only delayed frames can swap endpoints outright. Shortlist nearby
  // players by axis first. A second pass is needed only in a crowd.
  const reach = travel < 0.45 ? gap : gap + 2 * travel
  for (let pass = 0; pass < 3; pass++) {
    let contacts = 0
    for (let i = 0; i < actors.length; i++) {
      const p = actors[i]
      for (let j = i + 1; j < actors.length; j++) {
        const q = actors[j]
        const dx = p.x - q.x
        if (Math.abs(dx) >= reach) continue
        const dy = p.y - q.y
        if (Math.abs(dy) >= reach) continue
        const overlap = dx * dx + dy * dy < gap * gap - 1e-6
        if (!overlap && (pass || travel < 0.45)) continue
        const ox = previous[i].x - previous[j].x
        const oy = previous[i].y - previous[j].y
        if (!overlap && (ox * dx + oy * dy >= 0 || ox * ox + oy * oy > reach * reach)) continue
        const d = Math.sqrt(ox * ox + oy * oy)
        const nx = d > 0.001 ? ox / d : 1
        const ny = d > 0.001 ? oy / d : 0
        const normal = dx * nx + dy * ny
        const tangent = dy * nx - dx * ny
        // If a corrected snapshot puts the runners on opposite sides,
        // let them turn past each other instead of freezing head-on.
        let slide = clamp(tangent, -0.84, 0.84)
        const a = g.players[i],
          b = g.players[j]
        if (Math.abs(slide) < 0.001 && (a.x - b.x) * nx + (a.y - b.y) * ny < 0) slide = Math.min(0.45, dt * 5)
        const push = Math.sqrt(gap * gap - slide * slide) - normal
        const x = nx * push - ny * (slide - tangent)
        const y = ny * push + nx * (slide - tangent)
        const spanX = dx + x,
          spanY = dy + y
        if (i === anchor || j === anchor) {
          const fixed = i === anchor ? p : q,
            free = i === anchor ? q : p,
            sign = i === anchor ? -1 : 1
          const tx = fixed.x + spanX * sign,
            ty = fixed.y + spanY * sign
          free.x = clamp(tx, 0.5, 104.5)
          free.y = clamp(ty, 0.5, 67.5)
          if (free.x !== tx)
            free.y = alongLine(
              fixed.y,
              spanY * sign,
              Math.sqrt(Math.max(0, gap * gap - (free.x - fixed.x) ** 2)),
              67.5,
            )
          else if (free.y !== ty)
            free.x = alongLine(
              fixed.x,
              spanX * sign,
              Math.sqrt(Math.max(0, gap * gap - (free.y - fixed.y) ** 2)),
              104.5,
            )
        } else {
          // Bound the pair as a unit so the touchline cannot erase half the correction.
          const w = Math.abs(spanX) * 0.5,
            h = Math.abs(spanY) * 0.5
          const cx = clamp((p.x + q.x) * 0.5, 0.5 + w, 104.5 - w)
          const cy = clamp((p.y + q.y) * 0.5, 0.5 + h, 67.5 - h)
          p.x = clamp(cx + spanX * 0.5, 0.5, 104.5)
          p.y = clamp(cy + spanY * 0.5, 0.5, 67.5)
          q.x = clamp(cx - spanX * 0.5, 0.5, 104.5)
          q.y = clamp(cy - spanY * 0.5, 0.5, 67.5)
        }
        contacts++
      }
    }
    if (contacts < 2) break
  }
}

function pose(
  g: Arcade,
  i: number,
  previous: PitchActor | undefined,
  lag: number,
  dt: number,
  timing: SampleTiming,
): PitchActor {
  const p = g.players[i]
  const prev = previous?.id === p.id ? previous : undefined
  const height = p.heightCm
  let physique = bodies[i]
  if (height && height >= 145 && height <= 220)
    physique = prev?.physique?.height === height ? prev.physique : bodyAt(i, height)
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
    dive: i % 11 === 0 ? p.dive : 0,
  }
  // Sample on the same fractional clock as the runner's position. In particular
  // the recovery should not jump in 50 ms steps on a high refresh display.
  if (g.cut && g.owner === i) actor.cut = cutTouch((g.tick - g.cut.at) * step + timing.offset, g.cut.side)
  if (p.save) {
    const { at, ...target } = p.save
    const time = (g.tick - at) * step + (g.restart ? lag : timing.offset)
    if (time >= -0.34 && time < 0.85) {
      actor.save = { ...target, time }
      actor.dive = diveAt(target, time)
    }
  }
  if (p.slideAt !== undefined) {
    const time = (g.tick - p.slideAt) * step + timing.offset
    if (time >= 0 && time < 1.1) actor.slideTime = time
  }
  if (p.jumpAt !== undefined && actor.slideTime === undefined) {
    const time = (g.tick - p.jumpAt) * step + timing.offset
    if (time >= -0.3 && time < 0.4) actor.jump = { time, height: p.jumpHeight ?? 0.34 }
  }
  // A kick plants the support foot. A header or slide retains momentum.
  if (g.restart || (p.kick === 1 && !actor.jump && actor.slideTime === undefined)) actor.vx = actor.vy = 0
  if (prev && (p.x - prev.x) ** 2 + (p.y - prev.y) ** 2 < 25) {
    // The motor already provides velocity. Move at that speed immediately
    // and ease only the residual from collisions or a corrected network pose.
    // Feeding the previous correction back as velocity causes overshoot.
    const { travel, correction, offset } = timing
    const dx = mix(actor.vx * travel, p.x + offset * actor.vx - prev.x, correction)
    const dy = mix(actor.vy * travel, p.y + offset * actor.vy - prev.y, correction)
    const bound = Math.min(1, (dt * 10.4) / Math.max(1e-6, Math.hypot(dx, dy)))
    actor.x = clamp(prev.x + dx * bound, 0.5, 104.5)
    actor.y = clamp(prev.y + dy * bound, 0.5, 67.5)
    const support =
      actor.slot && !p.recovery && !actor.jump && actor.slideTime === undefined ? prev.strike : undefined
    if (support) brace(actor, support, dt)
  }
  return actor
}

function animate(
  g: Arcade,
  i: number,
  actor: PitchActor,
  previous: PitchActor | undefined,
  lag: number,
  dt: number,
  timing: SampleTiming,
) {
  const p = g.players[i]
  const prev = previous?.id === p.id ? previous : undefined
  if (prev && (p.x - prev.x) ** 2 + (p.y - prev.y) ** 2 < 25) {
    const { correction } = timing
    const support =
      actor.slot && !p.recovery && !actor.jump && actor.slideTime === undefined ? prev.strike : undefined
    const vx = (actor.x - prev.x) / dt
    const vy = (actor.y - prev.y) / dt
    // A network correction can move a boot several centimetres sideways.
    // Filter the body velocity, but integrate every actual metre below.
    actor.vx = mix(prev.vx, vx, timing.velocity)
    actor.vy = mix(prev.vy, vy, timing.velocity)
    const speed = Math.hypot(actor.vx, actor.vy)
    const oldSpeed = Math.hypot(prev.vx, prev.vy)
    // A sideways reconciliation or a keeper's shuffle must not turn the body.
    const facing = support
      ? support.yaw + arc(p.heading - support.yaw) * ease((support.time - 0.025) / 0.14)
      : p.heading
    const turn = clamp(arc(facing - prev.heading) * timing.turn, -13 * dt, 13 * dt)
    actor.heading = prev.heading + turn
    actor.turn = mix(prev.turn, turn / (13 * dt), 1 - Math.exp(-dt * 12))
    actor.acceleration = mix(
      prev.acceleration ?? 0,
      clamp((speed - oldSpeed) / (24 * dt), -1, 1),
      1 - Math.exp(-dt * 10),
    )
    actor.control = mix(prev.control, actor.control, correction)
    if (!actor.save)
      actor.dive = mix(
        prev.dive,
        actor.dive,
        1 - Math.exp(-dt * (Math.abs(actor.dive) > Math.abs(prev.dive) ? 22 : 9)),
      )
    // Integrate the path actually displayed, not the accumulated server stride.
    const along =
      (actor.vx * Math.sin(actor.heading) + actor.vy * Math.cos(actor.heading)) / Math.max(0.01, speed)
    actor.metresPerRadian = strideLength(speed, actor.physique!.height, along)
    actor.stride = prev.stride + (Math.hypot(vx, vy) * dt) / actor.metresPerRadian
  }
  actor.strike = strikeAt(g, i, actor, prev, lag, dt)
  if (actor.strike) actor.kick = ease(1 - Math.abs(actor.strike.time) / 0.1)
  if (
    prev &&
    actor.slot &&
    g.receiver === i &&
    g.owner < 0 &&
    !g.aerial &&
    !actor.strike &&
    !actor.jump &&
    actor.slideTime === undefined
  ) {
    meetPass(g, actor, dt, timing.offset)
    actor.heading = prev.heading + clamp(arc(actor.heading - prev.heading), -13 * dt, 13 * dt)
  }
}

function controlled(a: PitchActor, caught: boolean, age: number, trap?: number): Ball {
  if (a.save?.kind === 'catch' && age < 0.72)
    return tuckedBall(a.save, Math.max(0, a.save.time), a.x, a.y, a.dir)
  const pulse = Math.cos(a.stride + 0.75)
  const contact = Math.abs(pulse)
  const speed = Math.hypot(a.vx, a.vy)
  const moving = clamp(speed / 6)
  const cut = a.cut ?? 0
  const lateral = (0.13 - 0.036 * moving) * pulse * (1 - Math.abs(cut)) + cut * 0.225
  // Keep the receiving touch on the incoming side, then cushion it around the boot.
  const heading = trapHeading(a.heading, trap, Math.max(0, age / step))
  const point = atFoot(a, heading, lateral, touchDistance(speed, pulse, cut))
  point.x = clamp(point.x, 0.08, 104.92)
  point.y = clamp(point.y, 0.08, 67.92)
  const tap = 0.045 * moving * (1 - contact * contact) * (1 - Math.abs(cut))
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
  if (g.owner >= 0) return controlled(actors[g.owner], caught, g.held * step + lag, g.trapAngle)
  if (g.contact === 'parry' && g.flight === 0) return { x: b.x, y: b.y, z: b.z }
  const shooter = actors[g.kicker]
  // A block starts at the collision point. Its outgoing velocity cannot
  // be extrapolated backwards into the body during the last fraction of a tick.
  if (g.contact === 'block' && g.flight === 0) {
    const p = g.players[g.kicker]
    return { x: b.x + shooter.x - p.x, y: b.y + shooter.y - p.y, z: b.z }
  }
  // Resolve the last few centimetres of a contested touch on the visible
  // forehead or extended boot. Rejoin the authoritative trajectory immediately
  // after release, without moving the player or changing the actual ball.
  if (g.flight <= 3 && shooter?.physique && (g.contact === 'header' || g.contact === 'slide')) {
    const head = g.contact === 'header'
    const shape = shooter.physique
    const foot = shape.side || (shape.seed % 2 ? 1 : -1)
    const contact = atFoot(shooter, shooter.heading, head ? 0 : 0.13 * foot, head ? 0.34 : shape.scale * 1.17)
    const z = head ? shape.height / 100 - 0.23 + (shooter.jump?.height ?? 0.34) : 0.035
    const t = Math.max(0, g.flight * step + lag)
    const u = ease(t / 0.13)
    return {
      x: mix(contact.x + b.vx * t, b.x + b.vx * lag, u),
      y: mix(contact.y + b.vy * t, b.y + b.vy * lag, u),
      z: Math.max(0, mix(z + b.vz * t, b.z + b.vz * lag, u)),
    }
  }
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

// The display can lead physics by one tick, enough to clear a whole
// defender. Clip only this unconfirmed segment and leave the actual
// rebound, possession and event timing to stepArcade.
function limitFlight(g: Arcade, actors: PitchActor[], ball: Ball, lead: number) {
  const b = g.ball
  const dx = ball.x - b.x,
    dy = ball.y - b.y
  if (lead <= 0 || dx * b.vx + dy * b.vy <= 0 || Math.min(b.z, ball.z) > 2.65) return
  let safe = lead
  for (let i = 0; i < actors.length; i++) {
    if (i === g.kicker && g.flight < 8) continue
    const p = actors[i]
    const rx = b.x - p.x,
      ry = b.y - p.y
    if (
      Math.abs(rx) > Math.abs(dx) + 1 ||
      Math.abs(ry) > Math.abs(dy) + 1 ||
      p.slideTime !== undefined ||
      p.save
    )
      continue
    const time = p.jump?.time ?? 0
    const lift = p.jump ? p.jump.height * Math.max(0, 1 - (time / (time < 0 ? 0.21 : 0.25)) ** 2) : 0
    const hit = bodyTime(
      rx + p.vx * lead,
      ry + p.vy * lead,
      b.z,
      dx / lead - p.vx,
      dy / lead - p.vy,
      b.vz,
      safe,
      (p.physique?.height ?? 180) / 100,
      lift,
    )
    if (hit < safe) safe = hit
  }
  if (safe < lead) {
    ball.x = b.x + (dx * safe) / lead
    ball.y = b.y + (dy * safe) / lead
    ball.z = mix(b.z, ball.z, safe / lead)
  }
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
    const timing = {
      travel,
      correction,
      offset: next - now,
      turn: 1 - Math.exp(-38 * delta),
      velocity: 1 - Math.exp(-29 * delta),
    }
    display = next
    minute = now + lag
    const age = Math.max(0, (34 - game.restart) * step + lag)
    const actors = game.players.map((_, i) => pose(game, i, last?.actors[i], lag, delta, timing))
    if (last && !game.restart) separatePoses(game, actors, last.actors, delta)
    for (let i = 0; i < actors.length; i++) animate(game, i, actors[i], last?.actors[i], lag, delta, timing)
    const source = game.kicker >= 0 ? game.kicker : game.owner
    const target = game.receiver >= 0 ? game.receiver : game.shooting ? (game.possession ? 0 : 11) : -1
    const previous = game.events.at(-1)
    const caught =
      game.owner >= 0 &&
      game.owner % 11 === 0 &&
      game.held < 15 &&
      (actors[game.owner].save?.kind === 'catch' ||
        (previous?.type === 'save' && previous.player === actors[game.owner].id && !previous.save))
    const saved = caught || (game.contact === 'parry' && game.flight < 10)
    const event: MatchEvent = {
      type: game.restart
        ? 'goal'
        : saved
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
      // Carry the ball into the swing instead of snapping it through the
      // pivot foot at the start of a cross-body pass.
      const swing = actors[game.kicker]?.strike
      if (
        swing &&
        swing.time < 0 &&
        game.kicker % 11 !== 0 &&
        Math.hypot(ball.x - before.x, ball.y - before.y) < 2.2
      ) {
        const approach = delta / (delta - swing.time)
        ball.x = mix(before.x, ball.x, approach)
        ball.y = mix(before.y, ball.y, approach)
      }
      // On a first touch off the chest, ease the last metre down to the
      // instep. Cut this short immediately for a one-touch pass or shot.
      if (
        game.owner >= 0 &&
        !caught &&
        game.held < 5 &&
        before.z > 0.09 &&
        Math.hypot(ball.x - before.x, ball.y - before.y) < 2.1
      )
        ball.z = Math.max(ball.z, before.z - delta * (6.4 + game.held * 1.5))
      const gap = Math.hypot(ball.x - before.x, ball.y - before.y, ball.z - before.z)
      if (gap < 8 && gap > 0.01 && !(caught && !game.held)) {
        const k = Math.min(1, ((game.owner < 0 ? 40 : 22) * delta) / gap)
        ball.x = mix(before.x, ball.x, k)
        ball.y = mix(before.y, ball.y, k)
        ball.z = mix(before.z, ball.z, k)
      }
      if (game.owner < 0 && game.flight > 4) limitFlight(game, actors, ball, timing.offset)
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
      impact: game.restart ? 0 : saved ? 0.3 : 0.68,
      illustration: false,
    }
    last = frame
    tick = game.tick
    restart = game.restart
    return { frame, minute }
  }
}
