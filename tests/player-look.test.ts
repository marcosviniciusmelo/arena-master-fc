import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import clubs from '../data/clubs.json'
import colors from '../data/appearance.json'
import type { Club } from '../lib/types'
import { haircuts, playerLook } from '../lib/player-look'
import { athleteProfile } from '../lib/athlete-profile'
import type { PitchActor } from '../lib/pitch-motion'
import { footballer } from '../ui/footballer'

const players = (clubs as Club[]).flatMap((c) => c.players)

test('cada cor e corte corresponde ao retrato local revisado, pelo ID do jogador', () => {
  for (const p of players) {
    const look = playerLook(p.id)
    const file = readFileSync(join('public', p.photo))
    const ref = colors[p.id as keyof typeof colors]
    assert.ok(ref, p.name)
    assert.equal(createHash('sha256').update(file).digest('hex').slice(0, 12), ref.photo, p.name)
    assert.equal(look, ref)
    assert.ok(haircuts.includes(look.cut), p.name)
    for (const tone of [look.skin, look.hair, look.roots ?? look.hair])
      assert.match(tone, /^#[0-9a-f]{6}$/i, p.name)
    const physique = athleteProfile(p.id, p, p.position === 'GOL')
    assert.equal(physique.height, p.heightCm)
    assert.equal(physique.side, p.foot === 'left' ? 1 : p.foot === 'right' ? -1 : 0)
  }
})
test('o jogador mantém sua paleta entre clubes e posições, inclusive no modo leve', () => {
  const kit = { shirt: '#fff', shorts: '#eee', socks: '#ccc', trim: '#333' }
  const samples = new Set<string>()
  const paint = {
    strokeStyle: '',
    fillStyle: '',
    beginPath() {},
    arc() {},
    moveTo() {},
    lineTo() {},
    stroke() {
      samples.add(this.strokeStyle)
    },
    fill() {
      samples.add(this.fillStyle)
    },
  }
  for (const p of players) {
    const look = playerLook(p.id)
    const actor = {
      id: p.id,
      x: 52,
      y: 33,
      vx: 3,
      vy: 0,
      kick: 0.2,
      dive: 0,
      stride: 1,
      heading: 0,
      turn: 0,
      control: 1,
      physique: athleteProfile(p.id, p, false),
    }
    for (const [team, slot, dir] of [
      ['home', 1, 1],
      ['away', 9, -1],
    ] as const) {
      samples.clear()
      const a: PitchActor = { ...actor, team, slot, dir }
      footballer(
        paint as unknown as CanvasRenderingContext2D,
        (x, y) => ({ x, y, scale: 4 }),
        a,
        kit,
        9,
        { x: 55, y: 34 },
        1,
        0,
      )
      assert.ok(samples.has(look.skin), p.name)
      if (look.cut !== 'bald') assert.ok(samples.has(look.hair + (look.cut === 'shaved' ? '91' : '')), p.name)
    }
  }
  assert.equal(playerLook('unknown'), playerLook('constructor'))
})
