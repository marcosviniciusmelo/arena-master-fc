import type { PitchFrame } from './pitch-motion'

export const perspectives = ['TV', 'Perto', 'Tática'] as const
export type CameraMode = (typeof perspectives)[number]
export type ViewPoint = { x: number; y: number; scale: number }
export type Project = (x: number, y: number, z?: number) => ViewPoint
export const clamp = (x: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, x))
export const W = 1000
export const H = 549

/** A sideline camera tilted down towards the play. Ground units are metres. */
export function broadcastCamera(mode: CameraMode, focus: { x: number; y: number }): Project {
  if (mode === 'Tática')
    return (x, y, z = 0) => ({ x: 500 + (x - 52.5) * 8.48, y: 326 + (y - 34) * 5.64 - z * 3.1, scale: 8.48 })
  const close = mode === 'Perto'
  const range = close ? 68 : 85
  const lens = close ? 1810 : 1520
  const sin = close ? 0.44 : 0.535,
    cos = Math.sqrt(1 - sin * sin)
  const centerY = clamp(34 + (focus.y - 34) * (close ? 0.845 : 0.72), 5, 63)
  const centerX = clamp(52.5 + (focus.x - 52.5) * (close ? 0.96 : 0.89), close ? 10 : 15, close ? 95 : 90)
  return (x, y, z = 0) => {
    const depth = y - centerY
    const scale = lens / Math.max(14, range - depth * cos - z * sin)
    return { x: 500 + (x - centerX) * scale, y: 295 + (depth * sin - z * cos) * scale, scale }
  }
}

/** Follow only past samples. Fast shots keep their lead room without looking up the result. */
export function cameraFocus(sample: (m: number) => PitchFrame, now: number, frame: PitchFrame) {
  const { ball } = frame
  const recent = sample(Math.max(0, now - 0.105)).ball,
    earlier = sample(Math.max(0, now - 0.245)).ball
  const x = ball.x * 0.48 + recent.x * 0.34 + earlier.x * 0.18
  const y = ball.y * 0.45 + recent.y * 0.35 + earlier.y * 0.2
  return { x: clamp(x, ball.x - 6, ball.x + 6), y: clamp(y, ball.y - 4, ball.y + 4) }
}
