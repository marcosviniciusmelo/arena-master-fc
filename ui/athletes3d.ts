import * as T from 'three'
import type { PitchFrame } from '@/lib/pitch-motion'
import type { Player } from '@/lib/types'
import { keepers, type Kit } from './footballer'
import { playerLook, type PlayerLook } from '@/lib/player-look'
import { createAthleteModel } from './athlete-model'
import { buildSeed, createPoseSolver, newPose } from './athlete-pose'
import { pitchShadows } from './pitch-shadows'

// Original, non-portrait avatars for the interactive camera.
const looks: PlayerLook[] = [
  { skin: '#a6613f', hair: '#251c18', cut: 'coils' },
  { skin: '#c98356', hair: '#351f16', cut: 'swept' },
  { skin: '#79432e', hair: '#201916', cut: 'buzz' },
  { skin: '#eba57d', hair: '#65472c', cut: 'crop' },
  { skin: '#db9362', hair: '#231d18', cut: 'curls' },
  { skin: '#efb58a', hair: '#b88747', cut: 'quiff' },
  { skin: '#8d4e34', hair: '#1b1613', cut: 'crop' },
  { skin: '#df956b', hair: '#30261c', cut: 'bun' },
]
export function createAthletes(scene: T.Scene, interactive = false, compact = interactive) {
  const bounds = new T.Sphere(new T.Vector3(), 2.55)
  const model = createAthleteModel(scene, compact, compact && !interactive),
    shadows = pitchShadows(scene)
  const prepareShirt = 'prepareShirt' in model ? model.prepareShirt : undefined
  const prepareFace = 'prepareFace' in model ? model.prepareFace : undefined
  const pose = newPose(),
    solve = createPoseSolver()
  const selected = new T.Mesh(
    new T.RingGeometry(0.582, 0.607, 56).rotateX(-Math.PI / 2),
    new T.MeshBasicMaterial({ color: 0xdbff65, transparent: true, opacity: 0.82, depthWrite: false }),
  )
  scene.add(selected)
  return {
    update(
      frame: PitchFrame,
      minute: number,
      kits: Kit[],
      players: Record<string, Player>,
      visible?: T.Frustum,
    ) {
      model.begin()
      shadows.begin()
      const active = frame.actors[frame.active]
      selected.visible = !interactive && !!active && Math.abs(active.dive) < 0.08
      if (active) selected.position.set(active.x, 0.026, active.y)
      for (let i = 0; i < frame.actors.length; i++) {
        const a = frame.actors[i],
          team = a.dir > 0 ? 0 : 1,
          kit = a.slot === 0 ? keepers[team] : kits[team],
          shirtNo = players[a.id]?.number || a.slot + 1
        prepareShirt?.(i, kit, shirtNo)
        const look = interactive ? looks[(i * 3 + Math.floor(i / 8)) % looks.length] : playerLook(a.id)
        const seed = a.physique?.seed ?? buildSeed(a.id)
        prepareFace?.(i, look, seed)
        if (compact && visible) {
          // Allow for all limbs and the projected shadow at the edge of the picture.
          bounds.center.set(a.x, 0.9, a.y)
          if (!visible.intersectsSphere(bounds)) continue
        }
        solve(pose, frame, i, minute, seed)
        model.draw(pose, kit, shirtNo, seed, a.slot === 0, look, a.physique?.build, compact ? i : undefined)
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
