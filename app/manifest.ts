import type { MetadataRoute } from 'next'

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: '/',
    name: 'ARENA MASTER FC',
    short_name: 'ARENA',
    lang: 'pt-BR',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    background_color: '#090d15',
    theme_color: '#090d15',
    icons: [192, 512].map((size) => ({
      src: '/arena-' + size + '.png',
      sizes: size + 'x' + size,
      type: 'image/png',
    })),
  }
}
