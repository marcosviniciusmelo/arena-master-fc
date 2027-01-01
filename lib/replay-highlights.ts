import { goalTime, REPLAY_SECONDS, videoTime } from './playback'
import type { Match, MatchEvent } from './types'

// Both clocks are in seconds. Start and end are in the full replay. Offset is
// the same segment's start on the shorter, continuously seekable highlights rail.
export type Clip = { start: number; end: number; offset: number }
export const wholeMatch: readonly Clip[] = [{ start: 0, end: REPLAY_SECONDS, offset: 0 }]

export function durationOf(clips: readonly Clip[]) {
  const last = clips.at(-1)
  return last ? last.offset + last.end - last.start : 0
}

export function highlights(match: Match): Clip[] {
  // Goals in old saves may be the only events we have. Always include them,
  // even when the match has more goals than our normal number of highlights.
  const moments = new Set<number>()
  for (const g of match.goals ?? []) moments.add(goalTime(match, g.minute))
  const rank: Partial<Record<MatchEvent['type'], number>> = {
    save: 6,
    miss: 5,
    longshot: 4,
    shot: 3,
    tackle: 2,
    chance: 1,
  }
  const candidates: { at: number; rank: number }[] = []
  for (const event of match.events ?? []) {
    if (event.type === 'goal') moments.add(goalTime(match, event.minute))
    const weight = rank[event.type]
    if (!weight) continue
    // Saves and misses use the same moment of impact as a goal.
    const at =
      event.type === 'save' || event.type === 'miss'
        ? goalTime(match, event.minute)
        : videoTime(event.minute + 0.75)
    candidates.push({ at, rank: weight })
  }
  // Prefer decisive plays while spreading them out across the two halves.
  while (moments.size < 5) {
    let best = -1,
      maxScore = -1
    for (const candidate of candidates) {
      const distance = Math.min(...[...moments].map((at) => Math.abs(at - candidate.at)))
      if (distance < 6) continue
      const score = candidate.rank + Math.min(3, distance / 15)
      if (score > maxScore) {
        best = candidate.at
        maxScore = score
      }
    }
    if (best < 0) break
    moments.add(best)
  }
  const clips: Clip[] = []
  for (const at of [...moments].sort((a, b) => a - b)) {
    const start = Math.max(0, Math.floor(at - 3.25))
    const end = Math.min(REPLAY_SECONDS, Math.ceil(at + 1.15))
    const last = clips.at(-1)
    if (last && start <= last.end + 1) last.end = end
    else clips.push({ start, end, offset: durationOf(clips) })
  }
  return clips
}

export function frameAt(clips: readonly Clip[], elapsed: number) {
  const index = Math.max(
    0,
    clips.findLastIndex((clip) => elapsed >= clip.offset),
  )
  const clip = clips[index] ?? wholeMatch[0]
  const time = Math.min(clip.end, clip.start + Math.max(0, elapsed - clip.offset))
  const edge = Math.min(
    index ? time - clip.start : Infinity,
    index < clips.length - 1 ? clip.end - time : Infinity,
  )
  // Fixed source-time fade so a seek, pause or speed change never drifts.
  return { time, index, shade: Math.max(0, 1 - edge / 0.16) }
}

export function railTime(clips: readonly Clip[], sourceTime: number) {
  for (const clip of clips) {
    if (sourceTime < clip.end) return clip.offset + Math.max(0, sourceTime - clip.start)
  }
  return durationOf(clips)
}

export function seekGoal(at: number, now: number, paused: boolean) {
  // A paused jump shows the score at impact. In motion, include the final pass
  // and shot. If already inside that run-up, jump to the shot without rewinding.
  if (paused) return Math.min(REPLAY_SECONDS, at + 0.15)
  return Math.max(0, now < at - 3 ? at - 3 : Math.max(now, at - 0.38))
}
