import { test } from 'node:test'
import assert from 'node:assert/strict'
import clubs from '../data/clubs.json'
import { uniforms } from '../ui/footballer'

test('O mandante mantém seu uniforme e o visitante se distingue também no minimapa', () => {
  const rgb = (hex: string) => [1, 3, 5].map((start) => parseInt(hex.slice(start, start + 2), 16))
  const fallback = uniforms('unknown', 'unknown')[0]
  for (const { id: home } of clubs) {
    const [original] = uniforms(home, 'unknown')
    assert.notDeepEqual(original, fallback, home)
    for (const { id: away } of clubs) {
      if (home === away) continue
      const [a, b] = uniforms(home, away)
      assert.deepEqual(a, original)
      const other = rgb(b.shirt)
      const distance = Math.hypot(...rgb(a.shirt).map((value, i) => value - other[i]))
      assert.ok(distance >= 120, home + ' × ' + away)
    }
  }
})

test('As camisas com detalhes especiais mantêm o desenho e trocam só em conflito', () => {
  const [sporting, benfica] = uniforms('sporting', 'benfica')
  assert.equal(sporting.pattern, 'hoops')
  assert.deepEqual(benfica, uniforms('benfica', 'sporting')[0])
  assert.equal(uniforms('stuttgart', 'newcastle')[0].pattern, 'band')
  assert.equal(uniforms('monaco', 'porto')[0].pattern, 'sash')
  assert.equal(uniforms('galatasaray', 'porto')[0].pattern, 'halves')
  const [newcastle, juventus] = uniforms('newcastle', 'juventus')
  assert.ok(newcastle.stripe)
  assert.notEqual(juventus.shirt, uniforms('juventus', 'newcastle')[0].shirt)
  assert.notEqual(juventus.shirt, newcastle.stripe)
})
