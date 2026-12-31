import clubs from '../data/clubs.json'
import type { FootballResult } from './football'
import type { Club, Player } from './types'

type Athlete = FootballResult['players'][number]
const squads = new Map((clubs as Club[]).map((team) => [team.id, team.players]))

function label(value: string) {
  return value
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[’‘]/g, "'")
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
}

// Alternate names verified for the corresponding API-Football and Transfermarkt records.
// A numeric ID on its own is meaningful only within its provider.
const aliases = [
  { club: 'real-madrid', api: '284300', name: 'Álvaro Fernández', catalog: '811778' },
  { club: 'barcelona', api: '340626', name: 'Fermín', catalog: '636703' },
  { club: 'barcelona', api: '396623', name: 'Pau Cubarsí Paredes', catalog: '962110' },
]

export function catalogMatch(athlete: Athlete, id: string, local: boolean): Player | undefined {
  const squad = squads.get(id)
  if (!squad) return
  if (local) return squad.find((p) => p.id === athlete.id)

  const name = label(athlete.name)
  if (!name) return
  const full = squad.filter((p) => label(p.name) === name)
  if (full.length === 1) return full[0]

  const link = aliases.find((a) => a.club === id && a.api === athlete.id && label(a.name) === name)
  if (link) return squad.find((p) => p.id === link.catalog)

  // Academy and first-team players can share a shirt, even in the same position.
  if (athlete.number == null) return
  const matches = squad.filter((p) => {
    if (p.number !== athlete.number || p.position !== athlete.position) return false
    if (label(p.shortName) === name) return true
    const [first, ...rest] = label(p.name).split(' ')
    return rest.length > 0 && name === first[0] + '. ' + rest.join(' ')
  })
  return matches.length === 1 ? matches[0] : undefined
}

// Photos for players outside the playable catalog. Do not create a transfer link for them.
const scores = (n: number) =>
  'https://imagecache.365scores.com/image/upload/f_png,w_150,h_150,c_limit,q_auto:eco,dpr_2,d_Athletes:default.png/Athletes/' + n
const uefa = (n: number) => 'https://img.uefa.com/imgml/TP/players/1/2027/324x324/' + n + '.jpg'
const sportsDB = (filename: string) => 'https://r2.thesportsdb.com/images/media/player/cutout/' + filename + '/small'

type Extra = { names: string[]; photo: string }
const extras: Record<string, Record<string, Extra>> = {
  'real-madrid': {
    '548685': { names: ['A. Ciria', 'Alexis Ciria'], photo: '/roster-photos/548685.png' },
    '386872': { names: ['Sergio Mestre'], photo: scores(119331) },
    '494060': { names: ['Javier Navarro', 'Javi Navarro'], photo: scores(193623) },
    '460594': { names: ['I. Voloshyn', 'Illia Voloshyn', 'Ilya Voloshyn'], photo: uefa(250185081) },
    '561032': { names: ['L. Fati', 'Lamini Fati'], photo: sportsDB('78u9121788529274.png') },
    '443595': { names: ['Jesús Fortea'], photo: scores(193619) },
    '561033': { names: ['J. Martinez', 'Joan Martínez'], photo: scores(177226) },
    '456014': { names: ['Mario Rivas'], photo: scores(193622) },
    '560905': { names: ['J. Cestero Sancho', 'Jorge Cestero', 'Jorge Cestero Sancho'], photo: scores(144347) },
    '518384': { names: ['Sergio Martínez'], photo: scores(219116) },
    '441497': { names: ['Daniel Yañez'], photo: scores(144344) },
  },
  barcelona: {
    '568002': { names: ['O. Goren', 'Orian Goren'], photo: '/roster-photos/568002.png' },
    '543468': { names: ['Eder Aller'], photo: scores(219803) },
    '639167': { names: ['I. Rodriguez', 'Iker Rodríguez'], photo: uefa(250192613) },
    '567999': { names: ['A. Campos', 'Álex Campos'], photo: scores(188129) },
    '570752': { names: ['J. Pesquer', 'Jordi Pesquer'], photo: sportsDB('lyhi391793735421.png') },
    '446281': { names: ['Guillem Víctor'], photo: scores(144852) },
    '568143': { names: ['E. Tunkara', 'Ebrima Tunkara'], photo: scores(243468) },
    '448967': { names: ['Òscar Gistau'], photo: uefa(250190374) },
  },
}

export function referencePhoto(athlete: Athlete, id: string): string | undefined {
  const match = extras[id]?.[athlete.id]
  return match?.names?.some((name) => label(name) === label(athlete.name)) ? match.photo : undefined
}
