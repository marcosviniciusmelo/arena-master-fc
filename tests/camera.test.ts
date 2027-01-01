import test from 'node:test'
import assert from 'node:assert/strict'
import { perspectives, broadcastCamera, cameraFocus, W, H } from '../lib/camera'
import type { PitchFrame } from '../lib/pitch-motion'

test('todas as câmeras mantêm a bola no quadro nas laterais, escanteios, chutes e gols', () => {
  for (const mode of perspectives)
    for (const x of [-3.3, 0, 13, 52.5, 90, 105, 108.3])
      for (const y of [0, 4, 32, 34, 36, 64, 68]) {
        if ((x < 0 || x > 105) && Math.abs(y - 34) > 6) continue
        for (const z of [0, 0.9, 2.44, 5.6]) {
          for (const dx of [-6, 0, 6])
            for (const dy of [-4, 4]) {
              const view = broadcastCamera(mode, { x: x + dx, y: y + dy })
              const point = view(x, y, z)
              assert.ok(
                point.x >= 12 && point.x <= W - 12 && point.y >= 12 && point.y <= H - 12,
                JSON.stringify({ mode, x, y, z, dx, dy, point }),
              )
            }
        }
      }
})
test('a câmera acompanha um chute rápido sem usar quadros futuros', () => {
  const sample = (minute: number) => {
    assert.ok(minute >= 0 && minute <= 15)
    return { ball: minute === 15 ? { x: 103, y: 33, z: 1 } : { x: 52, y: 10, z: 0 } } as PitchFrame
  }
  const focus = cameraFocus(sample, 15, sample(15))
  assert.ok(focus.x >= 97 && focus.x < 103 && focus.y >= 29 && focus.y < 33)
})
test('a câmera tática é fixa e a aproximação aumenta o jogador', () => {
  const center = { x: 52.5, y: 34 }
  assert.deepEqual(
    broadcastCamera('Tática', center)(55, 23),
    broadcastCamera('Tática', { x: 1, y: 2 })(55, 23),
  )
  assert.ok(broadcastCamera('Perto', center)(52, 34).scale > broadcastCamera('TV', center)(52, 34).scale)
})
