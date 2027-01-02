import assert from 'node:assert/strict'
import test from 'node:test'
import { clubPreset } from '../lib/club-preset'

const catalog = Array.from({ length: 32 }, (_, i) => String(i + 1))

test('o atalho de 16 preserva o clube do criador, os treinadores e os demais clubes protegidos', () => {
  const locked = new Set(['30', '31'])
  const result = clubPreset(catalog, catalog, locked, '32')
  assert.deepEqual(result, [...catalog.slice(0, 13), '30', '31', '32'])
  assert.deepEqual([...locked], ['30', '31'])
})

test('ao completar uma seleção manual, mantém os clubes escolhidos e não duplica inscrições', () => {
  const chosen = ['25', '29', '30']
  const result = clubPreset(catalog, chosen, new Set(['25', '32']))
  assert.deepEqual(result, [...catalog.slice(0, 12), ...chosen, '32'])
  assert.deepEqual(clubPreset(catalog, result!, new Set()), result)
})

test('o atalho fica indisponível se houver clubes protegidos demais ou catálogo insuficiente', () => {
  assert.equal(clubPreset(catalog, catalog, new Set(catalog.slice(0, 17))), null)
  assert.equal(clubPreset(catalog.slice(0, 15), [], new Set()), null)
})
