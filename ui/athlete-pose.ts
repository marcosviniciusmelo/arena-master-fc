import * as T from 'three'
import type { KeeperPose } from '@/lib/goalkeeping'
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

// Resolve a save from its contact time and the actual height of the ball.
// The spring has a short, loaded stance. A low save hits the ground much
// earlier than a jump to the crossbar, even at the same horizontal reach.
function keeperMotion(save: KeeperPose, size: number) {
  const { time, side, reach, z } = save
  const low = 1 - ease((z - 0.2) / 1.05)
  const high = ease((z - 1.17) / 1.14)
  const lateral = ease((reach - 0.17) / 0.88)
  const ready = ease((time + 0.32) / 0.11)
  const spring = ease((time + 0.225) / 0.225)
  const drop = ease(time / (0.23 + 0.12 * high - 0.11 * low))
  const recover = ease((time - 0.29 - 0.05 * high) / 0.5)
  const set = ready * (1 - recover)
  const stroke = spring * (1 - recover)
  const landing = drop * stroke
  const extension = stroke * (1 - drop)
  const crouch = ready * (1 - spring)
  const tilt = Math.min(1.49, Math.atan2(reach, Math.max(0.09, z - 0.89))) * ease(reach / 0.91)
  const roll = side * (tilt * extension + 1.37 * lateral * landing)
  const centerHeight = 0.82 - 0.39 * low + 0.59 * high
  const height = mix(centerHeight, 0.3 + 0.48 * unit((z - 0.23) / 0.93) + 0.66 * high, lateral)
  const contactHip = Math.max(height / size, z / size - 1.065)
  const groundHeight = mix(0.69 - 0.16 * low, 0.31, lateral)
  // Transfer some weight beyond the support foot. Do not stretch the arm
  // to make up for the last few centimetres on a fingertip stop.
  const transfer = Math.max(0, reach - 0.88 * Math.sin(tilt)) * extension + 0.11 * landing * lateral
  const collect = save.kind === 'catch' ? ease((time - 0.46) / 0.21) : ease((time - 0.055) / 0.25)
  const gloves = ease((time + 0.25) / 0.235) * (1 - collect)
  return {
    set,
    stroke,
    landing,
    crouch,
    lateral,
    low,
    high,
    roll,
    contactHip,
    groundHeight,
    transfer,
    gloves,
  }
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
    const save = keeper ? a.save : undefined
    const attempt = save ? keeperMotion(save, size) : undefined
    const dive = attempt ? attempt.stroke : Math.abs(a.dive)
    const guard = keeper ? ease((27 - dist) / 19) * (1 - dive) * (1 - a.control) : 0
    const elapsed = time - frame.event.minute
    const celebration =
      frame.event.type === 'goal' && a.team === frame.event.team && !keeper
        ? ease((elapsed - frame.impact - (frame.active === index ? 0 : 0.09 + (seed % 4) * 0.025)) / 0.16) *
          ease((1 - elapsed) / 0.18)
        : 0
    const move = ease((speed - 0.045) / 1.32) * (1 - dive)
    const jog = ease((speed - 1.25) / 2.45) * move
    const sprint = ease((speed - 3.35) / 5.65) * move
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
    const lob = strike?.lofted ? 1 : 0
    // Blend into the action from the current stride. Keep the same leading
    // leg through the entire movement, even if the run cycle wraps mid-air.
    const lead = profile?.side || (seed % 2 ? 1 : -1)
    const t = a.slideTime ?? 0
    const slide = t > 0 ? ease(t / 0.15) * ease((1.1 - t) / 0.26) : 0
    const glide = slide ? ease((t - 0.14) / 0.47) : 0
    const rise = slide ? ease((t - 0.6) / 0.31) : 0
    const j = a.jump?.time ?? 0
    const jump = a.jump ? ease((j + 0.3) / 0.09) * ease((0.4 - j) / 0.12) : 0
    // Countermovement, ballistic flight, then absorb the landing on bent knees.
    const air = jump ? Math.max(0, 1 - (j / (j < 0 ? 0.21 : 0.25)) ** 2) : 0
    const load = jump ? ease((-j - 0.21) / 0.065) + ease((j - 0.25) / 0.076) : 0
    const nod = jump ? ease((j + 0.09) / 0.16) * ease((0.27 - j) / 0.18) : 0
    const gesture = slide + jump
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
    const yaw = base + arc((strike?.yaw ?? base) - base) * action + arc(a.heading - base) * gesture
    // The pelvis can face the ball while the feet travel sideways or backwards.
    // Resolve the measured velocity in the body's frame, not its facing angle.
    const cos = Math.cos(yaw),
      sin = Math.sin(yaw)
    const lateralSpeed = speed > 0.04 ? (a.vx * cos - a.vy * sin) / speed : 0
    const forwardSpeed = speed > 0.04 ? (a.vx * sin + a.vy * cos) / speed : 1
    const running = move * (1 - action) * (1 - gesture)
    const shuffle = ease((1 - forwardSpeed) / 0.87)
    const sideStep = Math.abs(lateralSpeed) * running
    const brake = Math.max(0, -powerShift) * running
    const cut = Math.abs(a.turn) * running
    const outside = (a.cut ?? 0) * (1 - action) * (1 - gesture)
    const bank =
      a.turn * (0.058 * move + 0.2 * sprint) * (1 - action) * (profile?.swing ?? 1) +
      lateralSpeed * (0.076 + powerShift * 0.1) * running +
      0.09 * outside
    const roll = (attempt?.roll ?? a.dive * 1.44) * a.dir
    const hipWave = 0.5 - 0.5 * Math.cos((cycle - 0.108) * 2)
    const rest = 0.958 + 0.005 * breath
    const pelvis =
      mix(rest, 0.924 - 0.035 * sprint + (0.024 + 0.053 * sprint) * hipWave * (1 - 0.62 * shuffle), move) -
      0.05 * pressure -
      0.04 * shuffle * running -
      0.061 * brake -
      0.025 * cut -
      0.046 * Math.abs(outside)
    const hop = 0.135 * celebration * Math.max(0, Math.sin((elapsed - frame.impact) * 9))
    const hipHeight = mix(pelvis - 0.142 * guard - 0.024 * Math.abs(bank) + hop, 0.92 - 0.01 * power, action)
    const landing = keeper && elapsed > frame.impact ? Math.sin(Math.PI * dive) * dive : 0
    const runningHeight = attempt
      ? mix(hipHeight, 0.765, attempt.set) -
        0.125 * attempt.crouch +
        (attempt.contactHip - 0.765) * attempt.stroke +
        (attempt.groundHeight - attempt.contactHip) * attempt.landing
      : mix(hipHeight, 0.6 + 0.207 * dive, dive) - 0.46 * landing
    const slideHeight = 0.192 - 0.034 * glide + 0.42 * rise
    const jumpHeight = 0.979 - 0.19 * load + (air * (a.jump?.height ?? 0)) / size
    const height = runningHeight * (1 - gesture) + slide * slideHeight + jump * jumpHeight
    const shift =
      ((0.018 + 0.009 * sprint) * Math.cos(cycle - 0.125) * move +
        0.012 * Math.sin(time * 4 + seed) * (1 - move) -
        0.022 * bank) *
        (1 - action) -
      0.027 * foot * action
    rot.setFromEuler(angles.set(0, yaw, roll))
    const sway = shift * (1 - gesture)
    point.set(a.x + cos * sway, height * size, a.y - sin * sway)
    if (attempt && save) {
      point.z += save.side * attempt.transfer
      point.x += a.dir * 0.055 * attempt.stroke
    }
    out.body.compose(point, rot, scale.set(width, size, size))
    let lean =
      0.055 +
      0.028 * move +
      (0.055 * jog + 0.147 * sprint + 0.152 * powerShift * running) * forwardSpeed +
      0.041 * sideStep +
      0.077 * pressure +
      guard * 0.22 -
      0.14 * celebration +
      0.1 * prepare +
      0.042 * drive +
      0.16 * follow +
      0.025 * breath * (1 - move) -
      lob * (0.22 * drive + 0.24 * follow)
    let twist =
      -Math.sin(cycle - 0.23) *
        (0.083 * move + 0.137 * sprint) *
        (profile?.swing ?? 1) *
        (1 - action) *
        forwardSpeed +
      (0.17 * a.turn + 0.092 * Math.sin(look - yaw) * pressure) * (1 - action) +
      foot * (-0.42 * prepare + 0.19 * drive + 0.46 * follow)
    let rollTorso =
      -bank + 0.045 * move * Math.cos(cycle) + foot * (0.09 * prepare + 0.28 * drive + 0.06 * follow)
    if (attempt) {
      const fold = attempt.low * (1 - attempt.lateral)
      lean = mix(lean, 0.33 + 0.13 * attempt.crouch, attempt.set)
      lean = mix(lean, 0.135 + 0.82 * fold + 0.25 * attempt.landing, attempt.stroke)
      twist *= 1 - attempt.set
      rollTorso *= 1 - attempt.set
    } else if (slide) {
      lean = mix(lean, -0.79 - 0.18 * glide + 1.47 * rise, slide)
      twist = mix(twist, lead * (0.36 - 0.16 * glide - 0.46 * rise), slide)
      rollTorso = mix(rollTorso, lead * (0.3 + 0.07 * glide - 0.21 * rise), slide)
    } else if (jump) {
      lean = mix(lean, 0.05 + 0.36 * load - 0.24 * air + 0.52 * nod, jump)
      twist = mix(twist, lead * (0.18 * air - 0.3 * nod), jump)
      rollTorso = mix(rollTorso, 0.07 * lead * (air - 1.45 * nod), jump)
    }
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
        -0.84 * lean + 0.55 * up - 0.27 * celebration + jump * (0.54 * nod - 0.21 * air),
        (attention + glance) * (1 - gesture) - twist,
        -rollTorso * 0.66,
      ),
    )
    // The head grows much less than the rest of the body.
    const skull = profile?.headSize ?? size
    out.head
      .compose(point.set(0, 0.765, 0.026), rot, scale.set(skull / width, skull / size, skull / size))
      .premultiply(out.torso)
    if (attempt || (keeper && dive > 0) || strike) inverse.copy(out.body).invert()
    // Shorter steps and a wider base give the trailing foot room to close on
    // a shuffle. Keep a longer ground contact in a walk than in a sprint.
    const perRad = Math.min(0.74, Math.max(0.1, (a.metresPerRadian ?? 0.32) / size))
    const span = mix(0.296 + 0.075 * jog + 0.02 * sprint, 0.177, Math.abs(lateralSpeed))
    const edge = Math.min(1.72 - 0.47 * jog, span / perRad)
    const footSpan = perRad * edge
    const stance =
      0.13 +
      0.04 * (1 - move) +
      0.142 * sideStep +
      0.034 * pressure +
      0.135 * guard +
      0.029 * brake +
      0.019 * cut
    const forwardSwing = (0.57 + 0.2 * jog + 0.23 * sprint) * (profile?.swing ?? 1)
    const armSwing =
      (0.178 * move + 0.15 * jog + 0.34 * sprint) *
      (profile?.pump ?? 1) *
      (1 - action) *
      (0.15 + 0.85 * forwardSpeed)
    for (const l of out.limbs) {
      const s = l.side,
        phase = strideArc(cycle + (s < 0 ? Math.PI : 0))
      const swing = s * step,
        support = s !== foot
      // Use the distance covered per radian of the foot cycle to move
      // a boot backward as the pelvis travels over the planted foot.
      const airborne = phase > edge && phase < tau - edge
      const groundPhase = phase > Math.PI ? phase - tau : phase
      const u = unit((phase - edge) / (tau - 2 * edge))
      const toe = airborne ? 0 : ease((groundPhase / edge - 0.38) / 0.62)
      const land = airborne ? 0 : ease((-groundPhase / edge - 0.4) / 0.6)
      let f = -groundPhase * perRad
      let lift = 0.06 * toe + 0.041 * land
      let pitch = 0.3 * toe - 0.09 * land
      let swingWeight = 0
      if (airborne) {
        swingWeight = Math.sin(Math.PI * u) ** 2
        const reach = swingAt(u, 1) * mix(footSpan / 0.36, forwardSwing, swingWeight)
        // Low return under the hip on a side step. The high heel recovery
        // of a sprinter would cross the standing leg when backing up.
        f = mix(reach, -footSpan * Math.cos(Math.PI * u), shuffle)
        lift = swingAt(u, 2)
        pitch = swingAt(u, 3)
      }
      f *= move
      // Low, continuous heel clearance in a walk or shuffle. In a run the
      // planted boot rolls up before the heel folds beneath the hamstring.
      if (airborne) {
        const walkLift = mix(0.06, 0.041, ease(u)) + (0.045 + 0.044 * jog) * swingWeight
        const walkPitch = mix(0.3, -0.09, ease(u)) + 0.11 * swingWeight
        const recovery = (0.38 * jog + 0.62 * sprint) * (1 - shuffle)
        lift = mix(walkLift, lift, recovery)
        pitch = mix(walkPitch, pitch, recovery)
      }
      lift *= move * (0.86 + 0.14 * sprint)
      pitch *= move * (0.7 + 0.3 * sprint) * (1 - 0.79 * shuffle)
      const contact =
        a.control * ease((Math.cos(phase + 0.75) - 0.78) / 0.22) * (1 - action) * (1 - Math.abs(outside))
      // Undo the non-uniform pelvis scale so a broad and a slender athlete
      // moving at the same speed both keep the stance foot fixed in world space.
      let x = s * stance + (f * lateralSpeed * size - shift) / width
      let z = f * forwardSpeed + s * 0.055 * (1 - move)
      x = s * Math.max(0.061, s * x)
      z = mix(z, 0.56 / size - 0.299, contact)
      lift = mix(lift, 0.01, contact)
      pitch = mix(pitch, 0.012, contact)
      x = mix(x, (s * 0.145) / width, contact)
      let y = 0.086 + lift - hipHeight + hop
      let angle = s * (0.072 + 0.17 * guard) + lateralSpeed * 0.25 * move
      angle += s * (0.125 * contact + 0.104 * pressure)
      // Brush the ball outwards with the leading boot while the opposite
      // knee flexes under the body's weight.
      if (s * outside > 0) {
        const brush = s * outside
        x = mix(x, (s * 0.195) / width, brush)
        z = mix(z, 0.155 / size, brush)
        y = mix(y, 0.11 / size - hipHeight, brush)
        angle = mix(angle, -s * 0.14, brush)
        pitch = mix(pitch, 0.034, brush)
      }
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
            ((0.124 - 0.023 * lob) / size - hipHeight) * drive +
            (-0.66 + 0.36 * power + 0.09 * lob) * follow
          z =
            z * (1 - action) -
            (0.472 + 0.18 * power) * prepare +
            (0.62 / size - 0.315) * drive +
            (0.58 + 0.19 * power) * follow
          // A non-zero boot velocity at impact avoids a stop at contact.
          const h = unit(dt < 0 ? (dt + 0.075) / 0.075 : dt / 0.066)
          z += (dt < 0 ? -0.075 * h * h * (1 - h) : 0.066 * h * (1 - h) * (1 - h)) * (8.8 + 4.3 * power)
          pitch =
            pitch * (1 - action) +
            1.12 * prepare +
            (0.012 - 0.096 * lob) * drive -
            (0.21 + 0.39 * power + 0.23 * lob) * follow
          angle = mix(angle, s * (0.32 - 0.23 * power), action)
        }
      }
      const leading = s === lead
      if (slide) {
        // Lead heel skims the turf. The other boot folds out, then pulls
        // back underneath the hip so it can support the recovery.
        x = mix(x, s * (leading ? 0.13 : 0.46 - 0.25 * rise), slide)
        y = mix(y, (leading ? 0.113 - 0.027 * rise : 0.104) - slideHeight, slide)
        z = mix(z, leading ? 0.909 - 0.58 * rise : 0.205 - 0.09 * glide - 0.4 * rise, slide)
        pitch = mix(pitch, (leading ? -0.58 + 0.19 * glide : -0.16) * (1 - rise), slide)
        angle = mix(angle, s * (leading ? 0.07 : 1.1 - 0.91 * rise), slide)
      } else if (jump) {
        // A driving knee and a trailing heel keep the jump asymmetric.
        x = mix(x, s * (0.163 + 0.026 * air), jump)
        y = mix(y, 0.086 - 0.979 + 0.19 * load + air * (leading ? 0.32 : 0.19), jump)
        z = mix(z, leading ? 0.118 + 0.17 * air : -0.115 - 0.285 * air, jump)
        pitch = mix(pitch, air * (leading ? 0.48 : 0.77), jump)
        angle = mix(angle, s * 0.14, jump)
      }
      // A keeper pushes off, trailing both knees as the hips roll.
      l.hip.set(s * 0.101, 0, 0.021 * swing * running * forwardSpeed)
      if (attempt && save) {
        const trail = s * save.side * a.dir
        const flight = attempt.stroke
        // Plant wide before pushing off. The trailing leg folds earlier;
        // draw both heels back under the body during the recovery.
        const rise = flight * (0.13 + 0.06 * trail) * attempt.high
        const hang = flight * attempt.lateral
        const dip = 0.086 - height + lift
        const lateral = mix(x, s * (0.165 + 0.11 * (1 - attempt.lateral)), flight)
        const sole = mix(dip, -0.67 + 0.068 * trail, hang) + rise
        const back = (-0.27 - 0.14 * trail) * attempt.lateral - 0.14 * attempt.high
        l.ankle.set(lateral, sole, mix(z, back, flight))
        l.ankle.applyMatrix4(out.body)
        l.ankle.y = Math.max(
          l.ankle.y,
          0.086 * size + 0.065 * flight * (attempt.lateral + 0.11 * attempt.high),
        )
        l.ankle.applyMatrix4(inverse)
        pitch = mix(pitch, (0.43 + 0.11 * trail) * attempt.lateral + 0.13 * attempt.high, flight)
      } else {
        const diveToe = mix(y, -0.63 + s * 0.087 * a.dive, dive) + 0.39 * landing
        const lateral = mix(x, s * 0.155, dive)
        l.ankle.set(lateral, diveToe, mix(z, -0.3 - s * 0.17, dive))
        pitch += 0.53 * dive
      }
      l.boot.setFromEuler(angles.set(pitch, angle, -0.04 * s * sprint * swingWeight * (1 - gesture)))
      // The knee bend plane turns upward as the tackle goes horizontal.
      const low = slide * (1 - rise)
      bend(
        l.hip,
        l.knee,
        l.ankle,
        0.456,
        0.452,
        s * (0.125 + 0.28 * guard + 0.23 * sideStep) + 0.12 * bank + (attempt ? Math.sin(roll) * 0.56 : 0),
        low,
        1 - 0.75 * low,
      )
      l.shoulder.set(s * 0.217, 0.505, 0).applyQuaternion(upper)
      l.shoulder.y += 0.02
      const pump = armSwing * s * Math.sin(cycle - 0.21)
      const balance = action * (0.63 + 0.46 * power) * (support ? 1 : 0.6)
      const shrug = celebration * (seed % 3 === 0 ? 1 : 0.79)
      let armRoll =
        s *
        (0.118 +
          0.108 * sprint +
          0.407 * guard +
          0.21 * pressure +
          0.26 * sideStep +
          0.11 * Math.sin(cycle - 0.39) * lateralSpeed * running +
          0.17 * brake +
          0.13 * cut +
          0.35 * Math.max(0, -s * bank) +
          balance +
          1.95 * shrug)
      let swingArm =
        0.17 +
        0.14 * move +
        0.21 * jog +
        0.1 * powerShift * running -
        pump +
        (support ? 1 : -1) * (-0.33 * prepare - 0.29 * drive + 0.26 * follow)
      // Forearms stay bent in a run and unwind into the counter-swing.
      let elbowAngle =
        0.27 +
        0.27 * move +
        0.45 * jog +
        0.12 * pressure +
        0.087 * s * Math.cos(cycle - 0.44) * move * (1 - action) +
        0.48 * sprint +
        0.34 * guard -
        0.35 * action * move
      if (jump) {
        // Sweep the arms from behind the hips into a counter-swing as the
        // forehead moves through the ball, before bringing them in to land.
        armRoll = mix(armRoll, s * (0.32 + 0.91 * air - 0.29 * nod), jump)
        swingArm = mix(swingArm, 0.12 + (leading ? 0.32 : -0.17) * air + 0.36 * nod - 2.2 * j * load, jump)
        elbowAngle = mix(elbowAngle, 0.6 + 0.56 * air, jump)
      }
      rot.setFromEuler(angles.set(swingArm, twist, armRoll, 'YZX'))
      temp.set(0, -0.31, 0).applyQuaternion(rot)
      l.elbow.copy(l.shoulder).add(temp)
      rot.setFromEuler(
        angles.set(
          swingArm - elbowAngle,
          twist - s * (0.135 + 0.172 * sprint),
          armRoll + 0.074 * Math.sin(cycle - 0.6) * move * (1 - gesture),
          'YZX',
        ),
      )
      l.wrist.set(0, -0.262, 0).applyQuaternion(rot).add(l.elbow)
      if (slide) {
        // Brace with the trailing arm and sweep the free arm forward to rise.
        if (leading) point.set(s * 0.59, 0.62 - 0.23 * glide - 0.16 * rise, 0.15 - 0.1 * glide + 0.48 * rise)
        else point.set(s * (0.57 - 0.22 * rise), 0.154 - slideHeight, -0.67 - 0.12 * glide + 0.8 * rise)
        l.wrist.lerp(point, slide)
        temp.subVectors(l.elbow, l.shoulder).lerp(point.set(s * 0.2, -0.04, -0.26), slide)
        bend(l.shoulder, l.elbow, l.wrist, 0.31, 0.262, temp.x, temp.y, temp.z)
      }
      if (keeper) {
        const guardArm = guard * (1 - dive)
        l.wrist.lerp(point.set(s * 0.495, 0.085, 0.345), guardArm)
        if (attempt && save) {
          const grip = attempt.gloves
          const held = save.kind === 'catch' && save.time >= 0
          const target = held ? frame.ball : save
          const highArm = a.dir * save.side * s > 0
          const deflect = save.kind === 'parry' || save.kind === 'miss' ? ease(save.time / 0.115) : 0
          const primary = save.z > 1.18 ? highArm : !highArm
          // Solve to the glove centre, then back out the extra hand length.
          // This keeps a catch between two palms without lengthening either arm.
          const hold = primary ? 1 : 1 - 0.56 * attempt.lateral * deflect
          point
            .set(
              target.x + a.dir * (-0.055 + deflect * 0.145),
              target.z + (held ? 0.14 : 0),
              target.y - s * a.dir * 0.123,
            )
            .applyMatrix4(inverse)
          l.wrist.lerp(point, grip * hold)
          l.wrist.applyMatrix4(out.body)
          l.wrist.y = Math.max(l.wrist.y, 0.22 - 0.1 * grip)
          l.wrist.applyMatrix4(inverse)
          const palm = 0.11 * grip
          bend(l.shoulder, l.elbow, l.wrist, 0.31, 0.262 + palm, s * 0.75 + Math.sin(roll) * 0.9, -0.22, -1)
          l.wrist.lerp(l.elbow, palm / (0.262 + palm))
        } else if (dive > 0) {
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
        if (!attempt && (guardArm > 0 || dive > 0))
          bend(l.shoulder, l.elbow, l.wrist, 0.31, 0.262, s * 0.75, -0.2, -1)
      }
    }
    return out
  }
}
