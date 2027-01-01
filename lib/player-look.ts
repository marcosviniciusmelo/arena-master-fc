import profiles from '../data/appearance.json'

export const haircuts = [
  'shaved',
  'crop',
  'quiff',
  'curls',
  'braids',
  'swept',
  'bun',
  'coils',
  'locks',
  'bald',
  'buzz',
] as const
export type Cut = (typeof haircuts)[number]
export type PlayerLook = Readonly<{ skin: string; hair: string; cut: Cut; roots?: string }>

// Swatches are reviewed once against the local kit photos. Both renderers share
// the same lookup, including historical lineups and players traded mid-season.
const looks = new Map<string, PlayerLook>(Object.entries(profiles) as [string, PlayerLook][])
const fallback: PlayerLook = { skin: '#bb7956', hair: '#38271f', cut: 'crop' }
export function playerLook(id: string): PlayerLook {
  return looks.get(id) ?? fallback
}
