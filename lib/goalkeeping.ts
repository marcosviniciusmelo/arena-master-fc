// World-space glove target. Field z is the height of the bottom of the ball,
// while z here is the centre of the ball at the instant of contact.
export type GloveTarget = {
  x: number
  y: number
  z: number
  side: number
  reach: number
  kind: 'attempt' | 'miss' | 'catch' | 'parry'
}
export type KeeperAction = GloveTarget & { at: number }
export type KeeperPose = GloveTarget & { time: number }
const clamp = (n: number) => Math.max(0, Math.min(1, n))
const ease = (n: number) => {
  const t = clamp(n)
  return t * t * (3 - 2 * t)
}
const mix = (a: number, b: number, t: number) => a + (b - a) * t

// Use one phase for the game, the poses and the hands carrying the ball.
// A shot at the face requires a block, not a full horizontal dive.
export function diveAt(save: GloveTarget, time: number) {
  const amplitude =
    clamp((save.reach - 0.18) / 1.06) * (save.z > 1.7 ? 1 - 0.38 * clamp((save.z - 1.7) / 0.95) : 1)
  return save.side * amplitude * ease((time + 0.28) / 0.28) * (1 - ease((time - 0.16) / 0.55))
}

export function tuckedBall(save: GloveTarget, age: number, x: number, y: number, dir: number) {
  const pull = ease(age / 0.245)
  const release = ease((age - 0.46) / 0.26)
  const lean = diveAt(save, age)
  return {
    x: mix(mix(save.x, x + dir * 0.36, pull), x + dir * 0.57, release),
    y: mix(mix(save.y, y + lean * 0.49, pull), y, release),
    z: Math.max(0, mix(mix(save.z - 0.14, 0.99 - 0.68 * Math.abs(lean), pull), 0, release)),
  }
}

type Keeper = { x: number; y: number; skill: number; heightCm?: number; stamina: number }
type Shot = { x: number; y: number; z: number; vx: number; vy: number; vz: number }

// Predict a shot at the plane of the gloves. The same solve at contact is
// authoritative, including when a fast shot would skip the keeper in one step.
export function intercept(k: Keeper, b: Shot, dir: number, flightSeconds: number, anticipation: number) {
  if (b.vx * dir >= -0.001) return
  const x = k.x + dir * 0.32
  const t = (x - b.x) / b.vx
  if (t < 0 || t > 0.38) return
  const y = b.y + t * b.vy
  const z = Math.max(0, b.z + t * b.vz - 4.9 * t * t) + 0.14
  const across = y - k.y
  const reach = Math.abs(across)
  const stature = Math.max(1.55, Math.min(2.12, (k.heightCm ?? 188) / 100))
  // Very close shots only allow a reflex block. For longer flights, a
  // well-read shot gives the keeper time to plant and extend into the dive.
  const ready = ease((flightSeconds + t - 0.075 + 0.045 * k.skill) / 0.34)
  const response = ready * (0.82 + 0.18 * k.stamina)
  const readError = Math.min(0.26, Math.abs(anticipation) * 0.18) * (1.1 - k.skill * 0.36)
  const top = stature * (1.02 + response * (0.24 + 0.14 * k.skill))
  const extension = 0.54 + response * (0.77 + 0.32 * k.skill) - readError
  const radius = Math.min(1.62, extension * (stature / 1.88)) * (1 - 0.39 * clamp((z - 1.62) / 1.05) ** 2)
  const reachable = reach <= radius && z <= top
  const side = reach < 0.12 ? 0 : Math.sign(across)
  const target = {
    x,
    y: k.y + Math.sign(across) * Math.min(radius, reach),
    z: Math.min(z, top),
    side,
    reach: Math.min(reach, radius),
  }
  // High pace, fingertips, a change of level or a rushed reaction can
  // force a parry. No new random draw is made during prediction or playback.
  const speed = Math.hypot(b.vx, b.vy, b.vz - 9.8 * t)
  const strain = reach / Math.max(0.1, radius)
  const pressure = speed + Math.max(0, strain - 0.46) * 11 + Math.abs(z - 1.02) * 2.4 + 5 * (1 - ready)
  const secure = strain < 0.88 && z < top - 0.16 && pressure < 26.4 + 6.6 * k.skill
  return { t, target, reachable, secure, speed }
}
