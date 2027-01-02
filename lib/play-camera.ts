import type { Side } from './arcade'
import type { CameraRig } from './camera3d'
import type { PitchFrame } from './pitch-motion'

const limit = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n))
const blend = (a: number, b: number, t: number) => a + (b - a) * t
const radians = Math.PI / 180

/** One per match view. Pitch y is world Z. The visitor looks across the opposite sideline. */
export function createPlayCamera() {
  let lastSide: Side | undefined
  let lastX = 0,
    lastY = 0,
    vx = 0,
    vy = 0
  let x = 52.5,
    y = 34,
    lift = 0,
    zoom = 0,
    offsetX = 0,
    offsetY = 0,
    targetSpace = 1,
    space = 1

  return (
    frame: PitchFrame,
    side: Side,
    aspect: number,
    mode: 'tv' | 'close',
    dt: number,
    landing?: { x: number; y: number },
    preview?: { x: number; y: number },
  ): CameraRig => {
    const b = frame.ball
    const aiming = !!preview && !landing
    const p = landing ?? preview ?? frame.actors[frame.active] ?? b
    // Track the carrier's centre while dribbling. The ball alternates between
    // feet every stride, which would otherwise rock the camera at running pace.
    const carrier = frame.event.type === 'chance' ? frame.actors[frame.source] : undefined
    const focus = carrier ?? b
    const sign = side === 0 ? 1 : -1
    const ratio = Number.isFinite(aspect) ? limit(aspect, 0.4, 3.8) : 1.8
    // Never sweep across the pitch on a restart, tab restore or change of team.
    const reset = lastSide !== side || dt > 0.32 || Math.hypot(focus.x - lastX, focus.y - lastY) > 10
    const elapsed = dt > 0 ? Math.min(dt, 0.32) : 0
    const ease = (rate: number) => (reset ? 1 : 1 - Math.exp(-rate * elapsed))
    if (reset) vx = vy = 0
    else if (elapsed) {
      vx = blend(vx, limit((focus.x - lastX) / elapsed, -40, 40), ease(7))
      vy = blend(vy, limit((focus.y - lastY) / elapsed, -40, 40), ease(7))
    }
    lastSide = side
    lastX = focus.x
    lastY = focus.y
    zoom = blend(zoom, mode === 'close' ? 1 : 0, ease(7))

    // Frame by metres, not by a fixed vertical FOV. A portrait screen still
    // shows the next passing lane. Widen gently when control jumps to a receiver.
    // Leave room either side for the passing triangle on upright phones.
    const span = Math.max(23.8 + (ratio - 0.7) * 5, limit(22 + (ratio - 0.7) * 17, 19, 49))
    const base = span / (1 + 0.45 * zoom)
    const dx = p.x - focus.x,
      dy = p.y - focus.y
    // The near touchline is foreshortened. On a cross open the lens early
    // enough for the landing circle and the ball to share the middle of the screen.
    const incoming = (!!landing || aiming) && dy * sign > 0
    const spread = Math.max(Math.abs(dx), Math.abs(dy) * ratio * (incoming ? 0.83 : 0.54))
    const widen = limit(
      Math.max((spread + 3) / 0.63, (b.z + 1.1) * ratio * 2) / base,
      1,
      landing ? 1.78 : aiming ? 1.32 : 1.42,
    )
    targetSpace = blend(targetSpace, widen, ease(12))
    space = blend(space, targetSpace, ease(targetSpace > space ? (landing ? 8 : 6) : 2.8))
    const width = base * space
    const height = width / ratio
    const leadX = limit(vx * 0.15, -width * 0.1, width * 0.1)
    const leadY = limit(vy * 0.12, -height * 0.14, height * 0.14)
    const margin = width * 0.16
    const line = limit(height * 0.135, 1.5, 4.3)
    const bias = sign * width * 0.05 * limit(1 - spread / 12, 0, 1)
    // Clamp tracking lag on fast clearances. Limit the room given to the
    // receiver so that an unusually long pass can never remove the ball.
    const roomX = width * 0.205
    const roomY = Math.min(6, height * 0.275) + Math.min(5, Math.max(0, space - 1.32) * 11)
    // Lead the ball immediately. Ease the framing of the selected player
    // separately so switching to a distant receiver never whips the camera.
    // Preview changes can be faster than the thumb release. Ease toward the
    // marked teammate while the carrier remains the tracking anchor.
    const reframe = ease(aiming ? 6.5 : 10)
    offsetX = blend(offsetX, limit(bias + dx * 0.4, -roomX, roomX), reframe)
    offsetY = blend(offsetY, limit(dy * (incoming ? 0.56 : 0.36), -roomY, roomY), reframe)
    const aimX = limit(focus.x + leadX + offsetX, margin, 105 - margin)
    const aimY = limit(focus.y + leadY + offsetY, line, 68 - line)
    x = limit(blend(x, aimX, ease(8.5)), b.x - roomX, b.x + roomX)
    y = limit(blend(y, aimY, ease(8)), b.y - roomY, b.y + roomY)
    lift = blend(lift, carrier ? 0 : b.z * 0.48, ease(10))
    lift = limit(lift, Math.max(0, b.z * 0.48 - 0.45), b.z * 0.48 + 0.45)

    // Gently yaw toward the goal, always from inside the posts, to avoid
    // filming through the net. Raise the lens along the near touchline.
    const yaw = -0.18 * Math.tanh((x - 52.5) / 31)
    const near = limit(((y - 34) * sign - 8) / 22, 0, 1)
    const tilt = (30.5 - zoom * 9 + near * (3.5 + zoom * 3.5)) * radians
    const aimHeight = 0.73 + lift
    const radius = (31.5 - zoom * 10.2) * Math.sqrt(space)
    // The second tier begins 22 m behind the touchline. Keep the rig
    // above the first tier and below the 29 m roof, even on a long pass.
    const edge = side ? y : 68 - y
    const reach = Math.min(radius * Math.cos(tilt), edge + 19)
    const distance = reach / Math.cos(tilt)
    return {
      aim: [x, aimHeight, y],
      eye: [
        x + Math.sin(yaw) * reach,
        aimHeight + Math.sin(tilt) * distance,
        y + sign * Math.cos(yaw) * reach,
      ],
      fov: (2 * Math.atan2(height, 2 * distance)) / radians,
    }
  }
}
