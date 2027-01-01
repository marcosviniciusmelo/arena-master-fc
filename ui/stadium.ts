import { clamp, H, W, type Project, type CameraMode } from '@/lib/camera'
import type { PitchFrame, PitchActor } from '@/lib/pitch-motion'
import type { Player } from '@/lib/types'
import { footballer, keepers, type Kit } from './footballer'

type Ink = CanvasRenderingContext2D
type Point = { x: number; y: number }
type Paint = string | CanvasGradient | CanvasPattern
const lime = '#c5ff43'
const marking = 'rgba(247,255,246,.85)'
function oval(g: Ink, x: number, y: number, w: number, h: number, color: Paint, stroke = 0) {
  g.beginPath()
  g.ellipse(x, y, w, h, 0, 0, Math.PI * 2)
  if (stroke) {
    g.strokeStyle = color
    g.lineWidth = stroke
    g.stroke()
  } else {
    g.fillStyle = color
    g.fill()
  }
}
function polygon(g: Ink, p: Point[], color: Paint) {
  g.beginPath()
  for (const v of p) g.lineTo(v.x, v.y)
  g.closePath()
  g.fillStyle = color
  g.fill()
}
function outline(g: Ink, p: Point[], color: Paint, width: number) {
  g.beginPath()
  for (const v of p) g.lineTo(v.x, v.y)
  g.strokeStyle = color
  g.lineWidth = width
  g.stroke()
}
function patch(g: Ink, p: Project, x: number, y: number, w: number, h: number, color: Paint) {
  polygon(g, [p(x, y), p(x + w, y), p(x + w, y + h), p(x, y + h)], color)
}
function stadiumTextures(ctx: Ink) {
  // A seeded crowd and grain are made just once per mount, never per video frame.
  const tile = document.createElement('canvas')
  tile.width = tile.height = 128
  const brush = tile.getContext('2d')!
  let state = 12345
  function unit() {
    state = (1664525 * state + 1013904223) >>> 0
    return state / 4294967296
  }
  const pixels = brush.createImageData(128, 128)
  for (let i = 0; i < pixels.data.length; i += 4) {
    const shade = unit() > 0.48 ? 255 : 0
    pixels.data[i] = pixels.data[i + 1] = pixels.data[i + 2] = shade
    pixels.data[i + 3] = Math.floor(unit() * 21)
  }
  brush.putImageData(pixels, 0, 0)
  const stands = document.createElement('canvas')
  stands.width = 704
  stands.height = 228
  const g = stands.getContext('2d')!
  g.fillStyle = '#122136'
  g.fillRect(0, 0, 704, 228)
  const shirts = ['#d6e2ec', '#2c70bc', '#294d70', '#cb4942', '#7d889b', '#172e57', '#e8ebcd', '#8d97ab']
  for (let r = 0; r < 19; r++) {
    for (let i = 0; i < 70; i++) {
      const x = i * 10 + unit() * 3,
        y = r * 12 + unit() * 4
      if (Math.abs(x - 300) < 13) continue
      g.fillStyle = shirts[Math.floor(unit() * shirts.length)]
      g.fillRect(x, y, 8, 10)
      g.fillStyle = unit() > 0.5 ? '#905b41' : '#dfae84'
      g.fillRect(x + 2, y - 4, 5, 5)
      g.fillStyle = '#050d1f88'
      g.fillRect(x + 1, y - 6, 5, 3)
    }
  }
  g.fillStyle = '#08152969'
  g.fillRect(0, 0, 704, 228)
  return { turf: ctx.createPattern(tile, 'repeat'), stands }
}
// Continue the lower tier around both goals, leaving a track for the television crew.
function behindGoal(g: Ink, p: Project, stands: HTMLCanvasElement, dir: number, time: number) {
  const line = dir > 0 ? 105 : 0
  const q = (x: number, y: number, z = 0) => p(line + dir * x, y, z)
  const back = q(7, 0),
    near = q(7, 70)
  if ((dir > 0 && back.x >= W && near.x >= W) || (dir < 0 && back.x <= 0 && near.x <= 0)) return
  polygon(g, [q(4, -3), q(12, -3), q(12, 72), q(4, 72)], '#203549')
  for (const x of [5.6, 8.65, 9.3]) outline(g, [q(x, -2), q(x, 71)], '#b7cee139', 1.4)
  polygon(g, [q(9.6, -3), q(9.6, 71), q(9.6, 71, 1.25), q(9.6, -3, 1.25)], '#132235')
  outline(g, [q(9.6, -3, 1.25), q(9.6, 71, 1.25)], '#acc6d5a6', 1.4)
  // Clip a strip of spectators against the rail, scroll it with the pitch.
  const wall = q(9.6, -2, 1.25),
    front = q(9.6, 71, 1.25)
  const edge = dir > 0 ? W : 0
  g.save()
  g.beginPath()
  g.moveTo(wall.x, wall.y)
  g.lineTo(front.x, front.y)
  g.lineTo(edge, front.y)
  g.lineTo(edge, wall.y)
  g.closePath()
  g.clip()
  const step = q(6, 34).scale * 18
  const x = dir > 0 ? Math.min(front.x, wall.x) : Math.max(front.x, wall.x) - step
  for (let y = wall.y; y < H; y += step) {
    for (let i = 0; i < 3; i++) g.drawImage(stands, x + dir * i * step, y, step + 1, step + 1)
  }
  g.fillStyle = '#030b2757'
  g.fillRect(0, 0, W, H)
  g.restore()
  for (const y of [9, 18, 23, 27, 31, 39, 44, 48, 55, 63]) {
    const pos = q(6.9, y)
    if (pos.x < -30 || pos.x > 1030 || pos.y < 0 || pos.y > 610) continue
    const k = pos.scale
    const cam = q(6.18, y, 1.31)
    const head = q(6.83, y, 1.89)
    oval(g, pos.x, pos.y, 0.58 * k, 0.26 * k, '#091422bb')
    outline(g, [q(6.56, y - 0.24), q(6.92, y, 1), q(6.55, y + 0.24)], '#091624', k * 0.2)
    outline(g, [q(6.91, y, 0.54), q(6.8, y, 1.55)], y % 3 ? '#6184ad' : '#ecc146', k * 0.55)
    oval(g, head.x, head.y, k * 0.21, k * 0.23, '#aa7355')
    oval(g, head.x, head.y - 0.12 * k, k * 0.23, k * 0.16, '#0f1829')
    outline(g, [q(6.72, y, 1.27), cam], '#0c1623', k * 0.28)
    outline(g, [q(6.46, y, 1.3), cam], '#c0d2db', k * 0.19)
    if (Math.sin(16 * time + y * 67) > 0.996) {
      oval(g, cam.x, cam.y, 11, 11, '#8ecfff5a')
      oval(g, cam.x, cam.y, 3, 3, '#fff')
    }
  }
}

type Textures = ReturnType<typeof stadiumTextures>
function stadium(g: Ink, p: Project, mode: CameraMode, tex: Textures, time: number) {
  const tactical = mode === 'Tática'
  const end = p(0, 0).y,
    edge = p(0, 68).y
  g.fillStyle = '#092838'
  g.fillRect(0, 0, W, H)
  if (!tactical && end > 1) {
    const a = p(0, -6)
    const w = Math.max(370, 43 * a.scale)
    const dx = (a.x % w) - w
    for (let x = dx; x < W; x += w) g.drawImage(tex.stands, x, end - 263, w + 1, 258)
    for (let i = 0; i < 10; i++) {
      const x = (i * 283 + dx * 1.04 + 1300) % 1150
      const y = end - 137 + 76 * Math.sin(i * 5)
      if (y > 0 && Math.sin(time * 3 + i * 1.69) > 0.93) {
        oval(g, x, y, 7, 7, '#9ff5ff4a')
        oval(g, x, y, 2.5, 2.5, 'white')
      }
    }
  }
  const grass = g.createLinearGradient(0, end, 0, edge)
  grass.addColorStop(0, '#216a4d')
  grass.addColorStop(0.38, '#308455')
  grass.addColorStop(0.8, '#267346')
  grass.addColorStop(1, '#155435')
  patch(g, p, -5, -4, 115, 76, grass)
  g.save()
  g.beginPath()
  for (const b of [p(0, 0), p(105, 0), p(105, 68), p(0, 68)]) g.lineTo(b.x, b.y)
  g.closePath()
  g.clip()
  for (let i = 0; i < 18; i += 2) patch(g, p, (105 / 18) * i, 0, 105 / 18, 68, '#b1f36a1f')
  for (let i = 0; i < 14; i += 2) patch(g, p, 0, (68 / 14) * i, 105, 68 / 14, '#00281709')
  for (const m of [5, 100]) {
    const v = p(m, 34)
    if (v.x < -300 || v.x > W + 300) continue
    const worn = g.createRadialGradient(v.x, v.y, 0, v.x, v.y, 10 * v.scale)
    worn.addColorStop(0, '#a4864844')
    worn.addColorStop(1, '#92754400')
    oval(g, v.x, v.y, 10 * v.scale, 6 * v.scale, worn)
  }
  if (tex.turf) {
    g.fillStyle = tex.turf
    g.fillRect(0, 0, W, H)
  }
  g.restore()
  const line = (a: number, b: number, x: number, y: number) =>
    outline(g, [p(a, b), p(x, y)], marking, Math.max(1.46, p(x, y).scale * 0.113))
  const arc = (x: number, y: number, r: number, from = 0, to = 2 * Math.PI) => {
    const q: Point[] = []
    const steps = Math.ceil(10 * (to - from))
    for (let i = 0; i <= steps; i++) {
      const angle = from + ((to - from) * i) / steps
      q.push(p(x + r * Math.cos(angle), y + r * Math.sin(angle)))
    }
    outline(g, q, marking, Math.max(1.5, p(x, y).scale * 0.115))
  }
  function spot(x: number) {
    const a = p(x, 34)
    oval(g, a.x, a.y, Math.max(2.5, a.scale * 0.19), Math.max(1.7, a.scale * 0.116), marking)
  }
  g.lineJoin = 'round'
  line(0, 0, 105, 0)
  line(0, 68, 105, 68)
  line(0, 0, 0, 68)
  line(105, 0, 105, 68)
  line(52.5, 0, 52.5, 68)
  arc(52.5, 34, 9.15)
  spot(52.5)
  for (const side of [0, 105]) {
    const d = side === 0 ? 1 : -1
    for (const [len, width] of [
      [16.5, 20.16],
      [5.5, 9.16],
    ]) {
      const tip = side + d * len
      line(side, 34 - width, tip, 34 - width)
      line(side, 34 + width, tip, 34 + width)
      line(tip, 34 - width, tip, 34 + width)
    }
    const mid = side === 0 ? 0 : Math.PI
    arc(side + 11 * d, 34, 9.15, mid - 0.925, mid + 0.925)
    spot(side + 11 * d)
    for (const y of [0, 68]) {
      const start = side === 0 ? (y ? 1.5 : 0) : y ? 1 : 0.5
      arc(side, y, 1, Math.PI * start, Math.PI * (start + 0.5))
      if (!tactical) {
        const tip = p(side, y, 1.8)
        outline(g, [p(side, y), tip], '#f5eacb', 2)
        polygon(g, [tip, p(side + d * 0.62, y, 1.55), p(side, y, 1.29)], '#ffcc31')
      }
    }
  }
  if (tactical) return
  for (const dir of [-1, 1]) behindGoal(g, p, tex.stands, dir, time)
  if (edge < H) {
    g.fillStyle = '#0d2039'
    g.fillRect(0, edge + 12, W, H)
    g.fillStyle = '#2d4e72'
    g.fillRect(0, edge + 15, W, 5)
    const origin = p(0, 70),
      w = origin.scale * 25
    for (let x = (origin.x % w) - w; x < W; x += w) g.drawImage(tex.stands, x, edge + 20, w + 1, 256)
  }
  // LED ribbon and perimeter boards are fixed in the world as the camera moves.
  if (end > 1) {
    const ground = p(0, -2.5)
    const band = Math.max(21, ground.scale * 1.76)
    const y = ground.y - band
    const w = ground.scale * 16.5
    const phase = ground.x % (2 * w)
    for (let i = -2; i < 12; i++) {
      const x = phase + i * w
      if (x > W) break
      if (x + w < 0) continue
      const odd = i % 2 !== 0
      g.fillStyle = odd ? '#141e47' : '#a4e934'
      g.fillRect(x, y, w + 1, band)
      g.fillStyle = odd ? '#e3f0ff' : '#0c2444'
      g.textAlign = 'center'
      g.font = 'italic 800 ' + Math.floor(0.76 * band) + 'px "Barlow Condensed", sans-serif'
      g.fillText(odd ? 'MASTER FC' : 'A R E N A', x + w * 0.5, y + band * 0.769, w * 0.9)
    }
    g.fillStyle = '#040a24aa'
    g.fillRect(0, ground.y, W, 4)
    g.fillStyle = '#7edaff92'
    g.fillRect(0, y - 2, W, 2)
  }
  for (const x of [-3.95, 108.95]) {
    for (let i = 0; i < 10; i++) {
      const y = 7 * i
      polygon(
        g,
        [p(x, y), p(x, y + 7), p(x, y + 7, 1.24), p(x, y, 1.24)],
        i % 2 === 0 ? '#2460ac' : '#a2e852',
      )
    }
  }
}
function goal(g: Ink, p: Project, x: number, front: boolean, ripple: number) {
  const top = 2.44,
    post = 30.34,
    other = 37.66,
    dir = x === 0 ? -1 : 1
  const center = p(x, 34)
  if (center.x < -200 || center.x > 1200) return
  const net = (y: number, z: number) => {
    const movement = ripple * Math.sin(((y - post) / 7.32) * Math.PI) * Math.sin((z / top) * Math.PI)
    return p(x + dir * (2.28 - 0.33 * z + 0.95 * movement), y, z)
  }
  const t = p(x, post, top),
    b = p(x, other, top)
  const mesh = (a: Point, b: Point) => outline(g, [a, b], '#ebf7ff7a', 0.94)
  const bar = (a: Point, b: Point) => {
    outline(g, [a, b], '#1526388c', 4.8)
    outline(g, [a, b], '#f9fbff', 3.25)
  }
  if (!front) {
    polygon(g, [p(x, post), p(x, other), net(other, 0), net(post, 0)], '#00160942')
    polygon(g, [net(post, 0), net(other, 0), net(other, top), net(post, top)], '#defffa40')
    for (let n = 0; n <= 20; n++) {
      const y = post + (7.32 * n) / 20
      mesh(net(y, 0), net(y, top / 2))
      mesh(net(y, top / 2), net(y, top))
      mesh(net(y, top), p(x, y, top))
    }
    for (let n = 0; n <= 8; n++) {
      const z = (top * n) / 8
      mesh(net(post, z), net(34, z))
      mesh(net(34, z), net(other, z))
      mesh(net(post, z), p(x, post, z))
      mesh(net(other, z), p(x, other, z))
    }
    for (let i = 0; i < 5; i++) {
      const xx = x + dir * i * 0.32
      mesh(p(xx, post, top), p(xx, other, top))
    }
    bar(p(x, post), t)
  } else {
    bar(b, p(x, other))
    bar(t, b)
  }
}
function drawBall(g: Ink, v: Point & { scale: number }, z: number, t: number, small: boolean) {
  const s = clamp(v.scale * 0.32, small ? 8.1 : 5.9, 11.7)
  g.save()
  g.translate(v.x, v.y)
  g.rotate(t)
  oval(g, 0, 0, s + 1.45, s + 1.45, '#0c1a24')
  oval(g, 0, 0, s, s, '#fff')
  for (let n = 0; n < 5; n++) {
    g.rotate((Math.PI * 2) / 5)
    oval(g, 0, -s * 0.882, s * 0.235, s * 0.144, '#162754')
  }
  oval(g, 0, 0, s * 0.34, s * 0.34, '#12234c')
  g.restore()
  if (z > 1.5) oval(g, v.x, v.y, s + 1, s + 1, '#fff7', 1)
}
function tag(g: Ink, where: Point, label: string, small: boolean, accent: string) {
  const font = small ? 29 : 22
  const y = Math.max(small ? 155 : 94, where.y - 19),
    tipX = clamp(where.x, 22, 978)
  if (where.x < 0 || where.x > 1000 || where.y > H + 45) return
  g.save()
  g.font = 'italic 800 ' + font + 'px "Barlow Condensed", sans-serif'
  g.textAlign = 'center'
  const width = Math.min(220, g.measureText(label).width + 22),
    x = clamp(tipX, 5 + width / 2, 995 - width / 2)
  g.fillStyle = '#091521e6'
  g.beginPath()
  g.roundRect(x - width / 2, y - font - 7, width, font + 7, 5)
  g.fill()
  g.fillStyle = '#fff'
  g.fillText(label, x, y - 7, width - 13)
  polygon(
    g,
    [
      { x: tipX - 8, y: y + 3 },
      { x: tipX + 8, y: y + 3 },
      { x: tipX, y: y + 13 },
    ],
    accent,
  )
  g.restore()
}

export function createStadium(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext('2d', { alpha: false })
  if (!ctx) return
  const tex = stadiumTextures(ctx)
  let width = 0
  const size = () => {
    const css = canvas.clientWidth
    if (!css) return
    const density = clamp(window.devicePixelRatio || 1, 1.15, 2.6)
    width = css
    const w = Math.round(clamp(css * density, 720, 1920))
    if (canvas.width !== w || canvas.height !== Math.round((w * H) / W)) {
      canvas.width = w
      canvas.height = Math.round((w * H) / W)
    }
  }
  const render = (
    frame: PitchFrame,
    minute: number,
    project: Project,
    mode: CameraMode,
    kits: Kit[],
    players: Record<string, Player>,
    showLabels = true,
  ) => {
    if (!width) size()
    const g = ctx
    const { actors, ball, active } = frame
    g.setTransform(canvas.width / W, 0, 0, canvas.height / H, 0, 0)
    const radar = mode === 'Tática'
    stadium(g, project, mode, tex, minute)
    const impact = minute - frame.event.minute - frame.impact
    const vibration =
      frame.event.type === 'goal' && impact >= 0 ? Math.sin(impact * 31) * Math.exp(-impact * 4) : 0
    const ripple = (x: number) => (Math.abs(x - ball.x) < 5 ? vibration : 0)
    for (const x of [0, 105]) goal(g, project, x, false, ripple(x))
    const onPitch = actors
      .map((a, index) => ({ a, index, point: project(a.x, a.y) }))
      .sort((l, r) => l.a.y - r.a.y)
    if (!radar)
      for (const { point: v, a } of onPitch) {
        if (v.x < -100 || v.x > 1100) continue
        const k = v.scale
        oval(g, v.x - k * 0.45, v.y + k * 0.2, k * (0.74 + Math.abs(a.dive) * 0.58), k * 0.29, '#07182a44')
        oval(g, v.x, v.y, k * 0.47, k * 0.141, '#09172278')
      }
    const location = project(ball.x, ball.y)
    const high = project(ball.x, ball.y, ball.z + 0.25)
    oval(
      g,
      location.x,
      location.y + 2,
      Math.max(4, location.scale * 0.29),
      Math.max(2, location.scale * 0.14),
      '#02152890',
    )
    for (const { a, index, point: v } of onPitch) {
      const selected = index === active
      const k = a.slot === 0 ? keepers[+(a.dir === -1)] : kits[+(a.dir === -1)]
      const player = players[a.id]
      const nr = player?.number || a.slot + 1
      if (radar) {
        const radius = selected ? 18 : 14
        if (selected) oval(g, v.x, v.y, 22, 22, lime, 3)
        oval(g, v.x, v.y, radius, radius, '#0a1928e9', 4)
        oval(g, v.x, v.y, radius, radius, k.shirt)
        g.fillStyle = k.trim
        g.textAlign = 'center'
        g.font = 'bold ' + (selected ? 20 : 17) + 'px Arial'
        g.fillText(String(nr), v.x, v.y + 6)
      } else {
        if (selected) oval(g, v.x, v.y + 2, v.scale * 0.83, v.scale * 0.37, lime, 2.6)
        const cheer =
          frame.event.type === 'goal' && a.team === frame.event.team && a.slot !== 0
            ? clamp((impact - (selected ? 0 : 0.12)) * 6) * clamp((1 - (minute - frame.event.minute)) * 6)
            : 0
        footballer(g, project, a, k, nr, ball, minute, cheer)
      }
    }
    for (const x of [0, 105]) goal(g, project, x, true, ripple(x))
    drawBall(g, high, ball.z, ball.x * 1.24 + ball.y * 0.67, width < 520)
    const subject: PitchActor | undefined = actors[active]
    if (showLabels && subject && !radar) {
      const head = project(subject.x, subject.y, 2.84 - Math.abs(subject.dive) * 1.15)
      tag(g, head, players[subject.id]?.shortName || String(subject.slot + 1), width < 520, lime)
    }
    const shade = g.createLinearGradient(0, 0, 0, H)
    shade.addColorStop(0, '#020a2488')
    shade.addColorStop(0.16, '#020a2400')
    shade.addColorStop(0.8, '#020a2400')
    shade.addColorStop(1, '#03102442')
    g.fillStyle = shade
    g.fillRect(0, 0, W, H)
  }
  return { render, size }
}
