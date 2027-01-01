import * as T from 'three'
import type { PitchFrame } from '@/lib/pitch-motion'

// World axes are X down the pitch, Y height, Z across the pitch. Limb points
// are in the pelvis frame, +Z forward. All dimensions are in metres.
const limb = (side: number) => ({
  side,
  hip: new T.Vector3(),
  knee: new T.Vector3(),
  ankle: new T.Vector3(),
  shoulder: new T.Vector3(),
  elbow: new T.Vector3(),
  wrist: new T.Vector3(),
  boot: new T.Quaternion(),
})
export function newPose() {
  return { body: new T.Matrix4(), torso: new T.Matrix4(), head: new T.Matrix4(), limbs: [limb(-1), limb(1)] }
}
export type AthletePose = ReturnType<typeof newPose>
const unit = (n: number) => Math.max(0, Math.min(1, n))
const mix = (a: number, b: number, t: number) => a + (b - a) * t
function ease(n: number) {
  const u = unit(n)
  return u * u * (3 - 2 * u)
}
const arc = (d: number) => Math.atan2(Math.sin(d), Math.cos(d))
const tau = 2 * Math.PI
const strideArc = (p: number) => ((p % tau) + tau) % tau

export { buildSeed } from '@/lib/athlete-profile'

// When the ball crosses directly behind a runner the wrapped angle changes
// sign. Ease the gaze back to the path instead of snapping through 180 degrees.
const followAngle = (theta: number) => {
  const diff = arc(theta)
  return diff * (1 - ease((Math.abs(diff) - 2.18) / 0.962))
}

// From toe-off to the next landing. Each row stores phase, heel position
// along the run, lift, and foot pitch. A fast runner recovers the heel high
// under the hip before straightening the lower leg for the next contact.
const swingKeys = [
  [0, -0.36, 0.06, 0.3],
  [0.13, -0.57, 0.28, 0.94],
  [0.3, -0.5, 0.49, 1.22],
  [0.47, -0.21, 0.43, 1.01],
  [0.67, 0.245, 0.305, 0.46],
  [0.84, 0.455, 0.134, -0.11],
  [1, 0.36, 0.041, -0.09],
]
function swingAt(t: number, c: number) {
  let i = 1
  while (i < swingKeys.length - 1 && swingKeys[i][0] < t) i++
  const a = swingKeys[i - 1],
    b = swingKeys[i]
  const pre = swingKeys[Math.max(0, i - 2)],
    post = swingKeys[Math.min(i + 1, swingKeys.length - 1)]
  const len = b[0] - a[0],
    u = unit((t - a[0]) / len),
    v = 1 - u
  const left = (b[c] - pre[c]) / (b[0] - pre[0])
  const right = (post[c] - a[c]) / (post[0] - a[0])
  return mix(a[c], b[c], ease(u)) + len * u * v * (v * left - u * right)
}

// No integration of wall-clock deltas. The same match time always yields the
// same solution, including a backwards seek, a camera change or slow motion.
export function createPoseSolver() {
  const axis = new T.Vector3(),
    pole = new T.Vector3(),
    temp = new T.Vector3()
  const point = new T.Vector3(),
    scale = new T.Vector3(),
    one = new T.Vector3(1, 1, 1)
  const angles = new T.Euler(0, 0, 0, 'YXZ'),
    rot = new T.Quaternion(),
    upper = new T.Quaternion()
  const inverse = new T.Matrix4()
  // Analytic two-link IK, with an explicit bend plane (patella or elbow).
  function bend(
    start: T.Vector3,
    joint: T.Vector3,
    end: T.Vector3,
    proximal: number,
    distal: number,
    px: number,
    py: number,
    pz: number,
  ) {
    axis.subVectors(end, start)
    const len = axis.length()
    const reach = Math.min(proximal + distal - 0.0002, Math.max(Math.abs(proximal - distal) + 0.001, len))
    if (len < 1e-7) axis.set(0, -1, 0)
    else axis.multiplyScalar(1 / len)
    end.copy(start).addScaledVector(axis, reach)
    const run = (proximal * proximal - distal * distal + reach * reach) / (2 * reach)
    pole.set(px, py, pz)
    pole.addScaledVector(axis, -pole.dot(axis))
    if (pole.lengthSq() < 1e-6) pole.set(1, 0, 0).addScaledVector(axis, -axis.x)
    joint
      .copy(start)
      .addScaledVector(axis, run)
      .addScaledVector(pole.normalize(), Math.sqrt(Math.max(0, proximal * proximal - run * run)))
  }
  return function solve(out: AthletePose, frame: PitchFrame, index: number, time: number, seed: number) {
    const a = frame.actors[index],
      keeper = a.slot === 0
    const speed = Math.hypot(a.vx, a.vy),
      dist = Math.hypot(frame.ball.x - a.x, frame.ball.y - a.y)
    const profile = a.physique
    const size = profile?.scale ?? (keeper ? 1.018 : 0.975)
    const width = profile?.width ?? size
    const powerShift = (a.acceleration ?? 0) * (1 - Math.abs(a.dive))
    const dive = Math.abs(a.dive)
    const guard = keeper ? ease((27 - dist) / 19) * (1 - dive) : 0
    const elapsed = time - frame.event.minute
    const celebration =
      frame.event.type === 'goal' && a.team === frame.event.team && !keeper
        ? ease((elapsed - frame.impact - (frame.active === index ? 0 : 0.09 + (seed % 4) * 0.025)) / 0.16) *
          ease((1 - elapsed) / 0.18)
        : 0
    const move = ease((speed - 0.045) / 2.1) * (1 - dive)
    const sprint = ease((speed - 2.1) / 9.4) * move
    const cycle = a.stride,
      step = Math.sin(cycle),
      breath = Math.sin(time * 4.2 + seed)
    const strike = a.strike,
      foot = strike?.foot ?? 1,
      power = strike?.power ?? 0
    const dt = strike?.time ?? 1
    const prepare = ease((dt + 0.18) / 0.105) * ease(-dt / 0.075)
    const drive = ease((dt + 0.075) / 0.075) * ease((0.066 - dt) / 0.066)
    const follow = ease(dt / 0.066) * ease((0.19 - dt) / 0.124)
    const action = prepare + drive + follow
    const facing = Math.atan2(a.dir, 0),
      look = Math.atan2(frame.ball.x - a.x, frame.ball.y - a.y)
    // A defender closes down square to the carrier before accelerating.
    const cover = keeper
      ? 0
      : (1 - a.control) * (1 - action) * ease((9.6 - dist) / 6.4) * (1 - sprint) * ease(dist / 1.35)
    const pressure = cover * (1 - celebration)
    const base = keeper
      ? facing + 0.56 * followAngle(look - facing) * ease(dist / 6) * (1 - dive)
      : a.heading + followAngle(look - a.heading) * ease(dist / 3.5) * mix(0.72 * (1 - move), 0.78, pressure)
    const yaw = base + arc((strike?.yaw ?? base) - base) * action
    const travel = arc(a.heading - yaw)
    const bank = a.turn * (0.055 * move + 0.24 * sprint) * (1 - action) * (profile?.swing ?? 1)
    const roll = a.dive * a.dir * 1.44
    const hipWave = 0.5 - 0.5 * Math.cos((cycle - 0.108) * 2)
    const rest = 0.958 + 0.005 * breath
    const pelvis =
      mix(rest, 0.932 - 0.039 * sprint + (0.031 + 0.041 * sprint) * hipWave, move) -
      0.056 * pressure -
      0.034 * move * Math.max(0, -powerShift)
    const hop = 0.135 * celebration * Math.max(0, Math.sin((elapsed - frame.impact) * 9))
    const hipHeight = mix(pelvis - 0.142 * guard - 0.024 * Math.abs(bank) + hop, 0.92 - 0.01 * power, action)
    const landing = keeper && elapsed > frame.impact ? Math.sin(Math.PI * dive) * dive : 0
    const height = mix(hipHeight, 0.6 + 0.207 * dive, dive) - 0.46 * landing
    const shift =
      ((0.018 + 0.009 * sprint) * Math.cos(cycle - 0.125) * move +
        0.012 * Math.sin(time * 4 + seed) * (1 - move) -
        0.022 * bank) *
        (1 - action) -
      0.027 * foot * action
    rot.setFromEuler(angles.set(0, yaw, roll))
    point.set(a.x + Math.cos(yaw) * shift, height * size, a.y - Math.sin(yaw) * shift)
    out.body.compose(point, rot, scale.set(width, size, size))
    const lean =
      0.055 +
      0.084 * move +
      0.145 * sprint +
      0.11 * powerShift * move * (1 - action) +
      0.077 * pressure +
      guard * 0.22 -
      0.14 * celebration +
      0.1 * prepare +
      0.042 * drive +
      0.16 * follow +
      0.025 * breath * (1 - move)
    const twist =
      -Math.sin(cycle - 0.23) * (0.083 * move + 0.137 * sprint) * (profile?.swing ?? 1) * (1 - action) +
      (0.17 * a.turn + 0.092 * Math.sin(look - yaw) * pressure) * (1 - action) +
      foot * (-0.42 * prepare + 0.19 * drive + 0.46 * follow)
    const rollTorso =
      -bank + 0.045 * move * Math.cos(cycle) + foot * (0.09 * prepare + 0.28 * drive + 0.06 * follow)
    upper.setFromEuler(angles.set(lean, twist, rollTorso))
    out.torso.compose(point.set(0, 0.02, 0), upper, one).premultiply(out.body)
    const glance =
      (0.235 * a.turn +
        0.105 * Math.sin(time * 4.65 + seed) * ease((dist - 5) / 10) +
        0.115 * Math.sin(cycle * 0.5 + seed) * a.control) *
      (1 - action)
    const attention =
      Math.min(1.12, Math.max(-1.12, followAngle(look - yaw))) * ease(dist / 1.6) * (1 - celebration)
    const up = Math.atan2(1.57 * size - frame.ball.z, Math.max(dist, 3)) * (1 - 0.48 * a.control * move)
    rot.setFromEuler(
      angles.set(
        -0.84 * lean + 0.55 * up - 0.27 * celebration,
        attention - twist + glance,
        -rollTorso * 0.66,
      ),
    )
    // The head grows much less than the rest of the body.
    const skull = profile?.headSize ?? size
    out.head
      .compose(point.set(0, 0.765, 0.026), rot, scale.set(skull / width, skull / size, skull / size))
      .premultiply(out.torso)
    if ((keeper && dive > 0) || strike) inverse.copy(out.body).invert()
    for (const l of out.limbs) {
      const s = l.side,
        phase = strideArc(cycle + (s < 0 ? Math.PI : 0))
      const swing = s * step,
        support = s !== foot
      // Use the distance covered per radian of the foot cycle to move
      // a boot backward as the pelvis travels over the planted foot.
      const perRad = Math.min(0.675, Math.max(0.205, (a.metresPerRadian ?? 0.32) / size))
      const edge = Math.min(1.49, Math.max(0.68, 0.384 / perRad))
      const airborne = phase > edge && phase < tau - edge
      const groundPhase = phase > Math.PI ? phase - tau : phase
      const u = unit((phase - edge) / (tau - 2 * edge))
      const toe = airborne ? 0 : ease((groundPhase / edge - 0.38) / 0.62)
      const land = airborne ? 0 : ease((-groundPhase / edge - 0.4) / 0.6)
      let f = airborne ? swingAt(u, 1) : (-groundPhase * 0.36) / edge
      let lift = airborne ? swingAt(u, 2) : 0.06 * toe + 0.041 * land
      let pitch = airborne ? swingAt(u, 3) : 0.3 * toe - 0.09 * land
      const footSpan = perRad * edge
      f *=
        move *
        mix(
          footSpan / 0.36,
          (0.83 + 0.17 * sprint) * (profile?.swing ?? 1),
          airborne ? Math.sin(Math.PI * u) ** 2 : 0,
        )
      lift *= 1 - 0.35 * pressure
      pitch *= 1 - 0.24 * pressure
      lift *= move * (0.34 + 0.66 * sprint)
      pitch *= move * (0.46 + 0.54 * sprint)
      const contact = a.control * ease((Math.cos(phase + 0.75) - 0.78) / 0.22) * (1 - action)
      let x =
        s * (0.129 + 0.046 * (1 - move) + 0.075 * pressure + guard * 0.155) +
        f * Math.sin(travel) -
        shift / width
      let z = f * Math.cos(travel) + s * 0.055 * (1 - move)
      // Keep the feet on their own side when shuffling or backpedalling.
      if (pressure > 0 || keeper) x = s * Math.max(0.062, s * x)
      z = mix(z, 0.56 / size - 0.299, contact)
      lift = mix(lift, 0.01, contact)
      pitch = mix(pitch, 0.012, contact)
      x = mix(x, (s * 0.145) / width, contact)
      let y = 0.086 + lift - hipHeight + hop
      let angle = s * (0.072 + 0.17 * guard) + Math.sin(travel) * 0.22 * move
      angle += s * (0.125 * contact + 0.104 * pressure)
      if (action > 0) {
        if (support) {
          // Weight passes over the planted boot before the opposite leg follows through.
          const plant = strike!.plant
          point.set(plant.x, 0.086 * size, plant.y).applyMatrix4(inverse)
          x = mix(x, s * Math.max(0.08, Math.min(0.24, s * point.x)), action)
          y = mix(y, point.y, action)
          z = mix(z, Math.max(-0.425, Math.min(0.425, point.z)), action)
          pitch *= 1 - action
          angle = mix(angle, s * 0.116, action)
        } else {
          x = mix(x, s * 0.18, action)
          y =
            y * (1 - action) +
            (-0.624 + 0.28 * power) * prepare +
            (0.124 / size - hipHeight) * drive +
            (-0.66 + 0.36 * power) * follow
          z =
            z * (1 - action) -
            (0.472 + 0.18 * power) * prepare +
            (0.62 / size - 0.315) * drive +
            (0.58 + 0.19 * power) * follow
          // A non-zero boot velocity at impact avoids a stop at contact.
          const h = unit(dt < 0 ? (dt + 0.075) / 0.075 : dt / 0.066)
          z += (dt < 0 ? -0.075 * h * h * (1 - h) : 0.066 * h * (1 - h) * (1 - h)) * (8.8 + 4.3 * power)
          pitch = pitch * (1 - action) + 1.12 * prepare + 0.012 * drive - (0.21 + 0.39 * power) * follow
          angle = mix(angle, s * (0.32 - 0.23 * power), action)
        }
      }
      // A keeper pushes off, trailing both knees as the hips roll.
      l.hip.set(s * 0.101, 0, 0.021 * swing * move * (1 - action))
      const diveToe = mix(y, -0.63 + s * 0.087 * a.dive, dive) + 0.39 * landing
      const lateral = mix(x, s * 0.155, dive)
      l.ankle.set(lateral, diveToe, mix(z, -0.3 - s * 0.17, dive))
      l.boot.setFromEuler(angles.set(pitch + 0.53 * dive, angle, -0.04 * s * sprint))
      bend(l.hip, l.knee, l.ankle, 0.456, 0.452, s * (0.125 + 0.28 * guard), 0, 1)
      l.shoulder.set(s * 0.217, 0.505, 0).applyQuaternion(upper)
      l.shoulder.y += 0.02
      const pump =
        (0.255 * move + 0.408 * sprint) * s * Math.sin(cycle - 0.21) * (1 - action) * (profile?.pump ?? 1)
      const balance = action * (0.63 + 0.46 * power) * (support ? 1 : 0.6)
      const shrug = celebration * (seed % 3 === 0 ? 1 : 0.79)
      const armRoll =
        s *
        (0.118 +
          0.108 * sprint +
          0.407 * guard +
          0.21 * pressure +
          0.28 * Math.max(0, -s * bank) +
          balance +
          1.95 * shrug)
      const swingArm =
        0.17 +
        0.35 * move +
        0.1 * powerShift * move * (1 - action) -
        pump +
        (support ? 1 : -1) * (-0.33 * prepare - 0.29 * drive + 0.26 * follow)
      // Forearms stay bent in a run and unwind into the counter-swing.
      const elbowAngle =
        0.27 +
        0.72 * move +
        0.12 * pressure +
        0.087 * s * Math.cos(cycle - 0.44) * move * (1 - action) +
        0.48 * sprint +
        0.34 * guard -
        0.35 * action * move
      rot.setFromEuler(angles.set(swingArm, twist, armRoll, 'YZX'))
      temp.set(0, -0.31, 0).applyQuaternion(rot)
      l.elbow.copy(l.shoulder).add(temp)
      rot.setFromEuler(
        angles.set(
          swingArm - elbowAngle,
          twist - s * (0.135 + 0.172 * sprint),
          armRoll + 0.074 * Math.sin(cycle - 0.6) * move,
          'YZX',
        ),
      )
      l.wrist.set(0, -0.262, 0).applyQuaternion(rot).add(l.elbow)
      if (keeper) {
        const guardArm = guard * (1 - dive)
        l.wrist.lerp(point.set(s * 0.495, 0.085, 0.345), guardArm)
        if (dive > 0) {
          const reach = ease(dive)
          // Stretch towards a reachable intercept. Once the shot has
          // beaten the keeper, the arms continue past the post instead
          // of following the ball backwards into the net.
          const save = frame.event.type === 'save'
          const sign = Math.sign(a.dive)
          const extend = save ? 0.79 : 1.31
          const forward = save ? 0.28 : 0.375
          point.set(a.x + a.dir * forward, save ? 1.05 : 1.33, a.y + sign * extend).applyMatrix4(inverse)
          point.x += s * 0.106
          point.y -= 0.34 * landing
          point.z += 0.085 * s * sign
          if (save) point.lerp(l.shoulder, 0.245)
          l.wrist.lerp(point, reach)
        }
        if (guardArm > 0 || dive > 0) bend(l.shoulder, l.elbow, l.wrist, 0.31, 0.262, s * 0.75, -0.2, -1)
      }
    }
    return out
  }
}
