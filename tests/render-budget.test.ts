import assert from 'node:assert/strict'
import test from 'node:test'
import { renderBudget, bufferDensity } from '../lib/render-budget'

test('Em tela densa o campo começa leve e recupera nitidez só após fluidez sustentada', () => {
  const view = renderBudget(true)
  const initial = view.scale
  assert.ok(initial < 1)
  for (let i = 0; i < 80; i++) assert.equal(view.sample(1 / 60), false)
  view.reset()
  for (let i = 0; i < 80; i++) assert.equal(view.sample(1 / 60), false)
  for (let i = 0; i < 400; i++) view.sample(1 / 60)
  assert.equal(view.scale, 1)
})

test('Quadros muito demorados reduzem a carga, sem reagir a travamento isolado ou retorno da pausa', () => {
  const view = renderBudget(false)
  for (const dt of [1, 0.18, 1 / 60, 0, 0.04, 3]) assert.equal(view.sample(dt), false)
  assert.equal(view.scale, 1)
  for (let i = 0; i < 5; i++) view.sample(0.18)
  assert.ok(view.scale < 1)
  for (let i = 0; i < 90; i++) view.sample(0.07)
  assert.equal(view.scale, 0.6)
})

test('Tela a 30 Hz mantém resolução estável, sem alternar de nível', () => {
  const view = renderBudget(true)
  const initial = view.scale
  for (let i = 0; i < 300; i++) assert.equal(view.sample(1 / 30), false)
  assert.equal(view.scale, initial)
})

test('o desenho respeita os limites em retrato, paisagem e alta densidade sem reduzir mais que o necessário', () => {
  for (const mode of ['play', 'light', 'replay'] as const) {
    const density = bufferDensity(844, 390, 3, 0.8, mode)
    assert.equal(density, bufferDensity(390, 844, 3, 0.8, mode))
    assert.ok(density >= 1.4 && density <= 1.55)
    assert.equal(bufferDensity(844, 390, 1, 0.6, mode), 1)
    assert.ok(bufferDensity(844, 390, 3, 0.6, mode) < density)
    assert.ok(bufferDensity(844, 390, 3, 1, mode) > density)
    assert.ok(bufferDensity(2800, 1600, 3, 1, mode) * 2800 <= 2048)
  }
})
