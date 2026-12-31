import type { Player, Position, Style, Team } from './types'

// Slots are ordered from the goalkeeper forward and from left to right within each line.
export const formations: Record<string, string[]> = {
  '4-3-3': ['GOL', 'LE', 'ZAG', 'ZAG', 'LD', 'MC', 'VOL', 'MC', 'PE', 'CA', 'PD'],
  '4-4-2': ['GOL', 'LE', 'ZAG', 'ZAG', 'LD', 'ME', 'MC', 'MC', 'MD', 'CA', 'CA'],
  '4-2-3-1': ['GOL', 'LE', 'ZAG', 'ZAG', 'LD', 'VOL', 'VOL', 'ME', 'MEI', 'MD', 'CA'],
  '4-1-4-1': ['GOL', 'LE', 'ZAG', 'ZAG', 'LD', 'VOL', 'ME', 'MC', 'MC', 'MD', 'CA'],
  '4-5-1': ['GOL', 'LE', 'ZAG', 'ZAG', 'LD', 'ME', 'MC', 'MC', 'MC', 'MD', 'CA'],
  '3-4-3': ['GOL', 'ZAG', 'ZAG', 'ZAG', 'ME', 'MC', 'MC', 'MD', 'PE', 'CA', 'PD'],
  '3-5-2': ['GOL', 'ZAG', 'ZAG', 'ZAG', 'ME', 'MC', 'VOL', 'MC', 'MD', 'CA', 'CA'],
  '5-2-3': ['GOL', 'LE', 'ZAG', 'ZAG', 'ZAG', 'LD', 'MC', 'MC', 'PE', 'CA', 'PD'],
  '5-3-2': ['GOL', 'LE', 'ZAG', 'ZAG', 'ZAG', 'LD', 'MC', 'VOL', 'MC', 'CA', 'CA'],
  '5-4-1': ['GOL', 'LE', 'ZAG', 'ZAG', 'ZAG', 'LD', 'ME', 'MC', 'MC', 'MD', 'CA'],
}

export const styles: Record<Style, string> = {
  balanced: 'Equilibrado',
  attack: 'Ofensivo',
  defense: 'Defensivo',
  counter: 'Contra-ataque',
  press: 'Pressão alta',
}

export function rolePosition(role: string): Position {
  if (role === 'GOL') return 'GOL'
  if (['LE', 'ZAG', 'LD', 'DEF'].includes(role)) return 'DEF'
  if (['PE', 'CA', 'PD', 'ATA'].includes(role)) return 'ATA'
  return 'MEI'
}

export function formationOf(team: Team, catalog: Map<string, Player>): string {
  if (team.formation && Object.hasOwn(formations, team.formation)) return team.formation
  const groups = team.lineup.map((id) => catalog.get(id)?.position)
  const shape = ['DEF', 'MEI', 'ATA'].map((pos) => groups.filter((p) => p === pos).length).join('-')
  return Object.hasOwn(formations, shape) ? shape : '4-3-3'
}

export function effectiveRating(player: Player, role: string): number {
  const position = rolePosition(role)
  if (position === player.position) return player.rating
  if (position === 'GOL' || player.position === 'GOL') return 0
  return Math.max(1, player.rating - (position === 'MEI' || player.position === 'MEI' ? 6 : 13))
}

export function validTactics(players: Player[], formation: string): boolean {
  return (
    Object.hasOwn(formations, formation) &&
    players.length === 11 &&
    new Set(players.map((p) => p?.id)).size === 11 &&
    players.every((p, slot) => !!p && (p.position === 'GOL') === (slot === 0))
  )
}

export function arrange(players: Player[], formation: string, preferred: string[] = []): string[] {
  if (!Object.hasOwn(formations, formation)) return []
  const slots = formations[formation]
  const available = new Map(players.map((p) => [p.id, p]))
  const order = new Map(preferred.map((id, i) => [id, i]))
  const result = slots.map(() => '')
  function assign(slot: number, player: Player) {
    result[slot] = player.id
    available.delete(player.id)
  }
  // Retain natural starters in the same slots before filling gaps from the bench.
  slots.forEach((role, i) => {
    const player = available.get(preferred[i])
    if (player?.position === rolePosition(role)) assign(i, player)
  })
  // Every line gets first pick of its natural players before shortages draw from other lines.
  for (const natural of [true, false]) {
    slots.forEach((role, i) => {
      if (result[i]) return
      const pos = rolePosition(role)
      const candidates = Array.from(available.values()).filter((p) =>
        natural ? p.position === pos : pos !== 'GOL' && p.position !== 'GOL',
      )
      const rank = (p: Player) => order.get(p.id) ?? Infinity
      candidates.sort(
        (a, b) =>
          rank(a) - rank(b) || effectiveRating(b, role) - effectiveRating(a, role) || b.value - a.value,
      )
      if (candidates.length) assign(i, candidates[0])
    })
  }
  return result.every(Boolean) ? result : []
}
