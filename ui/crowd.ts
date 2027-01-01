import type { PitchFrame } from '@/lib/pitch-motion'

// Local, non-musical effects. Keep audio off until a user gesture.
export function openStadiumAudio() {
  const ctx = new AudioContext()
  const mix = ctx.createGain()
  mix.gain.value = 0
  mix.connect(ctx.destination)
  const noise = ctx.createBuffer(2, ctx.sampleRate * 3, ctx.sampleRate)
  for (let ch = 0; ch < 2; ch++) {
    const samples = noise.getChannelData(ch)
    for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1
  }
  const layer = (hz: number, q: number, volume: number) => {
    const noiseSource = ctx.createBufferSource()
    noiseSource.buffer = noise
    noiseSource.loop = true
    const filter = ctx.createBiquadFilter()
    filter.type = 'bandpass'
    filter.frequency.value = hz
    filter.Q.value = q
    const out = ctx.createGain()
    out.gain.value = volume
    noiseSource.connect(filter).connect(out).connect(mix)
    noiseSource.start(0, Math.random() * 2.6)
    return out.gain
  }
  const low = layer(340, 0.7, 0.11),
    roar = layer(780, 2, 0.04),
    air = layer(1550, 3, 0.014),
    thud = layer(120, 1.25, 0)
  let last = -1,
    kick = -1,
    playing = false
  function play(value: boolean) {
    if (value === playing) return
    playing = value
    mix.gain.setTargetAtTime(value ? 0.64 : 0, ctx.currentTime, 0.026)
    last = -1
  }
  function update(frame: PitchFrame, minute: number) {
    if (!playing) return
    const dt = minute - last,
      now = ctx.currentTime,
      event = frame.event
    const travel = dt > 0 && dt < 0.18
    if (!travel) kick = -1
    const near = Math.abs(frame.ball.x - 52.5) / 52.5
    const phase = minute - event.minute
    if (travel && frame.actors.some((a) => a.kick > 0.32) && minute - kick > 0.2) {
      thud.cancelScheduledValues(now)
      thud.setValueAtTime(0.96, now)
      thud.exponentialRampToValueAtTime(0.001, now + 0.115)
      kick = minute
    }
    const crossed = phase >= frame.impact && last < event.minute + frame.impact
    if (travel && crossed && ['goal', 'save', 'miss'].includes(event.type)) {
      const scored = event.type === 'goal'
      for (const [band, peak, base] of [
        [roar, scored ? 0.87 : 0.29, 0.046],
        [air, scored ? 0.32 : 0.07, 0.017],
      ] as const) {
        band.cancelScheduledValues(now)
        band.setTargetAtTime(peak, now, 0.081)
        band.setTargetAtTime(base, now + (scored ? 0.74 : 0.22), scored ? 0.63 : 0.26)
      }
    }
    if (!travel) {
      for (const [param, base] of [
        [roar, 0.046],
        [air, 0.017],
        [thud, 0],
      ] as const) {
        param.cancelScheduledValues(now)
        param.setTargetAtTime(base, now, 0.025)
      }
    }
    low.setTargetAtTime(0.083 + 0.115 * near * near + 0.018 * Math.cos(minute * 7), now, 0.15)
    last = minute
  }
  return {
    play,
    update,
    resume: () => ctx.resume(),
    close: () => {
      void ctx.close()
    },
  }
}
