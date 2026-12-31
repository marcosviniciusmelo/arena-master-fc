'use client'

import { useEffect, useState } from 'react'
import { Download, Share2 } from 'lucide-react'
import type { Player, Team } from '@/lib/types'
import { arrange, effectiveRating, formationOf, formations, styles } from '@/lib/tactics'
import { club, euros, players, total, useGame, Wait } from './common'

const lime = '#baff39'
const white = '#f8fbff'
const muted = '#b1c7ef'
const title = 'italic 700 SIZEpx "Barlow Condensed", sans-serif'
const compact = '700 SIZEpx "Barlow Condensed", sans-serif'
const body = '700 SIZEpx "Manrope Variable", sans-serif'
const W = 1080
const H = 1350

function loadImage(src: string): Promise<HTMLImageElement | null> {
  if (!src) return Promise.resolve(null)
  return new Promise((resolve) => {
    const img = new Image()
    img.crossOrigin = 'anonymous'
    const timeout = setTimeout(() => resolve(null), 7000)
    img.onload = () => {
      clearTimeout(timeout)
      resolve(img)
    }
    img.onerror = () => {
      clearTimeout(timeout)
      resolve(null)
    }
    img.src = src
  })
}

async function makePoster(team: Team, league: string) {
  const c = club[team.clubId]
  const formation = formationOf(team, new Map(Object.entries(players)))
  const roles = formations[formation]
  const current = team.lineup.map((id) => players[id]).filter(Boolean)
  const lineup = team.formation ? current : arrange(current, formation, team.lineup).map((id) => players[id])
  const rows = [1, ...formation.split('-').map(Number)]
  const [stadium, crest, photos] = await Promise.all([
    loadImage('/stadium.webp'),
    loadImage(c.logo),
    Promise.all(lineup.map((p) => loadImage(p.photo))),
    Promise.allSettled(
      [body, title, compact].map((font) =>
        document.fonts.load(
          font.replace('SIZE', '42'),
          [c.name, league, ...lineup.map((p) => p.shortName)].join(' '),
        ),
      ),
    ),
  ])
  const canvas = document.createElement('canvas')
  canvas.width = W
  canvas.height = H
  const ctx = canvas.getContext('2d')!
  ctx.imageSmoothingQuality = 'high'
  ctx.textBaseline = 'middle'
  function text(
    value: string,
    x: number,
    y: number,
    font: string,
    size: number,
    color: string,
    width: number,
    align: CanvasTextAlign = 'left',
  ) {
    ctx.fillStyle = color
    ctx.textAlign = align
    ctx.font = font.replace('SIZE', String(size))
    ctx.fillText(value, x, y, width)
  }
  function gradient(top: number, bottom: number, colors: string[]) {
    const grad = ctx.createLinearGradient(0, top, 0, bottom)
    colors.forEach((color, i) => grad.addColorStop(i / (colors.length - 1), color))
    return grad
  }
  function drawCrest(x: number, y: number, size: number) {
    if (!crest) {
      text(c.code, x, y, title, size * 0.46, white, size, 'center')
      return
    }
    const scale = size / Math.max(crest.width, crest.height)
    const w = crest.width * scale
    const h = crest.height * scale
    ctx.drawImage(crest, x - w / 2, y - h / 2, w, h)
  }

  // Keep both floodlights in frame, with a darker lower half for the pitch.
  ctx.fillStyle = '#050c1b'
  ctx.fillRect(0, 0, W, H)
  if (stadium) ctx.drawImage(stadium, 0, -36, W, (W * stadium.height) / stadium.width)
  ctx.fillStyle = gradient(0, 630, ['#04102580', '#081c4760', '#041124fa'])
  ctx.fillRect(0, 0, W, 630)
  ctx.fillStyle = gradient(620, H, ['#041124', '#081937', '#050b17'])
  ctx.fillRect(0, 620, W, H - 620)
  ctx.fillStyle = lime
  ctx.fill(new Path2D('M0 0H308L296 12H0Z M322 0H344L332 12H310Z'))
  drawCrest(128, 135, 148)
  text(league.toUpperCase(), 235, 64, body, 24, lime, 583)
  text(c.name.toUpperCase(), 228, 130, title, 93, white, 594)
  text(team.manager.name, 235, 202, body, 28, '#d8e6ff', 580)
  ctx.fillStyle = '#86adff44'
  ctx.fillRect(856, 78, 2, 114)
  text('FORMAÇÃO', 947, 74, body, 20, muted, 152, 'center')
  text(formation, 947, 124, title, 62, white, 160, 'center')
  text(styles[team.style ?? 'balanced'], 947, 184, body, 22, lime, 164, 'center')

  // Perspective pitch, alternating turf panels and regulation markings.
  const field = new Path2D('M100 273H980L1041 1147H39Z')
  ctx.save()
  ctx.clip(field)
  ctx.fillStyle = gradient(273, 1147, ['#1542a270', '#1649a7ac', '#102e70cf'])
  ctx.fillRect(0, 273, W, 874)
  ctx.fillStyle = '#8acfff0b'
  for (let i = 0; i < 12; i += 2) ctx.fillRect(0, 273 + (874 * i) / 12, W, 874 / 12)
  ctx.lineWidth = 3
  ctx.strokeStyle = '#9accff50'
  ctx.stroke(
    new Path2D(
      'M0 686H1080 M302 270L298 385H782L778 270 M422 270V319H658V270 M265 1150L272 1000H808L815 1150 M403 1150V1093H677V1150',
    ),
  )
  ctx.beginPath()
  ctx.ellipse(540, 686, 125, 96, 0, 0, Math.PI * 2)
  ctx.stroke()
  ctx.restore()
  ctx.strokeStyle = '#9accff66'
  ctx.lineWidth = 3
  ctx.stroke(field)

  const shirt = new Path2D('M49 10Q57 17 65 10L71 12L80 18L75 27L70 25V45H44V25L39 27L34 18L43 12Z')
  function tile(p: Player, slot: number, x: number, y: number) {
    const photo = photos[slot]
    const role = roles[slot]
    const rating = effectiveRating(p, role)
    const accent = rating === p.rating ? lime : '#ffc369'
    ctx.save()
    ctx.translate(x, y)
    if (rows.length > 4) ctx.scale(0.9, 0.9)
    const shape = new Path2D('M-84 -54L-63 -75H84V80L72 92H-84Z')
    ctx.shadowColor = '#02091bb0'
    ctx.shadowBlur = 16
    ctx.shadowOffsetY = 8
    ctx.fillStyle = gradient(-70, 60, ['#163d92', '#1966d8', '#0e1a35'])
    ctx.fill(shape)
    ctx.shadowColor = 'transparent'
    ctx.strokeStyle = '#7ec5ff99'
    ctx.lineWidth = 2
    ctx.stroke(shape)
    ctx.save()
    ctx.clip(new Path2D('M-84 -104H84V80L72 92H-84Z'))
    ctx.fillStyle = '#a2ceff1a'
    ctx.fill(new Path2D('M-80 55L47 -75H77L-50 55Z M-37 55L84 -70V-61L-28 55Z'))
    if (photo) {
      ctx.save()
      ctx.beginPath()
      ctx.arc(24, -23, 59, 0, Math.PI * 2)
      ctx.fillStyle = '#f0f7ff'
      ctx.fill()
      ctx.lineWidth = 6
      ctx.strokeStyle = '#256bd5'
      ctx.stroke()
      ctx.clip()
      const edge = Math.min(photo.width, photo.height)
      ctx.drawImage(photo, (photo.width - edge) / 2, 0, edge, edge, -35, -82, 118, 118)
      ctx.restore()
    } else text(p.shortName[0], 24, -20, title, 76, white, 98, 'center')
    const shade = ctx.createLinearGradient(-84, 0, -12, 0)
    shade.addColorStop(0, '#071B4Dfa')
    shade.addColorStop(1, '#071B4D00')
    ctx.fillStyle = shade
    ctx.fill(shape)
    ctx.fillStyle = gradient(8, 50, ['#05142b00', '#05142b'])
    ctx.fillRect(-84, 8, 168, 43)
    ctx.fillStyle = '#05142b'
    ctx.fillRect(-84, 49, 168, 44)
    ctx.fillStyle = accent
    ctx.fillRect(-84, 87, 28, 5)
    ctx.restore()
    text(String(rating), -56, -39, title, 45, accent, 50, 'center')
    text(role, -55, -8, compact, 21, white, 49, 'center')
    // Every card carries the current team's crest, including players signed from another club.
    drawCrest(-55, 26, 40)
    ctx.fillStyle = '#081a39'
    ctx.lineJoin = 'round'
    ctx.strokeStyle = '#a4d6ff'
    ctx.lineWidth = 2
    ctx.fill(shirt)
    ctx.stroke(shirt)
    text(p.number ? String(p.number) : '–', 57, 30, compact, 24, white, 22, 'center')
    ctx.font = compact.replace('SIZE', '32')
    const nameSize = Math.max(24, Math.min(32, Math.floor((154 * 32) / ctx.measureText(p.shortName).width)))
    text(p.shortName, 0, 66, compact, nameSize, white, 154, 'center')
    ctx.restore()
  }
  let slot = 0
  rows.forEach((count, i) => {
    const y = 1040 - (i * 669) / (rows.length - 1)
    const spacing = Math.min(270, (990 - i * 30) / count)
    for (let j = 0; j < count; j++, slot++) {
      if (lineup[slot]) tile(lineup[slot], slot, 540 + (j - (count - 1) / 2) * spacing, y)
    }
  })

  text('CAIXA DISPONÍVEL', 58, 1215, body, 23, muted, 285)
  text(euros(team.cash), 56, 1277, title, 62, lime, 300)
  text('VALOR DO ELENCO', 403, 1215, body, 23, muted, 285)
  text(euros(total(team)), 401, 1277, title, 62, white, 324)
  ctx.save()
  ctx.translate(789, 1209)
  ctx.scale(1.65, 1.65)
  ctx.fillStyle = lime
  ctx.fill(new Path2D('M4 38 26 9h8l9 29H19l6-8h8l-4-12-15 20Z'))
  ctx.restore()
  text('ARENA', 872, 1231, title, 61, white, 154)
  ctx.letterSpacing = '3px'
  text('MASTER FC', 876, 1279, body, 21, lime, 148)
  ctx.letterSpacing = '0px'
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('PNG indisponível'))), 'image/png')
  })
}

export function PrintPreview({ team }: { team: Team }) {
  const { league, toast } = useGame()
  const [image, setImage] = useState<{ url: string; file: File; share: boolean }>()
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    let active = true
    let url = ''
    setImage(undefined)
    setFailed(false)
    makePoster(team, league.name)
      .then((blob) => {
        if (!active) return
        const file = new File([blob], 'arena-master-fc-' + team.clubId + '.png', { type: 'image/png' })
        url = URL.createObjectURL(blob)
        setImage({ url, file, share: !!navigator.canShare?.({ files: [file] }) })
      })
      .catch(() => {
        if (active) setFailed(true)
      })
    return () => {
      active = false
      if (url) URL.revokeObjectURL(url)
    }
  }, [team, league.name, attempt])
  if (failed)
    return (
      <button className="secondary full" onClick={() => setAttempt((n) => n + 1)}>
        Tentar gerar imagem novamente
      </button>
    )
  if (!image)
    return (
      <div className="empty" role="status">
        <Wait /> Preparando escalação…
      </div>
    )
  async function share() {
    if (!image) return
    try {
      await navigator.share({ files: [image.file], title: 'ARENA MASTER FC · ' + club[team.clubId].name })
    } catch (error) {
      if ((error as Error).name !== 'AbortError') toast('Baixe a imagem para compartilhar.')
    }
  }
  function download() {
    if (!image) return
    const link = document.createElement('a')
    link.href = image.url
    link.download = image.file.name
    document.body.appendChild(link)
    link.click()
    link.remove()
  }
  return (
    <>
      <img
        alt={'ARENA MASTER FC · Escalação do ' + club[team.clubId].name}
        src={image.url}
        style={{
          display: 'block',
          width: 'min(100%, 40dvh)',
          height: 'auto',
          margin: '0 auto',
          borderRadius: 10,
        }}
      />
      <button className="primary full" onClick={download}>
        <Download size={18} />
        Baixar PNG
      </button>
      {image.share && (
        <button className="secondary full" onClick={share}>
          <Share2 size={18} />
          Compartilhar
        </button>
      )}
    </>
  )
}
