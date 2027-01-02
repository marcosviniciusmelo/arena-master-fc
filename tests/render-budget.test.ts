import assert from 'node:assert/strict'
import test from 'node:test'
import { renderBudget } from '../lib/render-budget'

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
