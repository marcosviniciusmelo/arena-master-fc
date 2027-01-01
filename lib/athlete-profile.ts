import type { Player } from './types'

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
export function buildSeed(id: string) {
  let n = 77
  for (let k = 0; k < id.length; k++) n = (Math.imul(31, n) + id.charCodeAt(k)) & 65535
  return n
}

// Real measurements live on the player record. These ratios are only
// animation controls. Never expose a visual fallback as a roster fact.
export function athleteProfile(id: string, player: Player | undefined, keeper: boolean) {
  const seed = buildSeed(id)
  const cm = player?.heightCm
  const kg = player?.weightKg
  const height = cm && cm >= 145 && cm <= 220 ? cm : keeper ? 190 : 182
  const metres = height / 100
  const relative = metres / 1.82
  // Usual body width varies less than stature. Weight influences the volume
  // of the trunk and the limbs, within the limits of the articulated kit.
  const mass =
    kg && kg >= 45 && kg <= 125 ? clamp(Math.sqrt(kg / (75 * relative * relative)), 0.895, 1.12) : 1
  const build = clamp(1 + (mass - 1) * 1.13, 0.89, 1.13)
  const rhythm = Math.sin(0.8195 * seed)
  const stride = relative * (1 + 0.017 * rhythm)
  const above = player?.foot === 'left' ? 1 : player?.foot === 'right' ? -1 : 0
  return {
    seed,
    height,
    build,
    scale: metres / 1.867,
    width: Math.pow(relative, 0.67) * 0.976 * build,
    stride,
    side: above,
    // Two athletes of equal height still have different arm carriage.
    pump: 0.97 + 0.08 * Math.sin(0.574 * seed),
    swing: 0.96 + 0.06 * rhythm,
    headSize: Math.pow(relative, 0.38) * 0.98,
  }
}
export type AthleteProfile = ReturnType<typeof athleteProfile>
