import type { Match } from './types'

export const REPLAY_SECONDS = 120
// Each half takes a minute of playback. Leave the last move, in minute 90, time to finish.
export function matchTime(seconds: number) {
  return seconds <= 60 ? (seconds * 45) / 60 : 45 + ((seconds - 60) * 46) / 60
}
export function videoTime(minute: number) {
  return minute <= 45 ? (minute * 60) / 45 : 60 + ((minute - 45) * 60) / 46
}
export function timestamp(seconds: number) {
  return Math.floor(seconds / 60) + ':' + String(Math.floor(seconds % 60)).padStart(2, '0')
}

export const impactTime = (priorShot: boolean) => (priorShot ? 0.26 : 0.78)
export function goalTime(match: Match, minute: number) {
  const before = match.events?.find((event) => event.minute === minute - 1)
  return videoTime(minute + impactTime(before?.type === 'shot' || before?.type === 'longshot'))
}
