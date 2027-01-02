import type { Arcade, Side } from '@/lib/arcade'
import { separatePoses } from '@/lib/arcade-motion'
import { strideLength } from '@/lib/locomotion'
import { keepers, uniforms, type Kit } from './footballer'

type Ink = CanvasRenderingContext2D
type Point = { x: number; y: number }
type Screen = Point & { s: number }
type Project = (x: number, y: number, z?: number) => Screen
type Runner = Arcade['players'][number]
const tau = Math.PI * 2
const lime = '#c1ff3d'
const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n))
const blend = (a: number, b: number, t: number) => a + (b - a) * t

function segment(c: Ink, a: Point, b: Point, color: string, width: number) {
  c.strokeStyle = color
  c.lineWidth = width
  c.beginPath()
  c.moveTo(a.x, a.y)
  c.lineTo(b.x, b.y)
  c.stroke()
}

function spot(c: Ink, x: number, y: number, w: number, h: number, color: string) {
  c.fillStyle = color
  c.beginPath()
  c.ellipse(x, y, w, h, 0, 0, tau)
  c.fill()
}

function shape(c: Ink, color: string, ...points: Point[]) {
  c.fillStyle = color
  c.beginPath()
  for (const p of points) c.lineTo(p.x, p.y)
  c.closePath()
  c.fill()
}

// Small reusable tiles. No network or image decoding in the render loop.
function stadium(c: Ink) {
  function tile(w: number, h: number, draw: (p: Ink) => void) {
    const canvas = document.createElement('canvas')
    canvas.width = w
    canvas.height = h
    draw(canvas.getContext('2d')!)
    return canvas
  }
  let seed = 737
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
  const grass = tile(192, 192, (p) => {
    for (let i = 0; i < 5100; i++) {
      p.fillStyle = i % 2 ? '#d3ffba15' : '#00162c15'
      p.fillRect(random() * 192, random() * 192, random() * 2.6 + 0.5, random() * 1.2 + 0.5)
    }
  })
  const crowd = tile(256, 96, (p) => {
    p.fillStyle = '#101a30'
    p.fillRect(0, 0, 256, 96)
    const colors = ['#385273', '#1d2e4e', '#a8cbdd', '#19b3df', '#ee6c5c', '#ddd6bd', '#46698a']
    for (let y = 0; y < 96; y += 8) {
      p.fillStyle = '#070e1c'
      p.fillRect(0, y + 6, 256, 2)
      for (let x = 0; x < 244; x += 6) {
        p.globalAlpha = 0.1 + random() * 0.32
        p.fillStyle = colors[Math.floor(random() * colors.length)]
        p.fillRect(x, y + random() * 2, 5, 5)
        p.fillStyle = '#dfefff'
        p.fillRect(x + 1, y, 2, 1.4)
      }
    }
  })
  const board = tile(690, 48, (p) => {
    p.fillStyle = '#0a1732'
    p.fillRect(0, 0, 690, 48)
    p.fillStyle = lime
    p.fillRect(0, 0, 174, 48)
    p.font = 'italic 900 32px Arial, sans-serif'
    p.fillStyle = '#102033'
    p.fillText('ARENA', 28, 35)
    p.fillStyle = '#f5faf2'
    p.font = 'italic 800 24px Arial, sans-serif'
    p.fillText('MASTER FC', 186, 33)
    for (let i = 0; i < 12; i++) {
      p.fillStyle = i > 7 ? lime : '#2963b0'
      const x = 348 + i * 28
      shape(p, p.fillStyle, { x, y: 48 }, { x: x + 16, y: 0 }, { x: x + 28, y: 0 }, { x: x + 12, y: 48 })
    }
    p.fillStyle = '#ffffff66'
    p.fillRect(0, 0, 690, 3)
  })
  return { grass: c.createPattern(grass, 'repeat')!, crowd: c.createPattern(crowd, 'repeat')!, board }
}

function pitch(c: Ink, P: Project, w: number, h: number, art: ReturnType<typeof stadium>) {
  const center = P(52.5, 34)
  const far = P(-5, -5),
    farRight = P(110, -5),
    near = P(110, 73),
    nearLeft = P(-5, 73)
  // The projected pitch is a trapezoid. Both ends of each touchline must
  // cover the viewport, with a small margin for subpixel camera movement.
  const covers =
    far.y < -2 && near.y > h + 2 && Math.max(far.x, nearLeft.x) < -2 && Math.min(farRight.x, near.x) > w + 2
  if (!covers) {
    c.fillStyle = art.crowd
    c.save()
    c.translate(Math.floor(center.x * 0.94) % 256, Math.floor(center.y * 0.9) % 96)
    c.fillRect(-256, -96, w + 512, h + 192)
    c.restore()
    c.save()
    c.beginPath()
    for (const p of [far, farRight, near, nearLeft]) c.lineTo(p.x, p.y)
    c.closePath()
    c.clip()
  }
  const turf = c.createLinearGradient(0, far.y, 0, near.y)
  turf.addColorStop(0, '#104539')
  turf.addColorStop(0.16, '#187545')
  turf.addColorStop(0.47, '#16834c')
  turf.addColorStop(0.76, '#167745')
  turf.addColorStop(1, '#104337')
  c.fillStyle = turf
  c.fillRect(0, 0, w, h)
  for (let stripe = -1; stripe < 14; stripe += 2) {
    const left = stripe * 7.5
    const right = left + 7.5
    shape(c, '#b7fa9b1a', P(left, -5), P(right, -5), P(right, 73), P(left, 73))
  }
  for (let y = 0; y < 68; y += 17) {
    const top = P(0, y).y
    c.fillStyle = '#d1ff9c09'
    c.fillRect(0, top, w, P(0, y + 8.5).y - top)
  }
  c.save()
  c.translate(Math.round(center.x) % 192, Math.round(center.y) % 192)
  c.fillStyle = art.grass
  c.fillRect(-192, -192, w + 384, h + 384)
  c.restore()
  if (!covers) c.restore()

  // Project stadium ribbons along all four boundaries, including the goal ends.
  function ads(a: Screen, b: Screen) {
    const height = a.s * 1.74
    // Include the rotated ribbon, its shadow and the overlap at tile seams.
    const pad = height * 1.04 + 2
    if (
      Math.max(a.x, b.x) < -pad ||
      Math.min(a.x, b.x) > w + pad ||
      Math.max(a.y, b.y) < -pad ||
      Math.min(a.y, b.y) > h + pad
    )
      return
    const length = Math.hypot(b.y - a.y, b.x - a.x)
    const count = Math.max(1, Math.round(length / height / 14))
    c.save()
    c.translate(a.x, a.y)
    c.rotate(Math.atan2(b.y - a.y, b.x - a.x))
    c.fillStyle = '#020e20ac'
    c.fillRect(0, -height * 0.76, length, height * 1.8)
    const halfW = (Math.abs(b.x - a.x) / count + height) * 0.5 + 2
    const halfH = (Math.abs(b.y - a.y) / count + height) * 0.5 + 2
    for (let i = 0; i < count; i++) {
      const t = (i + 0.5) / count
      const x = blend(a.x, b.x, t),
        y = blend(a.y, b.y, t)
      if (x < -halfW || x > w + halfW || y < -halfH || y > h + halfH) continue
      c.drawImage(art.board, (i * length) / count, -height / 2, length / count + 0.6, height)
    }
    c.restore()
  }
  ads(far, farRight)
  ads(nearLeft, near)
  ads(nearLeft, far)
  ads(farRight, near)

  c.lineWidth = clamp(center.s * 0.13, 1, 2.8)
  c.strokeStyle = '#f4ffe3ce'
  c.beginPath()
  function trace(...points: Screen[]) {
    c.moveTo(points[0].x, points[0].y)
    for (let i = 1; i < points.length; i++) c.lineTo(points[i].x, points[i].y)
  }
  function arc(x: number, y: number, r: number, start: number, end: number) {
    const count = Math.ceil((end - start) * 10)
    for (let i = 0; i <= count; i++) {
      const a = blend(start, end, i / count)
      const p = P(x + r * Math.cos(a), y + r * Math.sin(a))
      if (i === 0) c.moveTo(p.x, p.y)
      else c.lineTo(p.x, p.y)
    }
  }
  trace(P(0, 0), P(105, 0), P(105, 68), P(0, 68), P(0, 0))
  trace(P(52.5, 0), P(52.5, 68))
  arc(52.5, 34, 9.15, 0, tau)
  for (const x of [0, 105]) {
    const dir = x ? -1 : 1
    for (const [d, r] of [
      [16.5, 20.16],
      [5.5, 9.16],
    ]) {
      const edge = x + d * dir
      trace(P(x, 34 - r), P(edge, 34 - r), P(edge, 34 + r), P(x, 34 + r))
    }
    const angle = x ? Math.PI : 0
    const cut = Math.acos(5.5 / 9.15)
    arc(x + dir * 11, 34, 9.15, angle - cut, angle + cut)
    arc(x, 0, 1, x ? tau / 4 : 0, x ? tau / 2 : tau / 4)
    arc(x, 68, 1, x ? tau / 2 : -tau / 4, x ? (3 * tau) / 4 : 0)
  }
  c.stroke()
  for (const x of [11, 52.5, 94]) {
    const p = P(x, 34)
    spot(c, p.x, p.y, p.s * 0.21, p.s * 0.16, '#f4ffea')
  }
  for (const x of [0, 105])
    for (const y of [0, 68]) {
      const p = P(x, y, 1.6)
      segment(c, P(x, y), p, '#fff', 1.35)
      shape(c, '#ff8b35', p, P(x - 0.78, y, 1.3), P(x, y, 1.02))
    }
}

function goal(c: Ink, P: Project, x: number) {
  const dir = x ? 1 : -1
  const inner = x + dir * 2.2
  const p = (y: number, z: number) => P(x, y, z)
  const rear = (y: number, z: number) => P(inner, y, z)
  const top = 30.34,
    bottom = 37.66,
    height = 2.9
  const postWidth = clamp(p(34, 0).s * 0.25, 2.6, 5)
  const cord = (a: Point, b: Point) => {
    c.moveTo(a.x, a.y)
    c.lineTo(b.x, b.y)
  }
  shape(c, '#10233370', p(top, 0), p(bottom, 0), rear(bottom + 1.8, 0), rear(top + 1.8, 0))
  shape(c, '#dbfdff33', p(top, height), p(bottom, height), rear(bottom, height), rear(top, height))
  // Draw the net as a single mesh rather than stroking every cord separately.
  c.strokeStyle = '#f4fff68a'
  c.lineWidth = 0.8
  c.beginPath()
  for (let i = 0; i <= 14; i++) {
    const y = blend(top, bottom, i / 14)
    cord(rear(y, 0), rear(y, height))
    cord(p(y, height), rear(y, height))
  }
  for (let i = 0; i <= 6; i++) {
    const z = (height * i) / 6
    cord(rear(top, z), rear(bottom, z))
    for (const y of [top, bottom]) cord(p(y, z), rear(y, z))
  }
  for (let i = 0; i <= 4; i++) {
    const xx = blend(x, inner, i / 4)
    cord(P(xx, top, height), P(xx, bottom, height))
    for (const y of [top, bottom]) cord(P(xx, y, 0), P(xx, y, height))
  }
  c.stroke()
  for (const color of ['#1233419c', '#ffffff']) {
    const sw = postWidth + (color === '#ffffff' ? 0 : 2)
    for (const y of [top, bottom]) segment(c, p(y, 0), p(y, height), color, sw)
    segment(c, p(top, height), p(bottom, height), color, sw)
  }
}

// Stylized figures, with no dependency on photos or the player identity.
const skin = ['#c88a64', '#fac598', '#8a513f', '#efac7c', '#714737', '#cb875c']
const hair = ['#28191c', '#4c302a', '#291d22', '#d4a363', '#1c1620']
type Pose = Point & {
  heading: number
  stride: number
  kick: number
  dive: number
  vx: number
  vy: number
  trailX: number
  trailY: number
}
function ease(t: number) {
  const x = clamp(t, 0, 1)
  return x * x * (3 - 2 * x)
}
// Keep the save on the same clock as the smoothed ball. The contact
// point is absolute on the pitch, even when the away view reverses play.
function keeperMotion(
  r: Runner,
  tick: number,
  mirror: number,
  ball: Point & { z: number },
  project: Project,
  kick: number,
) {
  const save = r.save
  const time = save ? (tick - save.at) * 0.05 : 1
  const ready = (1 - kick) * ease((28 - Math.hypot(ball.x - r.x, ball.y - r.y)) / 17)
  const plant = ease((time + 0.32) / 0.1) * ease((-0.06 - time) / 0.16)
  const dive = ease((time + 0.26) / 0.26) * ease((0.84 - time) / 0.48)
  const high = ease(((save?.z ?? 1) - 1.64) / 0.84)
  const low = ease((1.32 - (save?.z ?? 1)) / 1.05)
  const lateral = ease((save?.reach ?? 0) / 1.56)
  const down = ease((time + 0.01) / 0.38)
  const roll = dive * lateral * (0.48 + 0.41 * low - 0.18 * high + down * (0.46 - 0.4 * low + 0.18 * high))
  const axis = mirror * (save?.side ?? 0) * roll
  const hop = high * 0.55 * Math.max(0, 1 - (time / (time < 0 ? 0.24 : 0.33)) ** 2)
  const sink = 0.13 * ready * (1 - dive) + 0.18 * plant + dive * (0.38 * low + 0.18 * down) * (1 - roll)
  const caught = save?.kind === 'catch'
  const hands = ease((time + 0.21) / 0.21) * ease(caught ? (0.72 - time) / 0.26 : (0.38 - time) / 0.29)
  // In this view the ball centre sits 0.33 m above the physics point.
  // The 3D contact coordinate already includes its 0.14 m visual radius.
  const grip = caught ? ease(time / 0.075) : 0
  const follow = save?.kind === 'parry' ? ease(time / 0.13) : 0
  const target =
    save && hands > 0
      ? project(
          blend(save.x, ball.x, grip),
          blend(save.y, ball.y, grip) + 0.12 * save.side * follow,
          blend(save.z + 0.19, ball.z + 0.33, grip) + 0.13 * high * follow,
        )
      : undefined
  return { ready, dive, roll, axis, hop, sink, hands, target, caught }
}

function player(
  c: Ink,
  p: Screen,
  a: Pose,
  r: Runner,
  index: number,
  mirrored: boolean,
  kit: Kit,
  tick: number,
  lob: boolean,
  ball: Point & { z: number },
  project: Project,
) {
  const tone = skin[index % skin.length]
  const s = clamp(p.s * 1.06, 9.5, 21)
  const direction = a.heading + (mirrored ? Math.PI : 0)
  const fx = Math.sin(direction),
    fy = Math.cos(direction)
  // A defender can face the ball while shuffling or backing up. Resolve
  // velocity in the same local axes used by joint(), including the away view.
  const pace = Math.hypot(a.vx, a.vy)
  const sign = mirrored ? -1 : 1
  const inverse = sign / Math.max(0.01, pace)
  const forward = (fx * a.vx + fy * a.vy) * inverse
  const across = (fy * a.vx - fx * a.vy) * inverse
  const speed = ease(pace / 8)
  const moving = ease(pace / 1.5)
  const effort = moving * (0.28 + 0.72 * speed)
  // Use the same interpolated match clock as the ball. The leading foot
  // retracts first, leaving time to plant it and push the body upright.
  let slide = 0,
    extend = 0,
    air = 0,
    bend = 0,
    nod = 0
  if (r.slideAt != null) {
    const t = tick - r.slideAt
    slide = ease(t / 4) * ease((22 - t) / 7)
    extend = ease(t / 3) * ease((17 - t) / 5)
  } else if (r.jumpAt != null) {
    const t = tick - r.jumpAt
    // Compress at take-off and on landing, leading with the chest at contact.
    air = Math.max(0, 1 - (t / (t < 0 ? 4.5 : 5.5)) ** 2)
    bend = ease((t + 6) / 1.5) * ease((-3 - t) / 1.5) + ease((t - 4) / 1.5) * ease((8 - t) / 2.5)
    nod = ease((t + 2) / 2.5) * ease((4 - t) / 3.5)
  }
  const run = 1 - Math.max(slide, extend, air, bend)
  const kick = a.kick * run
  const guard = index % 11 === 0 ? keeperMotion(r, tick, sign, ball, project, kick) : undefined
  const dive = r.save ? 0 : sign * a.dive
  const ready = guard?.ready ?? 0
  const crouch = guard?.sink ?? 0
  const roll = guard?.roll ?? 0
  const rise = air * (r.jumpHeight ?? 0.38) + (guard?.hop ?? 0)
  const bob = 0.17 * Math.abs(dive) + rise
  const gait = run * (1 - kick) * (1 - Math.abs(dive)) * (1 - (guard?.dive ?? 0))
  const phase = Math.sin(a.stride)
  const swing = Math.cos(a.stride)
  // The supporting foot travels opposite the hips. Match the centre of its
  // stroke to the metres per radian used in the simulation.
  const step = gait * moving * strideLength(pace, r.heightCm ?? 180, forward) * clamp(p.s / s, 0.76, 1.08)
  const stepF = step * phase * (1 + 0.15 * phase * phase) * forward
  const stepL = clamp(step * across, -0.26, 0.26) * phase
  const shuffle = Math.abs(across) * moving * gait
  const pump = effort * gait * phase * forward

  // Two velocity filters produce a continuous hint of acceleration even
  // between 20 Hz snapshots. An outside arm opens for balance on a cut.
  const ax = sign * (a.vx - a.trailX)
  const ay = sign * (a.vy - a.trailY)
  const drive = gait * clamp((ax * fx + ay * fy) * 0.51, -1, 1)
  const bank = gait * clamp((ax * fy - ay * fx) * 0.51, -1, 1)
  const brake = Math.max(0, -drive)
  const lean =
    ready * 0.1 +
    crouch * 0.31 +
    (0.2 * forward * speed + 0.042 * moving) * gait +
    0.14 * drive -
    (lob ? 0.24 : 0.1) * kick
  const weight = 0.16 * bank + 0.13 * across * effort * gait - 0.036 * swing * effort * gait
  const breath = moving < 1 ? 0.014 * Math.sin(tick * 0.115 + index * 1.9) * (1 - moving) : 0
  const bounce = gait * (breath + effort * (0.093 * phase * phase - 0.032))
  const drop = crouch + 0.76 * slide + 0.18 * bend + 0.1 * brake + 0.075 * shuffle - bounce
  const tilt = -0.83 * slide - 0.18 * air + 0.47 * nod + 0.2 * bend
  const stature = clamp((r.heightCm ?? 182) / 182, 0.93, 1.08)
  function joint(f: number, l: number, h: number) {
    // Roll about the hips so the legs trail the hands during a dive.
    const x = f * fx + l * fy + fx * (h - 0.84) * roll * 0.5
    const y = f * fy - l * fx + dive * h * 0.81 + (guard?.axis ?? 0) * (h - 0.77)
    return {
      x: p.x + x * s,
      y: p.y + (0.58 * y - h * stature * (1 - Math.abs(dive) * 0.48 - roll * 0.8) - bob) * s,
    }
  }
  function torso(f: number, l: number, h: number) {
    const up = h - 1
    return joint(
      f + tilt * up - l * pump * 0.23,
      l + weight * up,
      h - drop - slide * up * 0.48 - l * bank * 0.17,
    )
  }
  const pelvis = torso(0, 0, 1.02),
    shoulder = torso(lean, 0, 1.71)
  const leg = (side: number) => {
    const lead = side > 0
    const reach = lead ? kick * 0.91 : 0
    const travel = side * (stepF + (1 - moving) * 0.18 * gait)
    const lift =
      gait * effort * (0.49 - 0.21 * shuffle) * ease((swing * side + speed * 0.24) / (1 + speed * 0.24))
    const stretched = lead ? extend : 0
    const folded = slide * (1 - stretched)
    const tuck = 0.22 * bend + air * (lead ? 0.24 : -0.22)
    const kneeF =
      0.12 +
      0.45 * crouch +
      0.48 * travel +
      lift * 0.28 +
      0.11 * brake +
      0.06 * shuffle +
      reach * 0.27 +
      0.38 * stretched +
      0.27 * folded +
      tuck
    const kneeDrop =
      0.55 * crouch + 0.38 * stretched + 0.09 * folded + 0.08 * bend + 0.05 * brake + 0.04 * shuffle
    const kneeH = 0.56 + 0.18 * lift + 0.23 * reach - kneeDrop + (lead ? 0.2 * air : 0)
    const bootF =
      -roll * (lead ? 0.24 : 0.53) +
      travel -
      0.42 * lift * forward +
      reach +
      1.01 * stretched +
      0.19 * folded -
      air * (lead ? 0.02 : 0.47)
    const bootH =
      roll * (lead ? 0.27 : 0.14) + lift + (lob ? 0.79 : 0.59) * reach + (lead ? 0.35 : 0.15) * air
    const spread = (0.17 + 0.15 * ready + 0.26 * folded + 0.17 * shuffle + 0.06 * brake + stepL) * side
    const kneeL = 0.53 * spread + 0.08 * side + weight * 0.2
    const hip = torso(0, 0.155 * side, 1)
    const knee = joint(kneeF, kneeL, kneeH)
    const ankle = joint(bootF, spread, 0.1 + bootH)
    const toe = joint(
      bootF + 0.16,
      spread + 0.058 * shuffle * side,
      0.055 + bootH + 0.12 * (reach + stretched) - 0.14 * lift,
    )
    segment(c, knee, ankle, '#132038', s * 0.245)
    segment(c, knee, ankle, kit.socks, s * 0.185)
    segment(c, hip, knee, tone, s * 0.268)
    segment(
      c,
      hip,
      joint(kneeF * 0.5, (0.155 * side + kneeL) * 0.5, (1 - drop + kneeH) * 0.5),
      kit.shorts,
      s * 0.34,
    )
    segment(c, ankle, toe, index % 3 ? '#10152a' : '#fff5dc', s * 0.19)
  }
  const arm = (side: number) => {
    const top = torso(lean, 0.31 * side, 1.7)
    const brace = side < 0
    const balance = -air * side
    const open = 0.15 * shuffle + 0.12 * brake + 0.21 * Math.max(0, -bank * side)
    const armDrive = pump * side
    const armHeight = effort * gait + speed * run * Math.abs(dive)
    const counter = shuffle * phase * across * side
    const elbow = joint(
      lean -
        0.14 -
        0.29 * armDrive -
        0.08 * counter +
        slide * (brace ? -0.57 : -0.18) +
        nod * 0.2 +
        0.24 * balance,
      (0.45 + open + 0.25 * air) * side + 0.42 * weight,
      1.39 +
        0.14 * armHeight -
        0.05 * armDrive +
        0.055 * counter +
        0.25 * kick -
        drop -
        slide * (brace ? 0.22 : 0) +
        0.3 * air,
    )
    const wristH =
      1.14 +
      0.39 * armHeight -
      0.22 * armDrive +
      open * 0.48 +
      0.11 * counter +
      0.22 * kick +
      0.66 * Math.abs(dive)
    const wrist = joint(
      lean +
        0.1 -
        0.49 * armDrive -
        0.17 * counter +
        slide * (brace ? -0.97 : -0.05) +
        0.17 * nod +
        0.46 * balance,
      (0.48 + 1.44 * open + 0.23 * kick + 0.39 * air) * side + 0.32 * weight,
      wristH - drop + 0.68 * air + slide * (brace ? -0.28 : 0.29),
    )
    if (guard) {
      const target = guard.target
      const position = joint(lean + 0.41, (0.49 + 0.08 * shuffle) * side, 1.17 - drop)
      const guardWeight = ready * (1 - guard.dive)
      wrist.x = blend(wrist.x, position.x, guardWeight)
      wrist.y = blend(wrist.y, position.y, guardWeight)
      if (target) {
        const radius = clamp(target.s * 0.43, 4.8, 8.6)
        // Close both palms on a catch. On a parry the trailing arm
        // stays behind to cushion the landing.
        const near = side !== back
        const leading = r.save?.side ? side === -back * r.save.side * sign : near
        const reach = guard.hands * (guard.caught || leading ? 1 : 0.59)
        wrist.x = blend(wrist.x, target.x + (near ? 1 : -1) * fx * radius * 0.88, reach)
        wrist.y = blend(wrist.y, target.y + (near ? 1 : -1) * radius * 0.55, reach)
      }
      const elbowWeight = Math.max(guardWeight, guard.hands)
      elbow.x = blend(elbow.x, blend(top.x, wrist.x, 0.5) - fx * s * 0.14 * (1 - guard.hands), elbowWeight)
      elbow.y = blend(elbow.y, blend(top.y, wrist.y, 0.5) + s * (0.17 - 0.15 * guard.hands), elbowWeight)
    }
    segment(c, elbow, wrist, tone, s * 0.172)
    segment(c, top, elbow, '#132038', s * 0.26)
    segment(c, top, elbow, kit.sleeve ?? kit.shirt, s * 0.18)
    if (guard) {
      spot(c, wrist.x, wrist.y, s * 0.209, s * 0.184, '#12243e')
      spot(c, wrist.x, wrist.y, s * 0.164, s * 0.145, '#fbffff')
    }
  }
  const back = fx >= 0 ? 1 : -1
  arm(back)
  leg(back)
  leg(-back)
  segment(c, pelvis, shoulder, '#0a193198', s * 0.79)
  segment(c, pelvis, shoulder, kit.shorts, s * 0.69)
  segment(c, torso(0.02, 0, 1.22), shoulder, kit.shirt, s * 0.69)
  if (kit.stripe) {
    if (kit.pattern === 'band' || kit.pattern === 'hoops') {
      segment(c, torso(lean, -0.22, 1.5), torso(lean, 0.22, 1.5), kit.stripe, s * 0.13)
      if (kit.pattern === 'hoops')
        segment(c, torso(0, -0.22, 1.18), torso(0, 0.22, 1.18), kit.stripe, s * 0.13)
    } else {
      const offset = kit.pattern ? 0.14 : 0
      segment(
        c,
        torso(0.02, offset, 1.22),
        torso(lean, kit.pattern === 'sash' ? -offset : offset, 1.71),
        kit.stripe,
        s * 0.2,
      )
    }
  }
  segment(c, torso(lean, -0.27, 1.76), torso(lean, 0.27, 1.76), kit.trim, s * 0.19)
  arm(-back)
  if (slide < 0.4 && s >= 11.5 && Math.abs(fy) > 0.4) {
    const badge = torso(lean * 0.6, 0, 1.29)
    c.fillStyle = kit.trim
    c.font = '900 ' + Math.round(s * 0.46) + 'px Arial, sans-serif'
    c.textAlign = 'center'
    const number = String((index % 11) + 1)
    c.strokeStyle = kit.shirt
    c.lineWidth = 1.5
    c.strokeText(number, badge.x, badge.y + s * 0.13)
    c.fillText(number, badge.x, badge.y + s * 0.13)
  }
  const head = torso(lean + 0.045 + 0.17 * nod, 0, 2.14 - 0.08 * nod)
  spot(c, head.x, head.y, s * 0.317, s * 0.34, '#20183196')
  spot(c, head.x, head.y, s * 0.275, s * 0.3, tone)
  spot(
    c,
    head.x - fx * 0.051 * s,
    head.y - (0.112 + fy * 0.07) * s,
    s * 0.26,
    s * (0.197 - fy * 0.046),
    hair[index % hair.length],
  )
  if (guard) return (p.y - Math.min(head.y, guard.target?.y ?? head.y)) / s - 2.14
  return rise + 2.14 * (stature - 1) - drop
}

function marker(c: Ink, p: Screen, top: boolean, lift = 0) {
  const s = clamp(p.s * 1.06, 9.5, 21)
  if (top) {
    c.beginPath()
    c.ellipse(p.x, p.y, s * 1.04, s * 0.58, 0, 0.26, Math.PI - 0.26)
    c.strokeStyle = lime
    c.lineWidth = clamp(s * 0.15, 1.75, 3)
    c.stroke()
    const y = p.y - s * (2.82 + lift)
    shape(
      c,
      '#101c24e3',
      { x: p.x - s * 0.78, y: y - 0.99 * s },
      { x: p.x + 0.78 * s, y: y - 0.99 * s },
      { x: p.x, y },
    )
    shape(
      c,
      lime,
      { x: p.x - s * 0.58, y: y - 0.88 * s },
      { x: p.x + 0.58 * s, y: y - 0.88 * s },
      { x: p.x, y: y - 0.21 * s },
    )
  } else {
    spot(c, p.x, p.y, s * 1.04, s * 0.58, '#1422268c')
    c.strokeStyle = lime
    c.lineWidth = clamp(s * 0.15, 1.75, 3)
    c.stroke()
    shape(
      c,
      lime,
      { x: p.x + 1.7 * s, y: p.y },
      { x: p.x + 1.19 * s, y: p.y - 0.29 * s },
      { x: p.x + 1.19 * s, y: p.y + 0.29 * s },
    )
  }
}

// A long pass can switch control before the camera reaches its receiver.
function indicator(c: Ink, p: Screen, w: number, h: number, lift: number) {
  const x = clamp(p.x, 18, w - 18)
  const y = clamp(p.y, h > 250 ? 74 : 38, h - 24)
  if (p.x === x && p.y === y) return marker(c, p, true, lift)
  c.save()
  c.translate(x, y)
  c.rotate(Math.atan2(p.y - y, p.x - x))
  spot(c, 0, 0, 12, 12, '#0b2038df')
  shape(c, lime, { x: 7, y: 0 }, { x: -5, y: -7 }, { x: -3, y: 0 }, { x: -5, y: 7 })
  c.restore()
}

// The ring closes on the projected header, behind the athletes.
function aerialTarget(c: Ink, p: Screen, ticksLeft: number) {
  const radius = clamp(p.s * (0.86 + 0.68 * ease(ticksLeft / 24)), 8, 29)
  c.beginPath()
  c.ellipse(p.x, p.y, radius, radius * 0.63, 0, 0, tau)
  c.strokeStyle = '#fff9c2be'
  c.lineWidth = 1.6
  c.stroke()
}

function football(
  c: Ink,
  P: Project,
  b: Point & { z: number },
  v: Arcade['ball'],
  turn: number,
  trail: number,
) {
  const base = P(b.x, b.y)
  const p = P(b.x, b.y, b.z + 0.33)
  const radius = clamp(p.s * 0.43, 4.8, 8.6)
  spot(c, base.x + radius * 0.4, base.y + radius * 0.28, radius * 1.08, radius * 0.57, '#02172998')
  const speed = Math.hypot(v.vx, v.vy)
  if (speed > 10 && trail > 0) {
    const tail = P(b.x - v.vx * trail, b.y - v.vy * trail, Math.max(0, b.z - v.vz * trail) + 0.33)
    segment(c, tail, p, '#fffde254', radius * 0.95)
  }
  spot(c, p.x, p.y, radius + 1.1, radius + 1.1, '#17283b')
  spot(c, p.x, p.y, radius, radius, '#f9ffff')
  spot(c, p.x, p.y, radius * 0.33, radius * 0.33, '#182638')
  for (let i = 0; i < 5; i++) {
    const a = (i * tau) / 5 + turn
    spot(
      c,
      p.x + Math.cos(a) * radius * 0.82,
      p.y + Math.sin(a) * radius * 0.82,
      radius * 0.2,
      radius * 0.2,
      '#1c3045',
    )
  }
}

/** Presentation smoothing is independent of the 20 Hz authoritative game. */
export function createPitchRenderer(c: Ink, side: Side) {
  const art = stadium(c)
  let kits: Kit[] | undefined
  const poses: Pose[] = []
  const previous = Array.from({ length: 22 }, () => ({ x: 0, y: 0 }))
  const ball = { x: 52.5, y: 34, z: 0 }
  let camX = 52.5,
    camY = 34,
    view = 50,
    spin = 0,
    lastTick = -1,
    poseTick = 0
  return (game: Arcade, w: number, h: number, dt: number, recipient = -1) => {
    kits ??= uniforms(...game.teams)
    const b = game.ball
    const snap =
      dt > 0.2 ||
      lastTick < 0 ||
      game.tick < lastTick - 5 ||
      game.tick - lastTick > 24 ||
      Math.hypot(b.x - ball.x, b.y - ball.y) > 23
    const t = snap ? 1 : 1 - Math.exp(-dt * 27)
    const follow = snap ? 1 : 1 - Math.exp(-dt * 7.5)
    lastTick = game.tick
    poseTick = blend(poseTick, game.tick, t)
    spin += Math.hypot(ball.x - b.x, ball.y - b.y) * t * 1.15
    ball.x = blend(ball.x, b.x, t)
    ball.y = blend(ball.y, b.y, t)
    ball.z = blend(ball.z, b.z, t)
    const order: number[] = []
    let travel2 = 0
    game.players.forEach((r, i) => {
      const p = (poses[i] ??= {
        x: r.x,
        y: r.y,
        stride: r.stride,
        heading: r.heading,
        kick: 0,
        dive: 0,
        vx: r.vx,
        vy: r.vy,
        trailX: r.vx,
        trailY: r.vy,
      })
      previous[i].x = p.x
      previous[i].y = p.y
      p.vx = blend(p.vx, r.vx, t)
      p.vy = blend(p.vy, r.vy, t)
      p.trailX = blend(p.trailX, r.vx, follow)
      p.trailY = blend(p.trailY, r.vy, follow)
      p.x = blend(p.x, r.x, t)
      p.y = blend(p.y, r.y, t)
      travel2 = Math.max(travel2, (p.x - previous[i].x) ** 2 + (p.y - previous[i].y) ** 2)
      p.stride = blend(p.stride, r.stride, t)
      const angle = r.heading - p.heading
      p.heading += Math.atan2(Math.sin(angle), Math.cos(angle)) * t
      p.kick = blend(p.kick, r.kick, t)
      p.dive = blend(p.dive, r.dive, t)
      order.push(i)
    })
    if (!snap && !game.restart) separatePoses(game, poses, previous, dt, Math.sqrt(travel2))
    const sel = game.selected[side]
    const active = poses[recipient] ?? poses[sel] ?? ball
    const sign = side ? -1 : 1
    const ratio = w / h
    const portrait = ratio < 1.06
    const squash = portrait ? 0.8 : 0.69
    const normal = clamp(41 + (ratio - 0.75) * 23, 36, 80)
    const spread = Math.max(Math.abs(ball.x - active.x), Math.abs(ball.y - active.y) * ratio * squash)
    view = blend(view, clamp((spread + 8) * 1.8, normal, Math.min(normal * 1.25, 96)), follow)
    const scale = Math.max(w / view, h / 65)
    const halfX = (w * 0.5) / scale,
      halfY = (h * 0.5) / (scale * squash)
    const x =
      ball.x +
      clamp(b.vx * 0.16, -5, 5) +
      sign * (game.possession === side ? 1.7 : -0.7) +
      clamp((active.x - ball.x) * 0.26, -halfX * 0.46, halfX * 0.46)
    const y =
      ball.y + clamp(b.vy * 0.11, -3, 3) + clamp((active.y - ball.y) * 0.26, -halfY * 0.36, halfY * 0.36)
    const aim = (v: number, half: number, size: number, padding: number) =>
      half > size / 2 + padding ? size / 2 : clamp(v, half - padding, size + padding - half)
    // Keep the ball clear of the joystick and buttons when dribbling into a corner.
    const corner =
      !portrait && h < 540
        ? clamp(((ball.y - 34) * sign - 10) / 12, 0, 1) * clamp((Math.abs(ball.x - 52.5) - 22) / 16, 0, 1)
        : 0
    camX = blend(camX, aim(x, halfX, 105, blend(7, Math.max(7, halfX * 0.57), corner)), follow)
    camY = blend(camY, aim(y, halfY, 68, 10), follow)
    const P: Project = (x, y, z = 0) => {
      const depth = (y - camY) * sign
      const s = scale / (1 - depth / 275)
      return {
        x: w * 0.5 + (x - camX) * sign * s,
        y: h * (portrait ? 0.51 : 0.465) + (depth * squash - z) * s,
        s,
      }
    }
    c.lineCap = 'round'
    c.lineJoin = 'round'
    // Reverse play for visitors while keeping stadium signage upright.
    pitch(c, side ? (x, y, z) => P(105 - x, 68 - y, z) : P, w, h, art)
    for (const x of [0, 105]) {
      const { x: goalX } = P(x, 34)
      if (goalX > -80 && goalX < w + 80) goal(c, P, x)
    }
    order.sort((i, j) => (poses[i].y - poses[j].y) * sign)
    const target = game.aerial
    if (target && target.at >= poseTick) aerialTarget(c, P(target.x, target.y), target.at - poseTick)
    const points = poses.map((p) => P(p.x, p.y))
    for (const i of order) {
      const p = points[i]
      if (p.x < -40 || p.x > w + 40 || p.y < -24 || p.y > h + 72) continue
      const s = clamp(p.s * 1.05, 9, 21)
      spot(c, p.x + s * 0.42, p.y + 0.2 * s, s * 0.95, s * 0.37, '#06281f51')
      spot(c, p.x, p.y, s * 0.55, s * 0.23, '#00151e64')
      if (i === sel) marker(c, p, false)
      else if (i === recipient || (i === game.receiver && game.players[i].side === side)) {
        spot(c, p.x, p.y, s * 0.89, s * 0.48, '#baff3942')
        c.strokeStyle = i === recipient ? '#69efff' : '#e2ffbbef'
        c.lineWidth = 1.5
        c.stroke()
      }
    }
    let lift = 0
    for (const i of order) {
      const p = points[i]
      if (p.x < -40 || p.x > w + 40 || p.y < -24 || p.y > h + 72) continue
      const runner = game.players[i]
      const kit = i % 11 === 0 ? keepers[runner.side] : kits[runner.side]
      const height = player(
        c,
        p,
        poses[i],
        runner,
        i,
        !!side,
        kit,
        poseTick,
        i === game.kicker && game.contact === 'lob',
        ball,
        P,
      )
      if (i === sel) lift = height
    }
    if (points[sel]) indicator(c, points[sel], w, h, lift)
    // The outgoing streak cannot extend behind the point of deflection.
    const trail =
      game.contact === 'block' ? clamp((poseTick - game.tick + game.flight) * 0.05, 0, 0.11) : 0.11
    football(c, P, ball, b, spin, trail)
  }
}
