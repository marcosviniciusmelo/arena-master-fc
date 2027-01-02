// Adjust the drawing buffer. The clock, camera and touch coordinates
// use real seconds and CSS pixels. Discrete levels avoid resize noise.
const scales = [1, 0.9, 0.8, 0.7, 0.6] as const

export function renderBudget(dense: boolean) {
  let level = dense ? 2 : 0
  let frames = 0,
    slow = 0,
    severe = 0,
    smooth = 0
  function reset() {
    frames = slow = severe = smooth = 0
  }
  return {
    get scale() {
      return scales[level]
    },
    reset,
    sample(dt: number) {
      // Ignore a single hitch, mounting, leaving the tab and resuming from pause.
      if (!(dt > 0 && dt < 0.5)) {
        reset()
        return false
      }
      frames++
      if (dt > 0.026) slow++
      if (dt > 0.042) severe++
      smooth = dt < 0.02 ? smooth + 1 : Math.max(0, smooth - 10)
      let next = level
      // React quickly to GPU overload. A stable 30 Hz display alone is not a
      // reason to keep shrinking the image below the default mobile level.
      if (severe >= 5) next = Math.min(scales.length - 1, level + 1)
      else if (slow >= 8 && level < 2) next++
      else if (smooth >= 150 && level > 0) next--
      if (frames >= 16) frames = slow = severe = 0
      if (next === level) return false
      level = next
      reset()
      return true
    },
  }
}

// Keep the field in CSS pixels, including the joystick and the player marker.
// Bound memory on high-DPR phones before the first slow frame arrives.
export function bufferDensity(
  width: number,
  height: number,
  dpr: number,
  scale: number,
  mode: 'play' | 'replay' | 'light',
) {
  const light = mode === 'light'
  const phone = Math.min(width, height) <= 620 && dpr >= 1.5
  const maximum = phone ? (light ? 1.82 : 1.9) : light ? 2 : 2.1
  const pixelLimit = phone ? 1100000 : light ? 1800000 : 1540000
  const budget = Math.min(
    Math.sqrt(pixelLimit / Math.max(1, width * height)),
    2048 / Math.max(width, height, 1),
  )
  const target = Math.min(maximum, dpr || 1, budget)
  return Math.min(target, Math.max(1, target * scale))
}
