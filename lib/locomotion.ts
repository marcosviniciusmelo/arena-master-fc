// Metres travelled per radian of leg motion. The field and the renderers
// share the same cadence, including short steps when jockeying backwards.
export function strideLength(speed: number, heightCm: number, forward: number) {
  const scale = Math.max(0.87, Math.min(1.14, heightCm / 180))
  return (0.178 + 0.044 * Math.min(speed, 9.6)) * scale * (0.82 + 0.18 * Math.max(0, forward))
}

export function touchDistance(speed: number, pulse: number) {
  const pace = Math.min(1, speed / 8.5)
  return 0.57 + 0.07 * pace + 0.21 * pace * pace * (1 - pulse * pulse)
}
