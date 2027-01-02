import type { Metadata, Viewport } from 'next'
import '@fontsource-variable/manrope'
import '@fontsource/barlow-condensed/600.css'
import '@fontsource/barlow-condensed/700.css'
import '@fontsource/barlow-condensed/700-italic.css'
import '@fontsource/barlow-condensed/800-italic.css'
import './globals.css'
import './screens.css'
import './mobile.css'
import './players.css'
import './replay.css'
import './motion.css'
import './lineup.css'
import './live.css'
import './action-field.css'
import './bidding.css'
import './format-picker.css'
import './groups.css'
import './prizes.css'
import './members.css'
import './push.css'
import './play-pad.css'
import './play-game.css'
import './club-filter.css'
import './duels.css'

export const metadata: Metadata = {
  title: 'ARENA MASTER FC • Futebol europeu',
  icons: { apple: '/arena-192.png' },
  applicationName: 'ARENA MASTER FC',
  description: 'Monte seu elenco, negocie jogadores e dispute a taça com seus amigos.',
}
export const viewport: Viewport = {
  themeColor: '#090d15',
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
}
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="pt-BR">
      <body>{children}</body>
    </html>
  )
}
