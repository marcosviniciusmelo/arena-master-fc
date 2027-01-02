import type { Arcade } from './arcade'

type Runner = Arcade['players'][number]

// Players' centres in metres. A standing shoulder and an active stance
// occupy the same footprint the old endpoint separator used.
const spacing = 0.98
const spacing2 = spacing * spacing
const clamp = (x: number, min: number, max: number) => Math.max(min, Math.min(max, x))

// Only evaluated at contact. Keep legacy snapshots without measurements playable.
function resistance(p: Runner, carrying: boolean) {
  const kg = clamp(p.weightKg || 76 + ((p.heightCm ?? 180) - 180) * 0.72, 54, 106)
  const grounded = p.jumpAt === undefined && p.slideAt === undefined
  const planted = grounded ? 1 + 0.25 * Math.max(0, 1 - (p.vx * p.vx + p.vy * p.vy) / 16) : 0.77
  const brace = p.depth < 0 && (carrying || p.save) ? 2.4 : 1
  return kg * (0.83 + 0.17 * p.stamina) * planted * brace
}

// Reuse compact bodies. Crowded scrambles iterate on just these numbers,
// without rescanning the roster or recomputing strength on every pass.
const bodies = Array.from({ length: 22 }, () => ({
  x: 0,
  y: 0,
  vx: 0,
  vy: 0,
  mass: 0,
  shieldX: 0,
  shieldY: 0,
  sliding: false,
}))
type Body = (typeof bodies)[number]

// Transfer the remainder of a correction to the other player at a touchline.
// Clipping both independently would leave an overlap at the edge of the field.
function shift(p: Body, q: Body, dx: number, dy: number, share: number) {
  const x = clamp(p.x + share * dx, 0.5, 104.5)
  const y = clamp(p.y + share * dy, 0.5, 67.5)
  const bx = clamp(q.x + (x - p.x) - dx, 0.5, 104.5)
  const by = clamp(q.y + (y - p.y) - dy, 0.5, 67.5)
  p.x = clamp(p.x + (bx - q.x) + dx, 0.5, 104.5)
  p.y = clamp(p.y + (by - q.y) + dy, 0.5, 67.5)
  q.x = bx
  q.y = by
}

// First touch of two moving discs over the 50 ms step. Keep the free
// component of each run along the tangent instead of swapping sides.
function resolve(i: number, j: number, start?: Float64Array) {
  const p = bodies[i],
    q = bodies[j]
  const dx = p.x - q.x,
    dy = p.y - q.y
  const d2 = dx * dx + dy * dy
  let nx = dx,
    ny = dy
  if (start) {
    const x = start[2 * i] - start[2 * j],
      y = start[2 * i + 1] - start[2 * j + 1]
    const u = dx - x,
      v = dy - y
    const dot = x * u + y * v
    if (dot < 0) {
      const length2 = u * u + v * v
      const outside = x * x + y * y - spacing2
      if (outside >= -1e-6) {
        // Quadratic root written to avoid cancellation when already touching.
        const det = dot * dot - length2 * outside
        if (det < 0) return 0
        const time = Math.max(0, outside) / (Math.sqrt(det) - dot)
        if (time > 1) return 0
        nx = x + u * time
        ny = y + v * time
      } else if (x * x + y * y > 1e-10 && x * dx + y * dy <= 0) {
        nx = x
        ny = y
      }
    }
  } else if (d2 >= spacing2 - 1e-7) return 0
  const len = Math.sqrt(nx * nx + ny * ny)
  if (len > 1e-7) {
    nx /= len
    ny /= len
  } else {
    // Exact ties can occur on a restart or in an older saved game.
    nx = i < 11 ? -1 : 1
    ny = 0
  }
  const overlap = spacing - dx * nx - dy * ny
  if (overlap < -1e-7) return 0
  const a = p.mass * (1 + Math.max(0, nx * p.shieldX + ny * p.shieldY))
  const b = q.mass * (1 + Math.max(0, -nx * q.shieldX - ny * q.shieldY))
  const share = b / (a + b)
  if (overlap > 0) shift(p, q, nx * overlap, ny * overlap, share)
  const approach = (q.vx - p.vx) * nx + (q.vy - p.vy) * ny
  if (approach > 0) {
    // Inelastic shoulder contact. Absorb more of the push from a sliding
    // player: the extended boot can still reach the ball independently.
    const slide = p.sliding || q.sliding
    const impulse = approach * (1 + (slide ? 0 : Math.min(0.055, approach * 0.004)))
    const kickA = impulse * share,
      kickB = impulse - kickA
    p.vx += nx * kickA
    p.vy += ny * kickA
    q.vx -= nx * kickB
    q.vy -= ny * kickB
  }
  return overlap
}

// Synchronous scratch only. With 22 players there are at most 231 pairs.
// Repeat only close pairs in a crowd, never allocate an array per frame.
const near = new Uint8Array(22 * 21)
export function resolvePlayerContacts(g: Arcade, start?: Float64Array) {
  const players = g.players
  let step = 0
  if (start)
    for (let i = 0; i < players.length; i++) {
      const p = players[i]
      step = Math.max(step, Math.abs(p.x - start[2 * i]), Math.abs(p.y - start[2 * i + 1]))
    }
  const reach = Math.max(2, spacing + step * 2)
  let n = 0,
    mask = 0,
    possible = false
  for (let i = 0; i < players.length - 1; i++) {
    const p = players[i]
    for (let j = i + 1; j < players.length; j++) {
      const q = players[j]
      const x = p.x - q.x
      if (Math.abs(x) > reach) continue
      const y = p.y - q.y
      if (Math.abs(y) > reach) continue
      near[n++] = i
      near[n++] = j
      mask |= (1 << i) | (1 << j)
      if (x * x + y * y <= spacing2) possible = true
      else if (start && !possible) {
        // If still closing, the endpoint is the closest point.
        const sx = start[2 * i] - start[2 * j],
          sy = start[2 * i + 1] - start[2 * j + 1]
        possible = x * (x - sx) + y * (y - sy) > 0
      }
    }
  }
  if (!possible) return
  for (let i = 0; i < players.length; i++) {
    if (!(mask & (1 << i))) continue
    const p = players[i],
      b = bodies[i]
    b.x = p.x
    b.y = p.y
    b.vx = p.vx
    b.vy = p.vy
    b.mass = resistance(p, i === g.owner)
    b.sliding = p.slideAt !== undefined
    const shielding = i === g.owner && !b.sliding && p.jumpAt === undefined
    b.shieldX = shielding ? 0.34 * Math.sin(p.heading) : 0
    b.shieldY = shielding ? 0.34 * Math.cos(p.heading) : 0
  }
  for (let pass = 0; pass < 11; pass++) {
    let correction = 0
    for (let k = 0; k < n; k += 2) {
      const i = near[k],
        j = near[k + 1]
      if (pass) {
        const a = bodies[i],
          b = bodies[j]
        const x = a.x - b.x,
          y = a.y - b.y
        if (x * x + y * y >= spacing2 - 1e-7) continue
      }
      correction = Math.max(correction, resolve(i, j, pass ? undefined : start))
    }
    if (n <= 2 || correction < 0.0005) break
  }
  for (let i = 0; i < players.length; i++) {
    if (!(mask & (1 << i))) continue
    const p = players[i],
      b = bodies[i]
    p.x = b.x
    p.y = b.y
    p.vx = b.vx
    p.vy = b.vy
  }
}
