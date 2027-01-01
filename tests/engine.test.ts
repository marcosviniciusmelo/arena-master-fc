import test from 'node:test'
import assert from 'node:assert/strict'
import { applyAction, createLeague, GameError, standings, strength, tick, validLineup } from '../lib/engine'
import type { Action, Club, Create, League, Position, User } from '../lib/types'

const now = 1_800_000_000_000
const hour = 3_600_000
const bidWindow = 120_000
const positions: Position[] = [
  'GOL',
  'GOL',
  'DEF',
  'DEF',
  'DEF',
  'DEF',
  'DEF',
  'DEF',
  'MEI',
  'MEI',
  'MEI',
  'MEI',
  'MEI',
  'ATA',
  'ATA',
  'ATA',
  'ATA',
]
const clubs: Club[] = Array.from({ length: 36 }, (_, index) => ({
  id: 'c' + index,
  code: 'C' + index,
  name: 'Equipe ' + index,
  country: 'PT',
  logo: '',
  players: positions.map((position, number) => ({
    id: index + '-' + number,
    name: 'Jogador ' + number,
    shortName: 'J' + number,
    photo: '',
    number: number + 1,
    value: 50_000_000,
    position,
    rating: 75 + number,
  })),
}))
const create: Create = { type: 'create', name: 'Liga', clubId: 'c0', budget: 100_000_000, windowHours: 1 }
const user = (i: number): User => ({
  id: 'u' + i,
  name: 'Pessoa ' + i,
  email: i + '@example.com',
  admin: false,
  canCreate: i === 0,
})
const action = (league: League, a: Action, i = 0, at = now) =>
  applyAction(league, a, user(i), clubs, at, () => 0.5)
function setup(count = 4) {
  let league = createLeague('test', create, user(0), clubs, now)
  for (let i = 1; i < count; i++) league = action(league, { type: 'join', clubId: 'c' + i }, i)
  return league
}
const start = (count = 4) => action(setup(count), { type: 'start' })
const bid: Extract<Action, { type: 'offer' }> = {
  type: 'offer',
  to: 'c1',
  give: [],
  want: ['1-16'],
  money: 75_000_000,
}

test('permissão, orçamento igual, privacidade, inscrição exclusiva e controle do organizador', () => {
  assert.throws(() => createLeague('x', create, user(1), clubs), GameError)
  for (const invalid of [{ budget: 0 }, { windowHours: -1 }, { clubId: 'fake' }, { name: ' ' }]) {
    assert.throws(() => createLeague('x', { ...create, ...invalid }, user(0), clubs), GameError)
  }
  const league = setup(2)
  for (const t of league.teams) {
    assert.equal(t.cash, create.budget)
    assert.deepEqual(Object.keys(t.manager).sort(), ['id', 'name'])
  }
  assert.throws(() => action(league, { type: 'join', clubId: 'c1' }, 3), GameError)
  assert.throws(() => action(league, { type: 'join', clubId: 'c2' }, 1), GameError)
  assert.throws(() => action(league, { type: 'start' }, 1), GameError)
  const less = action(league, { type: 'leave' }, 1)
  assert.throws(() => action(less, { type: 'start' }), GameError)
  const open = action(league, { type: 'start' })
  assert.throws(() => action(open, { type: 'join', clubId: 'c3' }, 3), GameError)
  assert.throws(() => action(open, { type: 'close' }, 1), GameError)
})

test('organizador ou administrador pode transferir a posse para participante', () => {
  const league = setup(4)
  assert.throws(() => action(league, { type: 'transfer', userId: 'u2' }, 1), GameError)
  assert.throws(() => action(league, { type: 'transfer', userId: 'u9' }), GameError)
  const transferred = action(league, { type: 'transfer', userId: 'u2' })
  assert.equal(transferred.ownerId, 'u2')
  assert.throws(() => action(transferred, { type: 'start' }), GameError)
  const admin = { ...user(9), admin: true }
  const restored = applyAction(transferred, { type: 'transfer', userId: 'u1' }, admin, clubs, now)
  assert.equal(restored.ownerId, 'u1')
})

test('troca atômica de clube na sala sem perder a vaga do organizador', () => {
  const league = setup(2)
  const change = { type: 'switch', clubId: 'c3' } as const
  assert.throws(() => action(league, { type: 'leave' }), GameError)
  assert.throws(() => action(league, change, 3), GameError)
  assert.throws(() => action(league, { ...change, clubId: 'c1' }), GameError)
  assert.equal(league.teams[0].clubId, 'c0')
  const switched = action(league, change)
  assert.equal(switched.teams.length, league.teams.length)
  assert.equal(switched.teams[0].clubId, 'c3')
  assert.equal(switched.teams[0].cash, create.budget)
  assert.deepEqual(
    switched.teams[0].players,
    clubs[3].players.map((p) => p.id),
  )
  const reused = action(switched, { type: 'switch', clubId: 'c0' }, 1)
  assert.equal(reused.teams[1].clubId, 'c0')
  const active = action(reused, { type: 'start' })
  assert.throws(() => action(active, { type: 'switch', clubId: 'c2' }), GameError)
})

test('escalação valida posições, titularidade e propriedade dos onze jogadores', () => {
  const league = start()
  const first = league.teams[0]
  const ids = first.lineup
  assert.equal(ids.length, 11)
  assert.ok(validLineup(clubs[0].players.filter((p) => ids.includes(p.id))))
  const lineup = (players: string[]) => action(league, { type: 'lineup', players })
  assert.throws(() => lineup(ids.slice(1)), GameError)
  assert.throws(() => lineup(['1-1', ...ids.slice(1)]), GameError)
  assert.throws(() => lineup([ids[1], ...ids.slice(1)]), GameError)
  assert.throws(() => lineup(['0-0', ids[0], ...ids.slice(2)]), GameError)
  const edited = lineup(['0-0', ...ids.slice(1)])
  assert.equal(edited.teams[0].lineup[0], '0-0')
  assert.notEqual(first.lineup[0], '0-0')
  assert.ok(strength(edited.teams[0], clubs) > 0)
})

test('compra e venda debitam o pagador correto e invalidam propostas sem cobertura', () => {
  let league = action(start(), bid)
  const first = league
  // An overlapping but distinct package remains open until the player changes clubs.
  league = action(league, { ...bid, want: ['1-16', '1-15'] }, 2)
  league = action(league, { ...bid, to: 'c2', want: ['2-16'] })
  assert.throws(() => action(league, { type: 'accept', offerId: 'o1' }, 2), GameError)
  league = action(league, { type: 'accept', offerId: 'o1' }, 1, now + bidWindow)
  assert.deepEqual(
    league.offers.map((o) => o.status),
    ['accepted', 'expired', 'expired'],
  )
  assert.deepEqual(
    league.teams.map((t) => t.cash),
    [25e6, 175e6, 100e6, 100e6],
  )
  assert.ok(league.teams[0].players.includes('1-16'))
  assert.ok(!league.teams[1].players.includes('1-16'))
  assert.ok(!league.teams[1].lineup.includes('1-16'))
  assert.equal(first.teams[0].cash, 100e6)
  assert.throws(() => action(league, { type: 'accept', offerId: 'o1' }, 1, now + bidWindow), GameError)
  league = action(league, { ...bid, want: [], give: ['1-16'], money: -80e6 }, 0, now + bidWindow)
  league = action(league, { type: 'accept', offerId: 'o4' }, 1, now + 2 * bidWindow)
  assert.deepEqual(
    league.teams.map((t) => t.cash),
    [105e6, 95e6, 100e6, 100e6],
  )
  assert.ok(league.teams[1].players.includes('1-16'))
})

test('contrapropostas e trocas respeitam as partes e preservam a soma de caixas', () => {
  const league = action(start(), bid)
  const counter: Action = {
    type: 'offer',
    parentId: 'o1',
    give: ['1-16'],
    want: ['0-15'],
    money: -5e6,
    to: 'c0',
  }
  assert.throws(() => action(league, { ...counter, give: ['2-16'] }, 2), GameError)
  const sent = action(league, counter, 1)
  assert.equal(sent.offers[0].status, 'countered')
  assert.throws(() => action(sent, { type: 'accept', offerId: 'o1' }, 1), GameError)
  const done = action(sent, { type: 'accept', offerId: 'o2' }, 0, now + bidWindow)
  assert.ok(done.teams[1].players.includes('0-15'))
  assert.ok(done.teams[0].players.includes('1-16'))
  assert.equal(done.teams[0].cash, 95e6)
  assert.equal(
    done.teams.reduce((sum, t) => sum + t.cash, 0),
    done.teams.length * done.budget,
  )
  const all = done.teams.flatMap((t) => t.players)
  assert.equal(new Set(all).size, all.length)
  const direct = action(start(), { ...bid, give: ['0-15'], money: 0 })
  assert.equal(action(direct, { type: 'accept', offerId: 'o1' }, 1, now + bidWindow).teams[0].cash, 100e6)
})

test('propostas inválidas e operações não autorizadas são recusadas', () => {
  const league = start()
  const invalid = [
    { money: NaN },
    { money: '300' },
    { money: 1.2 },
    { money: -1 },
    { money: 101e6 },
    { want: [] },
    { want: ['1-0', '1-1'] },
    { want: ['1-0', '1-0'] },
    { want: ['2-0'] },
    { to: 'c0', want: ['0-0'] },
    { want: [null] },
    { want: '1-16' },
    { give: ['2-1'] },
  ]
  for (const item of invalid) assert.throws(() => action(league, { ...bid, ...item } as Action), GameError)
  assert.throws(() => action(league, bid, 7), GameError)
  const sent = action(league, bid)
  const cancel = { type: 'cancel', offerId: 'o1' } as const
  const decline = { type: 'decline', offerId: 'o1' } as const
  assert.throws(() => action(sent, cancel, 1), GameError)
  assert.throws(() => action(sent, decline), GameError)
  assert.equal(action(sent, cancel).offers[0].status, 'cancelled')
  assert.equal(action(sent, decline, 1).offers[0].status, 'declined')
})

test('prazo encerra as propostas, simula uma rodada de cada vez e reabre após dez minutos', () => {
  const league = action(start(), bid)
  assert.equal(tick(league, clubs, now + hour - 1), league)
  assert.throws(() => action(league, bid, 0, now + hour), GameError)
  const closed = tick(league, clubs, now + hour, () => 0)
  assert.equal(closed.status, 'closed')
  assert.equal(closed.version, league.version + 1)
  assert.equal(closed.offers[0].status, 'expired')
  assert.equal(closed.rounds.filter((r) => r.playedAt).length, 0)
  assert.ok(standings(closed).every((row) => row.played === 0 && row.points === 0))
  assert.throws(() => action(closed, bid), GameError)
  assert.throws(() => action(closed, { type: 'reopen' }, 1), GameError)
  assert.throws(() => action(closed, { type: 'reopen' }), GameError)
  const reopened = tick(closed, clubs, now + hour + 600_000, () => 0)
  assert.equal(reopened.rounds.filter((r) => r.playedAt).length, 2)
  assert.ok(standings(reopened).every((row) => row.played === 2 && row.draws === 2 && row.points === 2))
  assert.equal(reopened.status, 'open')
  assert.equal(reopened.deadline, now + 2 * hour + 600_000)
  assert.equal(tick(reopened, clubs, now + 100 * hour).status, 'finished')
})

test('os mesmos sorteios favorecem o onze titular mais forte, mesmo fora de casa', () => {
  const current = start(2)
  const play = (stronger: string) => {
    const catalog = clubs.slice(0, 2).map((club) => ({
      ...club,
      players: club.players.map((p) => ({
        ...p,
        rating:
          (club.id === stronger) === current.teams.find((t) => t.clubId === club.id)!.lineup.includes(p.id)
            ? 95
            : 70,
      })),
    }))
    return tick(current, catalog, now + hour + 600_000, () => 0.5)
  }
  for (const stronger of ['c0', 'c1']) {
    const played = play(stronger)
    const [winner, loser] = standings(played)
    assert.equal(winner.clubId, stronger)
    assert.equal(winner.wins, 2)
    assert.equal(winner.points, 6)
    assert.equal(loser.losses, 2)
    assert.equal(winner.gd, -loser.gd)
    assert.equal(winner.gf, loser.ga)
  }
})

test('fase de liga equilibrada, placares, artilheiros, mata-mata e desempate por pênaltis', () => {
  for (const count of [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 15, 16, 35, 36]) {
    const entered = start(count)
    const final = tick(entered, clubs, now + 100 * hour, () => 0.5)
    assert.equal(final.status, 'finished')
    assert.equal(final.deadline, null)
    assert.ok(final.teams.some((t) => t.clubId === final.champion))
    const last = final.rounds.at(-1)!
    assert.equal(last.stage, 'final')
    assert.equal(last.matches[0].winner, final.champion)
    assert.ok(last.matches[0].penalties)
    const table = standings(final)
    assert.equal(new Set(table.map((row) => row.played)).size, 1)
    assert.ok(table[0].played <= 8)
    const fixtures = entered.rounds.flatMap((r) => r.matches)
    assert.ok(table.every((row) => fixtures.filter((m) => m.home === row.clubId).length === row.played / 2))
    for (const round of final.rounds) {
      const ids = round.matches.flatMap((m) => [m.home, m.away])
      assert.equal(new Set(ids).size, ids.length)
      for (const match of round.matches) {
        assert.equal(match.goals?.length, match.ag! + match.hg!)
        assert.equal(match.goals?.filter((goal) => goal.team === match.home).length, match.hg)
        assert.ok(
          match.goals?.every(
            (goal) =>
              goal.minute > 0 &&
              goal.minute <= 90 &&
              final.teams.find((t) => t.clubId === goal.team)?.lineup.includes(goal.player),
          ),
        )
      }
    }
  }
})
