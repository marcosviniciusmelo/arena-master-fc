import * as T from 'three'
import type { PitchFrame } from '@/lib/pitch-motion'
import type { Player } from '@/lib/types'
import { keepers, type Kit } from './footballer'
import { playerLook } from '@/lib/player-look'
import { createAthleteModel } from './athlete-model'
import { buildSeed, createPoseSolver, newPose } from './athlete-pose'
import { pitchShadows } from './pitch-shadows'

export function createAthletes(scene: T.Scene) {
  const model = createAthleteModel(scene),
    shadows = pitchShadows(scene)
  const pose = newPose(),
    solve = createPoseSolver()
  const selected = new T.Mesh(
    new T.RingGeometry(0.582, 0.607, 56).rotateX(-Math.PI / 2),
    new T.MeshBasicMaterial({ color: 0xdbff65, transparent: true, opacity: 0.82, depthWrite: false }),
  )
  scene.add(selected)
  return {
    update(frame: PitchFrame, minute: number, kits: Kit[], players: Record<string, Player>) {
      model.begin()
      shadows.begin()
      const active = frame.actors[frame.active]
      selected.visible = !!active && Math.abs(active.dive) < 0.08
      if (active) selected.position.set(active.x, 0.026, active.y)
      for (let i = 0; i < frame.actors.length; i++) {
        const a = frame.actors[i],
          team = a.dir > 0 ? 0 : 1
        const seed = a.physique?.seed ?? buildSeed(a.id)
        solve(pose, frame, i, minute, seed)
        model.draw(
          pose,
          a.slot === 0 ? keepers[team] : kits[team],
          players[a.id]?.number || a.slot + 1,
          seed,
          a.slot === 0,
          playerLook(a.id),
          a.physique?.build,
        )
        shadows.draw(pose)
      }
      shadows.end(frame)
      model.end()
    },
    dispose() {
      shadows.dispose()
      model.dispose()
      scene.remove(selected)
      selected.geometry.dispose()
      selected.material.dispose()
    },
  }
}
