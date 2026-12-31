import { test } from 'node:test'
import assert from 'node:assert/strict'
import { euros, millions, fromMillions } from '../lib/money'

test('Todos os valores são milhões, inclusive saldos abaixo de um milhão ou acima de mil milhões', () => {
  assert.equal(euros(1_500_000_000), '€ 1.500 mi')
  assert.equal(euros(800_000), '€ 0,8 mi')
  assert.equal(euros(25_000), '€ 0,025 mi')
  assert.equal(euros(0), '€ 0 mi')
  for (const n of [1, 1250, 899999, 50_000_000, 999_987_654, 1_500_100_001])
    assert.equal(fromMillions(millions(n)), n)
})
test('Ofertas em milhões aceitam vírgula e ponto e nunca arredondam fração de euro', () => {
  for (const n of ['0,5', '0.50', ',5']) assert.equal(fromMillions(n), 500000)
  assert.equal(fromMillions('10'), 10000000)
  assert.equal(fromMillions(''), 0)
  for (const n of ['-2', '1e3', '1,2,3', '0.0000001', '1.000,00', 'Infinity'])
    assert.equal(fromMillions(n), null)
})
