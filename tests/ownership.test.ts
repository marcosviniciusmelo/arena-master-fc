import assert from 'node:assert/strict'
import test from 'node:test'
import catalog from '../data/clubs.json'
import { applyAction, createLeague, GameError, ROUND_MS, tick } from '../lib/engine'
import { isOwner } from '../lib/ownership'
import { visibleLeague } from '../lib/server'
import type { Action, Club, League, Manager, Team, User } from '../lib/types'

const now = 1_800_000_000_000
const random = () => 0.5
const clubs = catalog as Club[]
const user = (id: string): User => ({
  id,
  name: 'Pessoa ' + id,
  email: id + '@example.com',
  admin: false,
  canCreate: false,
})
const creator = { ...user('criador'), canCreate: true }
const admin = { ...user('admin'), admin: true }
const ana = user('ana')
const bia = user('bia')
const caio = user('caio')
const extra = user('extra')
const profile = ({ id, name }: User): Manager => ({ id, name })
const run = (league: League, action: Action, actor = creator, at = now) =>
  applyAction(league, action, actor, clubs, at, random)
const assign = (person: User, clubIndex: number): Action => ({
  type: 'addParticipant',
  manager: profile(person),
  clubId: clubs[clubIndex].id,
})
const promote = (person: User): Action => ({ type: 'addOwner', manager: profile(person) })
const remove = (person: User): Action => ({ type: 'removeParticipant', userId: person.id })
const demote = (person: User): Action => ({ type: 'removeOwner', userId: person.id })
const bid = (team: Team): Action => ({
  type: 'offer',
  to: team.clubId,
  give: [],
  want: [team.lineup[5]],
  money: 10e6,
})

function lobby(...others: User[]) {
  let league = createLeague(
    'liga',
    { type: 'create', name: 'Liga', format: 'points', clubId: clubs[0].id, budget: 150e6, windowHours: 1 },
    creator,
    clubs,
    now,
  )
  for (const [i, person] of others.entries()) {
    league = run(league, { type: 'join', clubId: clubs[i + 1].id }, person)
  }
  return league
}

test('um dono sem clube edita o formato, abre e fecha o mercado e inicia as partidas', () => {
  const original = lobby(ana, bia, caio)
  delete original.coOwners
  assert.ok(isOwner(original, creator.id))
  assert.equal(isOwner(original), false)
  assert.equal(isOwner(original, extra.id), false)
  const shared = run(original, promote(extra))
  assert.deepEqual(shared.teams, original.teams)
  assert.ok(isOwner(shared, extra.id))
  assert.ok(isOwner(shared, creator.id))
  assert.equal(isOwner(original, extra.id), false)
  const edited = run(shared, { type: 'edit', format: 'groups' }, extra)
  assert.equal(edited.format, 'groups')
  const started = run(edited, { type: 'start' }, extra)
  assert.equal(started.status, 'open')
  assert.throws(() => run(started, bid(started.teams[0]), extra), GameError)
  const paused = run(started, { type: 'closeMarket' }, extra)
  assert.equal(paused.status, 'closed')
  const open = run(paused, { type: 'reopen' }, extra)
  assert.equal(open.status, 'open')
  assert.ok(run(open, { type: 'startGames' }, extra).live)
})

test('só o titular gerencia participantes e donos, inclusive quando há administrador global', () => {
  const shared = run(run(lobby(ana, bia), promote(extra)), promote(ana))
  const actions = [promote(bia), demote(ana), assign(caio, 3), remove(bia)]
  for (const actor of [extra, ana, bia, admin]) {
    for (const action of actions) {
      assert.throws(() => run(shared, action, actor), { name: 'GameError', status: 403 })
    }
  }
  const revoked = run(shared, demote(ana))
  assert.deepEqual(revoked.teams, shared.teams)
  assert.ok(isOwner(revoked, extra.id))
  assert.equal(isOwner(revoked, ana.id), false)
  assert.throws(() => run(revoked, { type: 'start' }, ana), GameError)
  assert.throws(() => run(revoked, demote(ana)), GameError)
})

test('protege o titular e rejeita donos repetidos, contas inválidas e clubes indisponíveis', () => {
  const shared = run(lobby(ana), promote(extra))
  const invalid: Action[] = [
    demote(creator),
    remove(creator),
    promote(creator),
    promote(extra),
    remove(bia),
    assign(ana, 2),
    assign(bia, 1),
    assign(user(''), 2),
    promote(user('')),
    { type: 'addParticipant', manager: profile(bia), clubId: 'inexistente' },
  ]
  for (const action of invalid) assert.throws(() => run(shared, action), GameError, action.type)
})

test('transferência exige participante, substitui o titular e mantém os demais donos', () => {
  const shared = run(run(lobby(ana, bia), promote(ana)), promote(extra))
  const transfer = { type: 'transfer', userId: ana.id } as const
  for (const actor of [ana, extra, bia]) {
    assert.throws(() => run(shared, transfer, actor), { name: 'GameError', status: 403 })
  }
  for (const actor of [creator, admin]) {
    assert.throws(() => run(shared, { type: 'transfer', userId: extra.id }, actor), GameError)
    const changed = run(shared, transfer, actor)
    assert.equal(changed.ownerId, ana.id)
    assert.deepEqual(changed.coOwners, [profile(extra)])
    assert.equal(isOwner(changed, creator.id), false)
    assert.deepEqual(changed.teams, shared.teams)
    assert.throws(() => run(changed, promote(bia), creator), GameError)
    assert.ok(isOwner(run(changed, promote(bia), ana), bia.id))
  }
})

test('na sala, a remoção libera o clube e impede nova inscrição até o titular readmitir a pessoa', () => {
  const added = run(lobby(), assign(ana, 1))
  assert.deepEqual(added.teams, lobby(ana).teams)
  const removed = run(run(added, promote(ana)), remove(ana))
  assert.deepEqual(removed.teams, lobby().teams)
  assert.equal(isOwner(removed, ana.id), false)
  assert.ok(removed.removedManagerIds?.includes(ana.id))
  const join = { type: 'join', clubId: clubs[1].id } as const
  assert.throws(() => run(removed, join, ana), GameError)
  assert.throws(() => run(removed, { type: 'join', clubId: clubs[2].id }, ana), GameError)
  const replacement = run(removed, join, bia)
  const back = run(replacement, assign(ana, 2))
  assert.deepEqual(back.teams, lobby(bia, ana).teams)
  assert.ok(!back.removedManagerIds?.includes(ana.id))
  assert.equal(isOwner(back, ana.id), false)
})

test('com jogos disputados, só a vaga é preenchida e só os lances ligados ao clube expiram', () => {
  const started = run(run(lobby(ana, bia, caio), promote(ana)), { type: 'start' })
  const after = now + 2 * ROUND_MS
  const open = tick(run(started, { type: 'startGames' }), clubs, after, random)
  assert.equal(open.status, 'open')
  assert.ok(open.rounds.some((round) => round.playedAt))
  const [home, target, third] = open.teams
  const incoming = run(open, bid(target), creator, after)
  const outgoing = run(incoming, bid(third), ana, after)
  const market = run(outgoing, bid(home), caio, after)
  const vacant = run(market, remove(ana), creator, after)
  assert.equal(isOwner(vacant, ana.id), false)
  assert.deepEqual(vacant.rounds, market.rounds)
  assert.deepEqual(vacant.teams[1], { ...target, manager: { id: '', name: 'Sem treinador' } })
  assert.deepEqual(
    vacant.offers.map((o) => o.status),
    ['expired', 'expired', 'pending'],
  )
  assert.throws(() => run(vacant, bid(target), creator, after), GameError)
  assert.throws(() => run(vacant, bid(third), ana, after), GameError)
  assert.throws(() => run(vacant, { type: 'join', clubId: target.clubId }, extra, after), GameError)
  for (const action of [assign(extra, 4), assign(extra, 2), assign(bia, 1)]) {
    assert.throws(() => run(vacant, action, creator, after), GameError)
  }
  const filled = run(vacant, assign(extra, 1), creator, after)
  assert.deepEqual(filled.teams[1], { ...target, manager: profile(extra) })
  assert.deepEqual(filled.rounds, market.rounds)
  assert.deepEqual(filled.offers, vacant.offers)
  assert.equal(run(filled, bid(target), creator, after).offers.at(-1)?.status, 'pending')
})

test('clube sem treinador joga até o fim e o torneio encerrado não permite substituições', () => {
  const open = run(lobby(ana), { type: 'start' })
  const live = run(run(open, remove(ana)), { type: 'startGames' })
  const after = now + 2 * ROUND_MS
  const final = tick(live, clubs, after, random)
  assert.equal(final.status, 'finished')
  assert.throws(() => run(final, assign(bia, 1), creator, after), GameError)
  const complete = tick(run(open, { type: 'startGames' }), clubs, after, random)
  assert.throws(() => run(complete, remove(ana), creator, after), GameError)
})

test('a resposta pública omite bloqueios e campos privados de todos os perfis, até para o titular', () => {
  const league = run(run(lobby(ana, bia), promote(extra)), remove(ana))
  // A projeção também protege documentos antigos com campos extras nas contas.
  league.coOwners = [extra]
  league.teams[1].manager = bia
  for (const viewer of [null, creator, admin, extra, ana, bia]) {
    const visible = visibleLeague(league, viewer, now)
    assert.ok(!('removedManagerIds' in visible))
    assert.deepEqual(visible.coOwners, [profile(extra)])
    assert.deepEqual(visible.teams[1].manager, profile(bia))
  }
  assert.ok(league.removedManagerIds?.includes(ana.id))
})
