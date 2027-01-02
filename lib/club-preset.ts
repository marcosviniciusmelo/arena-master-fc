// Keep protected clubs and the creator's pick even when they occur at the
// end of the catalog. Retain the current selection before filling free places.
export function clubPreset(
  catalog: readonly string[],
  selected: readonly string[],
  locked: ReadonlySet<string>,
  creatorClubId?: string,
) {
  const picks = new Set(locked)
  if (creatorClubId && selected.includes(creatorClubId)) picks.add(creatorClubId)
  if (picks.size > 16) return null
  for (const id of [...selected, ...catalog]) {
    if (picks.size === 16) break
    picks.add(id)
  }
  return picks.size === 16 ? catalog.filter((id) => picks.has(id)) : null
}
