// Adjust only the WebGL drawing buffer. The clock, camera and touch coordinates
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
