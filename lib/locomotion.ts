// Metres travelled per radian of leg motion. The field and the renderers
// share the same cadence, including short steps when jockeying backwards.
export function strideLength(speed: number, heightCm: number, forward: number) {
  const scale = Math.max(0.87, Math.min(1.14, heightCm / 180))
  return (0.178 + 0.044 * Math.min(speed, 9.6)) * scale * (0.82 + 0.18 * Math.max(0, forward))
}

// Signed outside-of-the-boot touch. Meet the ball early and then release
// it gradually as the runner accelerates out of the cut.
export function cutTouch(seconds: number, side: number) {
  if (seconds <= 0 || seconds >= 0.34) return 0
  const t = seconds < 0.11 ? seconds / 0.11 : (0.34 - seconds) / 0.23
  return side * t * t * (3 - 2 * t)
}

export function touchDistance(speed: number, pulse: number, cut = 0) {
  const pace = Math.min(1, speed / 8.5)
  const normal = 0.57 + 0.07 * pace + 0.21 * pace * pace * (1 - pulse * pulse)
  return normal + (0.438 - normal) * Math.abs(cut)
}
