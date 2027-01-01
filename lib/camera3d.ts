import { clamp } from './camera'
export const angles = ['TV 3D', 'Perto', 'Gol', 'Tática'] as const
export type Angle = (typeof angles)[number]
export type Orbit = { yaw: number; lift: number; zoom: number; goal: 1 | -1 }
export const initialOrbit = (): Orbit => ({ yaw: 0, lift: 0, zoom: 1, goal: 1 })
export type CameraRig = { eye: [number, number, number]; aim: [number, number, number]; fov: number }

// Y is height. Pitch y runs across the field and becomes the world Z axis.
// Independent of elapsed wall time so pausing and seeking keep the same angle.
export function matchRig(
  mode: Angle,
  focus: { x: number; y: number },
  ball: { x: number; y: number; z: number },
  orbit: Orbit,
): CameraRig {
  const manual = !!(orbit.yaw || orbit.lift || orbit.zoom !== 1)
  if (mode === 'Tática') {
    const radius = 95.5 * orbit.zoom
    const tilt = clamp(1.3 + orbit.lift, 0.62, 1.5)
    const axis = radius * Math.cos(tilt)
    return {
      eye: [52.5 + Math.sin(orbit.yaw) * axis, radius * Math.sin(tilt), 31.5 + Math.cos(orbit.yaw) * axis],
      aim: [52.5, 0, 31.5],
      fov: 49,
    }
  }
  const far = mode === 'TV 3D'
  const near = mode === 'Perto'
  const sign = orbit.goal
  const facing = Math.sin(((focus.x - 52.5) * Math.PI) / 110)
  const atGoal = mode === 'Gol'
  const dx = atGoal ? sign * (sign > 0 ? 113.2 - ball.x : ball.x + 8.2) : 0
  const dz = atGoal ? 34 - ball.y + (sign > 0 ? 5 : -5) : 0
  // Ease out of the tight lens when a pass or shot carries the ball
  // away. This is derived from preceding samples, never the goal result.
  const space = clamp((Math.hypot(focus.x - ball.x, focus.y - ball.y) - 0.85) / 3.8, 0, 1)
  const wide = space * space * (3 - 2 * space)
  const tracking = atGoal ? 0.1 : manual ? 0.17 : near ? 0.48 - 0.28 * wide : 0.71
  const x = ball.x + (focus.x - ball.x) * tracking
  const z = ball.y + (focus.y - ball.y) * tracking
  const height = far ? 1.22 : near ? 0.97 : 1.13
  const aim: [number, number, number] = [x, height + ball.z * (atGoal || near || manual ? 0.72 : 0.51), z]
  const yaw = (far ? -0.77 * facing : near ? -0.975 * facing : Math.atan2(dx, dz)) + orbit.yaw
  const distance = atGoal ? Math.max(9, Math.hypot(dx, dz)) : near ? 8.95 + 4.6 * wide : 24.5 + 3.5 * wide
  const angle = atGoal ? Math.atan2(4 + distance * 0.048, distance) : near ? 0.134 + 0.045 * wide : 0.301
  const pitch = clamp(angle + orbit.lift, 0.076, 1.44)
  const r = distance * orbit.zoom
  const d = r * Math.cos(pitch)
  const y = height + r * Math.sin(pitch) + ball.z * 0.31
  const fov = atGoal ? clamp(58 - distance * 0.56, 20, 53) : near ? 35.5 : 34
  return { eye: [x + Math.sin(yaw) * d, y, z + Math.cos(yaw) * d], aim, fov }
}
