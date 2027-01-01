import { createHash } from 'node:crypto'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'

// Edição de referência. Para trocar a base, passe o CSV e a data de coleta.
const base = 'https://huggingface.co/datasets/minmaxxxer/transfermarkt-player-market-values-2026-11'
const original = base + '/resolve/main/transfermarkt_player_market_values_2026_11.csv'
const root = fileURLToPath(new URL('../', import.meta.url))
const [file, date, credit, season] = process.argv.slice(2)
const snapshotDate = file ? date : '2026-11-19'
if (
  !/^\d{4}-\d{2}-\d{2}$/.test(snapshotDate) ||
  new Date(snapshotDate).toISOString().slice(0, 10) !== snapshotDate
)
  throw Error('Informe a data de referência no formato AAAA-MM-DD após o arquivo CSV.')

const teams = [
  ['418', 'real-madrid', 'Real Madrid', 'RMA', 'Espanha'],
  ['131', 'barcelona', 'Barcelona', 'BAR', 'Espanha'],
  ['281', 'man-city', 'Manchester City', 'MCI', 'Inglaterra'],
  ['31', 'liverpool', 'Liverpool', 'LIV', 'Inglaterra'],
  ['11', 'arsenal', 'Arsenal', 'ARS', 'Inglaterra'],
  ['27', 'bayern', 'Bayern de Munique', 'BAY', 'Alemanha'],
  ['583', 'psg', 'Paris Saint-Germain', 'PSG', 'França'],
  ['46', 'inter', 'Inter de Milão', 'INT', 'Itália'],
  ['985', 'man-united', 'Manchester United', 'MUN', 'Inglaterra'],
  ['631', 'chelsea', 'Chelsea', 'CHE', 'Inglaterra'],
  ['13', 'atletico', 'Atlético de Madrid', 'ATM', 'Espanha'],
  ['16', 'dortmund', 'Borussia Dortmund', 'BVB', 'Alemanha'],
  ['5', 'milan', 'AC Milan', 'MIL', 'Itália'],
  ['506', 'juventus', 'Juventus', 'JUV', 'Itália'],
  ['6195', 'napoli', 'Napoli', 'NAP', 'Itália'],
  ['15', 'leverkusen', 'Bayer Leverkusen', 'B04', 'Alemanha'],
  ['762', 'newcastle', 'Newcastle', 'NEW', 'Inglaterra'],
  ['405', 'aston-villa', 'Aston Villa', 'AVL', 'Inglaterra'],
  ['148', 'tottenham', 'Tottenham', 'TOT', 'Inglaterra'],
  ['12', 'roma', 'Roma', 'ROM', 'Itália'],
  ['800', 'atalanta', 'Atalanta', 'ATA', 'Itália'],
  ['1050', 'villarreal', 'Villarreal', 'VIL', 'Espanha'],
  ['150', 'betis', 'Real Betis', 'BET', 'Espanha'],
  ['681', 'real-sociedad', 'Real Sociedad', 'RSO', 'Espanha'],
  ['23826', 'leipzig', 'RB Leipzig', 'RBL', 'Alemanha'],
  ['79', 'stuttgart', 'Stuttgart', 'VFB', 'Alemanha'],
  ['244', 'marseille', 'Olympique de Marseille', 'OM', 'França'],
  ['162', 'monaco', 'Monaco', 'ASM', 'França'],
  ['336', 'sporting', 'Sporting CP', 'SCP', 'Portugal'],
  ['294', 'benfica', 'Benfica', 'SLB', 'Portugal'],
  ['720', 'porto', 'FC Porto', 'POR', 'Portugal'],
  ['141', 'galatasaray', 'Galatasaray', 'GAL', 'Turquia'],
]
const positions = new Map(
  Object.entries({ Goalkeeper: 'GOL', Defender: 'DEF', Midfielder: 'MEI', Striker: 'ATA' }),
)
const labels = new Map(
  Object.entries({
    'Vinicius Junior': 'Vini Jr.',
    'Lamine Yamal': 'Yamal',
    'Trent Alexander-Arnold': 'Trent',
    'João Neves': 'João Neves',
    'Bernardo Silva': 'B. Silva',
    'Frenkie de Jong': 'De Jong',
    'Virgil van Dijk': 'Van Dijk',
    'Matthijs de Ligt': 'De Ligt',
    'Alexis Mac Allister': 'Mac Allister',
    'Kepa Arrizabalaga': 'Kepa',
    'Khvicha Kvaratskhelia': 'Kvaratskhelia',
    'Min-jae Kim': 'Kim',
    'João Pedro': 'João Pedro',
    'Kevin De Bruyne': 'De Bruyne',
    'Giovanni Di Lorenzo': 'Di Lorenzo',
    'Lautaro Martínez': 'Lautaro',
    'Emiliano Martínez': 'E. Martínez',
    'Joan García': 'Joan García',
    'Eric García': 'Eric García',
    'Gabriel Jesus': 'G. Jesus',
    'Nuno Mendes': 'Nuno Mendes',
    'Fabián Ruiz': 'Fabián',
    'Bruno Guimarães': 'Bruno G.',
    'Bruno Fernandes': 'Bruno F.',
    'Brahim Díaz': 'Brahim',
    'José María Giménez': 'Giménez',
    'Éder Militão': 'Militão',
  }),
)

// CSV UTF-8 com aspas duplas, inclusive vírgulas dentro de campos.
function parse(csv) {
  const rows = []
  let fields = [],
    value = '',
    quoted = false
  csv = csv.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n') + '\n'
  for (let i = 0; i < csv.length; i++) {
    const c = csv[i]
    if (c === '"') {
      if (quoted && csv[i + 1] === '"') {
        value += '"'
        i++
      } else quoted = !quoted
    } else if (!quoted && (c === ',' || c === '\n')) {
      fields.push(value.trim())
      value = ''
      if (c === '\n') {
        if (fields.some(Boolean)) rows.push(fields)
        fields = []
      }
    } else value += c
  }
  if (quoted || !rows.length) throw Error('Arquivo CSV inválido')
  const [headers, ...data] = rows
  return data.map((row) => {
    if (row.length !== headers.length) throw Error('Colunas incompletas no CSV')
    return Object.fromEntries(headers.map((h, i) => [h, row[i]]))
  })
}

// Escala própria, com uma parcela do pico histórico para atletas experientes.
function rating(position, value, peak) {
  const weight = { GOL: 2.1, DEF: 1.4, MEI: 1.08, ATA: 1 }[position]
  const score = (weight * (value * 0.8 + Math.max(value, peak) * 0.2)) / 1e6
  return Math.min(95, Math.max(50, Math.round(58 + 14.7 * Math.log10(1 + score))))
}

async function request(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(30000) })
  if (!response.ok) throw Error('Falha ao obter base de jogadores, HTTP ' + response.status)
  return response.text()
}
const physical = JSON.parse(await readFile(join(root, 'data', 'physical.json'), 'utf8'))
function measurements(row) {
  const bio = physical[row.player_id] ?? {}
  const heightCm = Number(row.height_cm || bio.heightCm)
  const foot = (row.foot || bio.foot || '').trim().toLowerCase()
  const weightKg = Number(row.weight_kg || bio.weightKg)
  return {
    ...(Number.isInteger(heightCm) && heightCm >= 145 && heightCm <= 220 ? { heightCm } : {}),
    ...(Number.isInteger(weightKg) && weightKg >= 45 && weightKg <= 125 ? { weightKg } : {}),
    ...(['left', 'right', 'both'].includes(foot) ? { foot } : {}),
  }
}
const raw = parse(file ? await readFile(file, 'utf8') : await request(original))
// A edição de referência das cinco grandes ligas não inclui Portugal e Turquia.
// Um CSV informado pelo operador deve incluir todos os clubes da nova edição.
if (!file) raw.push(...parse(await readFile(join(root, 'data', 'supplement.csv'), 'utf8')))
const ignored = [],
  ids = new Set()
const clubs = teams.map(([sourceId, id, name, code, country]) => {
  const players = [],
    numbers = new Set()
  for (const row of raw.filter((r) => r.club_id === sourceId)) {
    const playerId = row.player_id,
      number = Number(row.shirt_number),
      value = Number(row.market_value_eur)
    const position = positions.get(row.position_group)
    const peak = Number(row.highest_market_value_eur || value)
    if (!number || !value) {
      ignored.push(row.name)
      continue
    }
    if (
      !/^\d+$/.test(playerId) ||
      !row.name ||
      !position ||
      !Number.isSafeInteger(number) ||
      number < 1 ||
      number > 99 ||
      !Number.isSafeInteger(value) ||
      value <= 0 ||
      !Number.isSafeInteger(peak) ||
      numbers.has(number) ||
      ids.has(playerId)
    )
      throw Error('Dado inválido ou duplicado em ' + name + ' / ' + row.name)
    ids.add(playerId)
    numbers.add(number)
    const shortName = labels.get(row.name) || row.name.split(' ').at(-1)
    players.push({
      id: playerId,
      name: row.name === 'Vinicius Junior' ? 'Vinícius Júnior' : row.name,
      shortName,
      position,
      number,
      value,
      valueDate: row.market_value_date || null,
      photo: '/players/' + playerId + '.png',
      rating: rating(position, value, peak),
      cutout: false,
      ...measurements(row),
    })
  }
  if (
    players.length < 16 ||
    Object.entries({ GOL: 1, DEF: 4, MEI: 3, ATA: 3 }).some(
      ([pos, min]) => players.filter((p) => p.position === pos).length < min,
    )
  )
    throw Error('Elenco incompleto para ' + name)
  return {
    id,
    name,
    code,
    country,
    logo: '/clubs/' + id + '.png',
    players: players.sort((a, b) => b.value - a.value),
  }
})
const metadata = {
  snapshotDate,
  syncedAt: new Date().toISOString(),
  source: file ? credit || 'CSV local' : base,
  ...(!file ? { supplement: 'Transfermarkt · Portugal e Turquia · data/supplement.csv' } : {}),
  season:
    season ||
    (Number(snapshotDate.slice(5, 7)) >= 7
      ? snapshotDate.slice(0, 4) + '/' + String(+snapshotDate.slice(0, 4) + 1).slice(2)
      : String(+snapshotDate.slice(0, 4) - 1) + '/' + snapshotDate.slice(2, 4)),
  clubs: clubs.length,
  players: ids.size,
  ignored,
}
const appearance = JSON.parse(await readFile(join(root, 'data', 'appearance.json'), 'utf8'))
const review = []
// A mesma foto pode precisar de uma moldura diferente dependendo do fundo.
for (const team of clubs) {
  await readFile(join(root, 'public', team.logo))
  for (const p of team.players) {
    const path = join(root, 'public', p.photo)
    const bytes = await readFile(path).catch(() => {
      throw Error('Falta o retrato de ' + p.name + ' em ' + path)
    })
    if (bytes.length < 26 || bytes.readUInt32BE(0) !== 0x89504e47) throw Error('PNG inválido em ' + path)
    const photo = createHash('sha256').update(bytes).digest('hex').slice(0, 12)
    if (appearance[p.id]?.photo !== photo) review.push({ id: p.id, name: p.name, photo })
    p.cutout = bytes[25] === 6 || bytes[25] === 4 || (bytes[25] === 3 && bytes.includes('tRNS'))
  }
}
await mkdir(join(root, 'data'), { recursive: true })
for (const [name, object] of Object.entries({ clubs, sync: metadata })) {
  const destination = join(root, 'data', name + '.json')
  await writeFile(destination + '.tmp', JSON.stringify(object, null, 2) + '\n')
  await rename(destination + '.tmp', destination)
}
if (review.length)
  console.warn(
    'Confira as cores e os cortes em data/appearance.json para os retratos novos ou alterados',
    review,
  )
console.log(metadata)
