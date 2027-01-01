import { playerLook } from '@/lib/player-look'
import type { PitchActor } from '@/lib/pitch-motion'
import { clamp, type Project } from '@/lib/camera'

type Ink = CanvasRenderingContext2D
type Details = {
  stripe?: string
  pattern?: 'hoops' | 'sash' | 'band' | 'halves'
  sleeve?: string
}
export type Kit = Details & { shirt: string; shorts: string; trim: string; socks: string }
function kit(shirt: string, shorts: string, trim: string, details: Details & { socks?: string } = {}): Kit {
  return { shirt, shorts, trim, socks: shirt, ...details }
}

const shirts: Record<string, Kit> = {
  'real-madrid': kit('#fafcff', '#e7edff', '#182559'),
  barcelona: kit('#2345d8', '#182b91', '#ffe865', { stripe: '#be1240' }),
  'man-city': kit('#79cfff', '#f9fbff', '#13265e'),
  liverpool: kit('#e81337', '#c60c27', '#ffffff'),
  arsenal: kit('#ed1431', '#f9f9ff', '#ffffff', { sleeve: '#ffffff', socks: '#ffffff' }),
  bayern: kit('#ea082b', '#e71936', '#fff8ef'),
  psg: kit('#17194b', '#101541', '#faf8ee', { stripe: '#ee3053' }),
  inter: kit('#154be5', '#10162a', '#f2f7ff', { stripe: '#101622' }),
  'man-united': kit('#ee1227', '#f3f6ff', '#ffffff'),
  chelsea: kit('#174cff', '#1742c9', '#ffffff'),
  atletico: kit('#e92136', '#213db3', '#fafaff', { stripe: '#ffffff' }),
  dortmund: kit('#ffda17', '#121419', '#121419'),
  milan: kit('#d31f23', '#fcfbff', '#ffffff', { stripe: '#20121a' }),
  juventus: kit('#f4f7ff', '#10101e', '#0d1225', { stripe: '#10101a' }),
  napoli: kit('#18b8ff', '#fffafb', '#0d275a'),
  leverkusen: kit('#202438', '#171a23', '#fbfffe', { stripe: '#ee082f' }),
  newcastle: kit('#171a21', '#151924', '#ffffff', { stripe: '#fafafa' }),
  'aston-villa': kit('#801838', '#fafcff', '#99dafa', { sleeve: '#99dafa', socks: '#99dafa' }),
  tottenham: kit('#fafcff', '#151938', '#151938'),
  roma: kit('#991733', '#97132b', '#ffc544'),
  atalanta: kit('#1b54c2', '#101327', '#ffffff', { stripe: '#0f1424', socks: '#131624' }),
  villarreal: kit('#ffed15', '#ffdf09', '#102754'),
  betis: kit('#058551', '#f4faff', '#ffffff', { stripe: '#fafaff' }),
  'real-sociedad': kit('#1260bd', '#f2f6ff', '#ffffff', { stripe: '#ffffff', socks: '#ffffff' }),
  leipzig: kit('#fafaff', '#cd1c3c', '#c41736'),
  stuttgart: kit('#fffefe', '#fcfcff', '#bf1128', { stripe: '#df1636', pattern: 'band' }),
  marseille: kit('#fcfdff', '#f9fdff', '#007fb1'),
  monaco: kit('#e7223e', '#f8faff', '#ffffff', { stripe: '#fffafa', pattern: 'sash', socks: '#ffffff' }),
  sporting: kit('#037a4e', '#161a26', '#ffffff', { stripe: '#fcfffd', pattern: 'hoops' }),
  benfica: kit('#e51531', '#f9f9ff', '#ffffff'),
  porto: kit('#133dad', '#173da4', '#ffffff', { stripe: '#fafaff', socks: '#fcfcff' }),
  galatasaray: kit('#bc1434', '#b40e2c', '#ffffff', { stripe: '#ffa316', pattern: 'halves' }),
}

const white = kit('#ffffff', '#edf3ff', '#12233d')
const navy = kit('#151a31', '#12182b', '#fffdee')
const cyan = kit('#31e4fa', '#1b285c', '#102356')

// On the mini-map only the shirt is visible. Also compare prominent stripes
// on the pitch, so a black-and-white shirt doesn't face a plain white one.
function similar(a: string, b: string) {
  const x = parseInt(a.slice(1), 16),
    y = parseInt(b.slice(1), 16)
  return Math.hypot((x >> 16) - (y >> 16), ((x >> 8) & 255) - ((y >> 8) & 255), (x & 255) - (y & 255)) < 130
}

function clash(a: Kit, b: Kit) {
  return (
    similar(a.shirt, b.shirt) ||
    (a.stripe && similar(a.stripe, b.shirt)) ||
    (b.stripe && similar(a.shirt, b.stripe))
  )
}

export function uniforms(home: string, away: string) {
  const a = shirts[home] ?? white,
    b = shirts[away] ?? navy
  return [a, [b, white, navy].find((candidate) => !clash(a, candidate)) ?? cyan]
}
export const keepers = [
  kit('#ff871e', '#421c32', '#231834', { socks: '#f87128' }),
  kit('#9d43ee', '#321753', '#fffdee'),
]
const boots = ['#fc7522', '#161624', '#fff', '#f1fe60', '#ff3f63', '#171928']

// Pose a small articulated figure in its own forward, lateral and vertical axes.
// No photographic sprites or face animation. Every projected point is a joint.
export function footballer(
  c: Ink,
  project: Project,
  a: PitchActor,
  kit: Kit,
  number: number,
  ball: { x: number; y: number },
  phase: number,
  cheer: number,
) {
  const ground = project(a.x, a.y)
  if (ground.x < -90 || ground.x > 1090 || ground.y < -14 || ground.y > 715) return
  const { vx, vy, kick } = a
  const speed = Math.hypot(vx, vy)
  const gait = clamp((speed - 0.3) / 10)
  const lookX = ball.x - a.x,
    lookY = ball.y - a.y
  const dist = Math.hypot(lookX, lookY)
  const toBall = clamp(1 - speed / 14) * clamp(dist / 2)
  const face = a.slot === 0 || kick > 0.3 ? a.dir : 0
  const angle = Math.atan2(
    face ? 0 : (vy / (speed || 1)) * (1 - toBall) + (lookY / (dist || 1)) * toBall,
    face || (vx / (speed || 1)) * (1 - toBall) + (lookX / (dist || 1)) * toBall || a.dir,
  )
  const dx = Math.cos(angle),
    dy = Math.sin(angle)
  const dive = Math.abs(a.dive),
    lean = 1.26 * a.dive
  const sf = Math.sin(lean),
    cf = Math.cos(lean)
  const modelScale = 1.49 * ((a.physique?.height ?? 182) / 182)
  const t = a.stride
  const step = Math.sin(t) * gait
  const bob = (0.035 * Math.cos(2 * t) - 0.015) * gait + 0.014 * Math.sin(phase * 5 + a.slot) * (1 - gait)
  const lift = dive * 0.22 + 0.18 * cheer * Math.max(0, Math.sin(phase * 18))
  const J = (forward: number, side: number, up: number) => {
    const xo = forward * dx - side * dy,
      yo = forward * dy + side * dx
    const localZ = up - 0.85
    return project(
      a.x + (xo + localZ * dive * dx * 0.52) * modelScale,
      a.y + (yo * cf + sf * localZ) * modelScale,
      Math.max(0, (0.85 + localZ * cf - yo * sf + lift - dive * 0.32) * modelScale),
    )
  }
  const scale = ground.scale * modelScale
  type Joint = ReturnType<typeof J>
  const line = (from: Joint, to: Joint, r: number, color: string) => {
    c.beginPath()
    c.lineWidth = r * scale
    c.strokeStyle = color
    c.moveTo(from.x, from.y)
    c.lineTo(to.x, to.y)
    c.stroke()
  }
  const dot = (p: Joint, r: number, color: string) => {
    c.fillStyle = color
    c.beginPath()
    c.arc(p.x, p.y, r * scale, 0, Math.PI * 2)
    c.fill()
  }
  const shade = '#050c2390'
  const { skin, hair, cut } = playerLook(a.id)
  const shoe = boots[(a.physique?.seed ?? 0) % boots.length]
  // The canvas lateral vector points right, opposite the 3D avatar's local X.
  const kickSide = -(a.strike?.foot || a.physique?.side || -1)
  const tilt = 0.105 * gait - 0.14 * kick
  const hips = 0.96 + bob - 0.095 * kick - 0.08 * dive
  const chest = 1.38 + bob - 0.1 * kick - 0.13 * gait * 0.35
  const near = dx >= 0 ? 1 : -1
  function leg(side: number) {
    const strike = side === kickSide ? kick : 0
    const cycle = side * step
    const rise = Math.max(0, side * Math.cos(t)) * gait
    const hip = J(0, 0.097 * side, hips)
    const knee = J(
      0.065 + 0.26 * cycle + 0.06 * rise + 0.24 * strike,
      0.125 * side,
      hips - 0.405 + 0.17 * rise + 0.2 * strike,
    )
    const end = 0.49 * cycle - 0.29 * rise + 0.78 * strike
    const foot = J(end, side * 0.14, 0.07 + 0.24 * rise + 0.48 * strike + 0.105 * cycle * cycle)
    const toe = J(end + 0.143, side * 0.14, 0.052 + 0.17 * rise + 0.53 * strike + 0.105 * cycle * cycle)
    const thigh = J(
      0.05 + 0.162 * cycle + 0.05 * rise + 0.16 * strike,
      0.11 * side,
      hips - 0.238 + 0.105 * rise + 0.12 * strike,
    )
    line(hip, knee, 0.147, skin)
    line(hip, thigh, 0.213, kit.shorts)
    line(knee, foot, 0.119, kit.socks)
    line(foot, toe, 0.113, shoe)
    if (side !== near) {
      line(hip, knee, 0.143, '#10234339')
      line(knee, foot, 0.119, '#0d163c42')
    }
    line(foot, toe, 0.055, '#16214b56')
  }
  function arm(side: number) {
    const s = side * 0.209
    const swing = -side * step * 0.295 * (1 - cheer)
    const stretch = side * (kick * 0.26 + cheer * 0.28)
    const shoulder = J(tilt, s, chest)
    const edge = J(tilt + swing * 0.41, s * 1.22 + stretch * 0.32, chest - 0.117 + 0.28 * dive + 0.2 * cheer)
    const elbow = J(
      tilt + swing - 0.023,
      s * 1.4 + stretch * 0.77,
      chest - 0.25 + Math.abs(swing) * 0.29 + 0.54 * dive + 0.44 * cheer,
    )
    const hand = J(
      tilt + 0.075 + swing * 1.6 + 0.14 * gait,
      s * 1.51 + stretch,
      chest - 0.486 + 0.26 * gait + 0.55 * Math.max(swing, 0) + 1.11 * dive + 0.9 * cheer,
    )
    line(shoulder, elbow, 0.117, skin)
    line(elbow, hand, 0.09, skin)
    line(shoulder, edge, 0.158, kit.sleeve ?? kit.shirt)
    if (side !== near) line(shoulder, edge, 0.142, '#02061a35')
    dot(hand, a.slot === 0 ? 0.093 : 0.061, a.slot === 0 ? '#edf9ff' : skin)
  }
  c.lineCap = 'round'
  leg(-near)
  leg(near)
  arm(-near)
  const collar = J(tilt, 0, chest + 0.028),
    lower = J(0.018, 0, hips + 0.105)
  const bodyW = (0.345 + 0.086 * Math.abs(dy)) * (a.physique?.build ?? 1)
  line(lower, collar, bodyW + 0.046, shade)
  line(lower, collar, bodyW, kit.shirt)
  line(J(0.03, 0.127 * near, hips + 0.12), J(tilt, 0.14 * near, chest), 0.074, '#0719363f')
  if (kit.stripe) {
    if (kit.pattern === 'band' || kit.pattern === 'hoops') {
      line(J(tilt, -0.13, chest - 0.1), J(tilt, 0.13, chest - 0.1), 0.08, kit.stripe)
      if (kit.pattern === 'hoops')
        line(J(0.02, -0.13, hips + 0.13), J(0.02, 0.13, hips + 0.13), 0.08, kit.stripe)
    } else {
      const offset = kit.pattern ? 0.09 : 0
      line(
        J(0.02, offset, hips + 0.08),
        J(tilt, kit.pattern === 'sash' ? -offset : offset, chest + 0.056),
        0.119,
        kit.stripe,
      )
    }
  }
  line(J(tilt, -0.15, chest + 0.046), J(tilt, 0.15, chest + 0.046), 0.052, kit.trim)
  if (dy < -0.38 && scale > 20) {
    c.textAlign = 'center'
    c.font = '900 ' + Math.round(scale * 0.24) + 'px Arial'
    c.fillStyle = kit.trim
    c.fillText(String(number), 0.5 * (lower.x + collar.x), 0.5 * (lower.y + collar.y) + scale * 0.084)
  }
  arm(near)
  const head = J(tilt + 0.042, 0, chest + 0.295)
  dot(head, 0.154, shade)
  dot(head, 0.13, skin)
  if (cut === 'bald') return
  const short = cut === 'buzz' || cut === 'shaved'
  const volume = cut === 'coils' ? 0.163 : cut === 'curls' ? 0.144 : short ? 0.103 : 0.126
  dot(
    J(tilt + (cut === 'quiff' ? 0.046 : 0.002), 0, chest + (short ? 0.348 : 0.36)),
    volume,
    cut === 'shaved' ? hair + '91' : hair,
  )
  if (cut === 'bun') dot(J(tilt - 0.115, 0, chest + 0.38), 0.069, hair)
  if (cut === 'locks') line(J(tilt - 0.076, 0, chest + 0.33), J(tilt - 0.084, 0, chest + 0.14), 0.13, hair)
}
