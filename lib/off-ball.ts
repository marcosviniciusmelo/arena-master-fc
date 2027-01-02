import type { Arcade } from './arcade'

type Run = {
  index: number
  x: number
  y: number
  role: 'short' | 'diagonal' | 'deep' | 'near' | 'far' | 'return'
}
export type AttackPlan = { at: number; anchor: number; runs: Run[] }

const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x))

// Guess where the marker will be when the ball passes him. An opponent
// between the carrier and an empty patch of grass can still cut out a pass.
function risk(g: Arcade, ox: number, oy: number, x: number, y: number) {
  const dx = x - ox,
    dy = y - oy
  const d2 = dx * dx + dy * dy
  const start = (1 - g.possession) * 11
  let clearance = 36,
    lane = 10
  for (let j = start; j < start + 11; j++) {
    const q = g.players[j]
    const rx = q.x - ox,
      ry = q.y - oy
    const t = clamp((rx * dx + ry * dy) / d2, 0, 1)
    const lead = 0.12 + 0.34 * t
    const px = rx + q.vx * lead,
      py = ry + q.vy * lead
    const a = px - dx,
      b = py - dy
    clearance = Math.min(clearance, a * a + b * b)
    if (t < 0.08 || t > 0.97) continue
    const cross = px * dy - py * dx
    lane = Math.min(lane, (cross * cross) / d2)
  }
  return 1.4 * (6 - Math.sqrt(clearance)) + 3.8 * (Math.sqrt(10) - Math.sqrt(lane))
}

// Plan on the same 20 Hz timeline as the match, never in the render loop.
// Holding a role through several steps lets a runner commit to a cut and
// keeps online prediction identical after a snapshot is sent through JSON.
export function planAttack(g: Arcade): AttackPlan | undefined {
  const { players, possession: side } = g
  const anchor = g.owner >= 0 ? g.owner : g.receiver
  if (anchor < 0 || g.shooting || g.restart || g.contact === 'parry' || players[anchor].side !== side) return
  const carrier = players[anchor]
  const prior = g.attackPlan?.anchor === anchor ? g.attackPlan : undefined
  if (prior && g.tick - prior.at < 6 && (g.giveGo || !prior.runs.some((r) => r.role === 'return')))
    return prior
  const dir = side ? -1 : 1
  const start = side * 11
  const style = g.styles[side]
  const bx = side ? 105 - carrier.x : carrier.x
  const by = carrier.y
  const advance = dir * carrier.vx
  // Avoid switching the entire attack twice on a small correction near the corner of the box.
  const wasCrossing = prior?.runs.some((run) => run.role === 'near' || run.role === 'far')
  const wide = Math.abs(by - 34) > (wasCrossing ? 10 : 12)
  const flank = Math.sign(by - 34) || dir
  const crossing = wide && bx > (wasCrossing ? 69 : 72)
  const runs: Run[] = []
  let pressure = false
  let last = 0,
    second = 0
  for (let j = 11 - start; j < 22 - start; j++) {
    const q = players[j]
    const dx = q.x - carrier.x,
      dy = q.y - by
    if (dx * dx + dy * dy < 36) pressure = true
    const line = side ? 105 - q.x : q.x
    if (line > last) {
      second = last
      last = line
    } else if (line > second) second = line
  }
  // Stay level with the last outfielder until the pass is struck.
  const line = clamp(Math.max(52.5, bx, second) - 0.8, 52, 98)
  const ox = clamp(bx + advance * 0.44, 2, 101)
  const oy = clamp(by + carrier.vy * 0.37, 3, 65)
  const open = style === 'counter' || style === 'attack'
  const backThree = players[start + 4].depth > 0
  let fullbackUsed = carrier.depth === 0

  // Try a handful of points for each job. Reserve the player, the receiving
  // space and the angle before filling the next job. No per-player pathfinding.
  function assign(role: Run['role'], candidates: number[], fixed = -1) {
    const returning = role === 'return'
    const post = role === 'near' || role === 'far'
    const high = role === 'deep' || post
    const old = prior?.runs.find((r) => r.role === role)
    let best = Infinity,
      pick = -1,
      tx = 0,
      ty = 0
    for (let k = 0; k < candidates.length; k += 2) {
      // A cross from beyond the defensive line needs runners at the goal,
      // not both of them retreating to the winger's starting point.
      const ax = clamp(candidates[k], 3, post ? 98 : line)
      const y = candidates[k + 1]
      if (y < 2.5 || y > 65.5) continue
      const x = side ? 105 - ax : ax
      const dx = x - carrier.x,
        dy = y - by
      const range = Math.sqrt(dx * dx + dy * dy)
      if (range < 5.4) continue
      let cost = 0
      for (const r of runs) {
        const rx = r.x - carrier.x,
          ry = r.y - by
        const cos = (rx * dx + ry * dy) / (range * Math.sqrt(rx * rx + ry * ry))
        cost += Math.max(0, cos - 0.63) * (post ? 9 : 37)
        cost += Math.max(0, 38 - (x - r.x) ** 2 - (y - r.y) ** 2) * 0.55
      }
      if (cost > best + 10) continue
      cost += risk(g, carrier.x, by, x, y) * (post ? 0.18 : high ? 0.46 : 1)
      if (role === 'short') cost += Math.abs(range - (pressure ? 8 : 10)) * 0.55
      if (role === 'diagonal') cost += Math.max(0, 5 - (ax - bx)) * 0.74
      if (old) cost += Math.min(5, 0.34 * (Math.abs(x - old.x) + Math.abs(y - old.y)))
      for (let i = start + 1; i < start + 11; i++) {
        const p = players[i]
        if (
          i === anchor ||
          (fixed >= 0 && i !== fixed) ||
          p.slideAt !== undefined ||
          p.jumpAt !== undefined ||
          p.recovery > 3
        )
          continue
        if (p.depth === 0) {
          const fullback = !backThree && Math.abs(p.lane) > 20
          if (
            high ||
            returning ||
            (bx > 37 && (!fullback || fullbackUsed || style === 'defense' || flank * p.lane < 0))
          )
            continue
          if (!fullback && ax > bx + 10 && carrier.depth >= 0) continue
        }
        let taken = false
        for (const r of runs)
          if (r.index === i) {
            taken = true
            break
          }
        if (taken) continue
        const px = x - p.x,
          py = y - p.y
        const travel = Math.sqrt(px * px + py * py)
        if (travel > (post ? 40 : high ? 33 : 26)) continue
        const momentum = (px * p.vx + py * p.vy) / Math.max(1, travel)
        const lane = Math.abs(y - 34 - p.lane)
        let score = cost + travel * 0.86 + lane * 0.14 - momentum * 0.44
        if (high) score += 10 * (1 - p.depth)
        if (role === 'short') score += Math.abs(p.depth - 0.48) * 6
        if (p.depth === 0 && bx > 34) score += 4
        if (old?.index === i) score -= 4.7
        if (score < best) {
          best = score
          pick = i
          tx = x
          ty = y
        }
      }
    }
    if (pick < 0) return
    if (players[pick].depth === 0) fullbackUsed = true
    runs.push({ index: pick, x: Math.round(tx * 10) / 10, y: Math.round(ty * 10) / 10, role })
  }

  if (crossing) {
    const near = clamp(ox + 9, 89, 97)
    assign('near', [near, 34 + flank * 3, near - 2, 34 + flank * 4.5])
    assign('far', [near - 2, 34 - flank * 5, near - 4, 34 - flank * 6])
    const back = clamp(ox - 7, 68, 89)
    assign('short', [
      back,
      oy - flank * 8,
      back - 3,
      oy - flank * 4,
      back,
      34 + flank * 8,
      back - 1,
      oy + flank * 4,
    ])
    // A late midfielder at the edge of the box for a low cutback.
    const edge = clamp(ox - 2, 78, 88)
    assign('diagonal', [edge, 34 + flank * 9, edge - 3, 34 + flank * 5, edge + 1, 34 + flank * 13])
  } else {
    const pass = g.giveGo
    if (pass && pass.receiver === anchor && pass.until >= g.tick) {
      const p = players[pass.index]
      const ySide = Math.sign(p.y - oy) || Math.sign(p.lane) || dir
      const next = clamp((side ? 105 - p.x : p.x) + 9, ox - 3, ox + 11)
      assign(
        'return',
        [next, oy + ySide * 8, next + 2, oy + ySide * 5, next - 3, oy + ySide * 11],
        pass.index,
      )
    }
    const back = ox - (pressure ? 5 : 7)
    assign('short', [
      back,
      oy - 7,
      back,
      oy + 7,
      ox - 2,
      oy - 9,
      ox - 2,
      oy + 9,
      ox + 2,
      oy - 8,
      ox + 2,
      oy + 8,
      back - 2,
      oy - 4,
      back - 2,
      oy + 4,
    ])
    const ahead = ox + (pressure ? 7 : 10)
    assign('diagonal', [
      ahead,
      oy - 6,
      ahead,
      oy + 6,
      ahead - 3,
      oy - 10,
      ahead - 3,
      oy + 10,
      ahead + 3,
      oy - 2,
      ahead + 3,
      oy + 2,
    ])
    if (carrier.depth >= 0 && (style !== 'defense' || bx > 44)) {
      const target = ox + (open ? 21 : 17) + clamp(advance * 0.48, 0, 4)
      const channel = clamp(oy, 22, 46)
      assign('deep', [
        target,
        channel - 8,
        target,
        channel + 8,
        target + 3,
        channel,
        target - 2,
        channel - 14,
        target - 2,
        channel + 14,
      ])
    }
  }
  return { anchor, at: g.tick, runs }
}
