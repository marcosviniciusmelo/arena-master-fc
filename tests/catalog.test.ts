import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { bestLineup } from '../lib/simulation'
import type { Club } from '../lib/types'
import data from '../data/clubs.json'
import sync from '../data/sync.json'

test('Catálogo de clubes e jogadores tem escalações válidas e mídia local', () => {
  const clubs = data as Club[]
  const ids = new Set<string>()
  const verifyPNG = (url: string) => {
    assert.match(url, /^\/(players|clubs)\/[\w-]+\.png$/)
    const bytes = readFileSync(join('public', url))
    assert.equal(bytes.readUInt32BE(0), 0x89504e47, url)
    assert.ok(bytes.readUInt32BE(16) >= 64 && bytes.readUInt32BE(20) >= 64, url)
  }
  assert.equal(clubs.length, sync.clubs)
  assert.equal(new Set(clubs.map((c) => c.id)).size, clubs.length)
  for (const c of clubs) {
    verifyPNG(c.logo)
    assert.equal(bestLineup(c.players).length, 11, c.name)
    for (const p of c.players) {
      assert.ok(!ids.has(p.id), p.name)
      ids.add(p.id)
      assert.ok(
        p.name &&
          p.shortName &&
          p.value > 0 &&
          p.number >= 1 &&
          p.number <= 99 &&
          p.rating <= 95 &&
          p.rating >= 50,
        p.name,
      )
      assert.ok(p.valueDate && Date.parse(p.valueDate) <= Date.parse(sync.snapshotDate), p.name)
      verifyPNG(p.photo)
    }
  }
  assert.equal(ids.size, sync.players)
})
