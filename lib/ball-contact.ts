// Metres and seconds. The ball's z is the bottom of the sphere. Each
// cylinder already includes the ball radius in its horizontal reach.
const gravity = 9.8
const knee = 0.54
const headHeight = 0.27
const torsoRadius = 0.37
const headRadius = 0.26

// At point-blank range the kick can start inside the contact envelope.
// Use the outermost band at that height to put the ball back on its surface.
export function surfaceRadius(z: number, height: number, radiusLimit: number) {
  if (z <= knee) return radiusLimit
  return Math.min(z <= height - headHeight ? torsoRadius : headRadius, radiusLimit)
}

// Intersect the horizontal interval with the ball's parabola. In particular,
// a ball descending from above the head can touch before the next sample.
function bandTime(
  distance2: number,
  dot: number,
  speed2: number,
  z: number,
  vz: number,
  limit: number,
  radius: number,
  bottom: number,
  top: number,
) {
  const outside = distance2 - radius * radius
  let enter = 0,
    leave = limit
  if (speed2 > 1e-9) {
    const det = dot * dot - speed2 * outside
    if (det < 0 || (outside >= 0 && dot >= 0)) return Infinity
    const delta = Math.sqrt(det)
    enter = Math.max(0, (-dot - delta) / speed2)
    leave = Math.min(limit, (delta - dot) / speed2)
    if (enter > leave) return Infinity
  } else if (outside > 0) return Infinity
  const atStart = Math.max(0, z + enter * (vz - 0.5 * gravity * enter))
  if (atStart >= bottom && atStart <= top) {
    // Already overlapping and moving apart, e.g. the first step after a deflection.
    if (enter === 0 && dot > 0 && outside <= 0) return Infinity
    return enter
  }
  const dropping = atStart > top
  const dz = z - (dropping ? top : bottom)
  const disc = vz * vz + 2 * gravity * dz
  if (disc < 0) return Infinity
  const crossing = (vz + (dropping ? 1 : -1) * Math.sqrt(disc)) / gravity
  return crossing >= enter && crossing <= leave ? crossing : Infinity
}

// Sweep relative motion rather than freezing the runner at either end.
// The cheap rectangle rejection avoids quadratic solves for distant players.
export function bodyTime(
  rx: number,
  ry: number,
  z: number,
  vx: number,
  vy: number,
  vz: number,
  limit: number,
  height: number,
  lift = 0,
  radiusLimit = 0.43,
): number {
  if (
    Math.abs(rx) > radiusLimit + Math.abs(vx) * limit ||
    Math.abs(ry) > radiusLimit + Math.abs(vy) * limit ||
    z + Math.min(0, limit * (vz - 0.5 * gravity * limit)) > height + lift
  )
    return Infinity
  const d = rx * rx + ry * ry,
    dot = rx * vx + ry * vy,
    v2 = vx * vx + vy * vy
  // Only a low profile when sliding or lying on the ground.
  const legs = bandTime(d, dot, v2, z, vz, limit, radiusLimit, lift - 0.28, lift + Math.min(height, knee))
  if (height <= knee || legs === 0) return legs
  const torso = bandTime(
    d,
    dot,
    v2,
    z,
    vz,
    Math.min(limit, legs),
    Math.min(torsoRadius, radiusLimit),
    lift + 0.26,
    lift + height - headHeight,
  )
  const before = Math.min(legs, torso)
  if (before === 0 || z + Math.max(0, vz) * limit < lift + height - 0.55) return before
  return Math.min(
    before,
    bandTime(
      d,
      dot,
      v2,
      z,
      vz,
      Math.min(limit, before),
      Math.min(headRadius, radiusLimit),
      lift + height - 0.55,
      lift + height,
    ),
  )
}

// Bring a ball arriving from behind around the receiving foot instead of
// snapping it from one side of the runner to the other through his legs.
export function trapHeading(heading: number, trapAngle: number | undefined, held: number) {
  if (trapAngle === undefined || held >= 5) return heading
  const turn = trapAngle - heading
  const u = Math.max(0, held / 5)
  return heading + Math.atan2(Math.sin(turn), Math.cos(turn)) * (1 - u * u * (3 - 2 * u))
}

// Extended boot during a slide. Clip the path against the length and width
// of the foot in the player's moving frame, then against the low ball band.
export function bootTime(
  rx: number,
  ry: number,
  z: number,
  vx: number,
  vy: number,
  vz: number,
  limit: number,
  heading: number,
  skill: number,
) {
  const dx = Math.sin(heading),
    dy = Math.cos(heading)
  const ahead = rx * dx + ry * dy,
    across = rx * dy - ry * dx
  const lengthSpeed = vx * dx + vy * dy,
    lateralSpeed = vx * dy - vy * dx
  const width = 0.49 + 0.16 * skill
  let enter = 0,
    exit = limit
  if (Math.abs(lengthSpeed) < 1e-8) {
    if (ahead < 0.04 || ahead > 1.46) return Infinity
  } else {
    const a = (0.04 - ahead) / lengthSpeed,
      b = (1.46 - ahead) / lengthSpeed
    enter = Math.max(enter, Math.min(a, b))
    exit = Math.min(exit, Math.max(a, b))
  }
  if (Math.abs(lateralSpeed) < 1e-8) {
    if (Math.abs(across) > width) return Infinity
  } else {
    const a = (-width - across) / lateralSpeed,
      b = (width - across) / lateralSpeed
    enter = Math.max(enter, Math.min(a, b))
    exit = Math.min(exit, Math.max(a, b))
  }
  if (enter > exit) return Infinity
  const h = z + enter * (vz - 4.9 * enter)
  if (h <= 0.46) return enter
  const t = (vz + Math.sqrt(vz * vz + 2 * gravity * (z - 0.46))) / gravity
  return t <= exit ? t : Infinity
}
