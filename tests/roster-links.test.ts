import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { test } from 'node:test'
import { catalogMatch, referencePhoto } from '../lib/roster-links'
import type { FootballResult } from '../lib/football'

type Athlete = FootballResult['players'][number]
const example: Athlete = { id: '730', name: 'T. Courtois', position: 'GOL', number: 1, photo: '' }

test('IDs locais só identificam atletas da mesma fonte e do clube correto', () => {
  const local = { ...example, id: '108390', name: 'Thibaut Courtois' }
  assert.equal(catalogMatch(local, 'real-madrid', true)?.id, '108390')
  assert.equal(catalogMatch(local, 'barcelona', true), undefined)
  assert.equal(catalogMatch({ ...local, name: 'Sergio Mestre' }, 'real-madrid', false), undefined)
})

test('nomes abreviados exigem posição e camisa compatíveis', () => {
  assert.equal(catalogMatch(example, 'real-madrid', false)?.name, 'Thibaut Courtois')
  assert.equal(catalogMatch({ ...example, number: null }, 'real-madrid', false), undefined)
  assert.equal(catalogMatch({ ...example, position: 'DEF' }, 'real-madrid', false), undefined)
  assert.equal(catalogMatch({ ...example, name: 'J. Mestre' }, 'real-madrid', false), undefined)
})

test('apelidos conferidos exigem nome, clube e ID da API', () => {
  const alvaro = { ...example, id: '284300', name: 'Álvaro Fernández', position: 'DEF' as const, number: 18 }
  assert.equal(catalogMatch(alvaro, 'real-madrid', false)?.name, 'Álvaro Carreras')
  assert.equal(catalogMatch({ ...alvaro, id: '1' }, 'real-madrid', false), undefined)
  assert.equal(catalogMatch({ ...alvaro, name: 'Jesús Fortea' }, 'real-madrid', false), undefined)
  assert.equal(catalogMatch({ ...alvaro, id: '396623', name: 'Pau Cubarsí Paredes' }, 'barcelona', false)?.id, '962110')
  assert.equal(catalogMatch({ ...alvaro, id: '340626', name: 'Fermín' }, 'barcelona', false)?.id, '636703')
})

test('retratos avulsos existem sem criar atletas negociáveis', () => {
  for (const [club, id, name] of [['real-madrid', '548685', 'A. Ciria'], ['barcelona', '568002', 'O. Goren']]) {
    const player = { ...example, id, name }
    assert.equal(catalogMatch(player, club, false), undefined)
    assert.ok(existsSync('public' + referencePhoto(player, club)))
    assert.equal(referencePhoto({ ...player, name: 'Outro nome' }, club), undefined)
    assert.equal(referencePhoto(player, 'arsenal'), undefined)
  }
})

test('links externos exigem que atleta e clube coincidam com a referência', () => {
  const examples = [
    ['real-madrid', '386872', 'Sergio Mestre', 'imagecache.365scores.com', '119331'],
    ['barcelona', '639167', 'I. Rodriguez', 'img.uefa.com', '250192613.jpg'],
    ['barcelona', '570752', 'Jordi Pesquer', 'r2.thesportsdb.com', 'lyhi391793735421.png/small'],
  ]
  for (const [club, id, name, domain, path] of examples) {
    const player = { ...example, id, name }
    const photo = new URL(referencePhoto(player, club)!)
    assert.equal(photo.protocol, 'https:')
    assert.equal(photo.hostname, domain)
    assert.ok(photo.pathname.endsWith('/' + path))
    assert.equal(referencePhoto(player, 'liverpool'), undefined)
    assert.equal(referencePhoto({ ...player, name: 'Outra pessoa' }, club), undefined)
    assert.equal(referencePhoto({ ...player, id: '0' }, club), undefined)
  }
})
