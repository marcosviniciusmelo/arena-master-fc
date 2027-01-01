self.addEventListener('install', (event) => event.waitUntil(self.skipWaiting()))
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()))

function offerTarget(data) {
  const validId = (id) => typeof id === 'string' && /^[A-Za-z0-9_-]{1,80}$/.test(id)
  if (!validId(data?.leagueId) || !validId(data?.offerId)) return null
  return { leagueId: data.leagueId, offerId: data.offerId }
}

self.addEventListener('push', (event) => {
  let payload
  try {
    payload = event.data?.json()
  } catch {
    // Mesmo um push ilegível precisa gerar uma notificação visível.
    payload = null
  }
  const target = offerTarget(payload)
  const title = target && typeof payload.title === 'string' && payload.title.trim()
  const body = target && typeof payload.body === 'string' && payload.body.trim()
  event.waitUntil(
    self.registration.showNotification(title || 'ARENA MASTER FC', {
      body: body || 'Abra o jogo para conferir suas ofertas.',
      lang: 'pt-BR',
      icon: '/arena-192.png',
      badge: '/arena-badge.png',
      tag: target ? `arena-offer:${target.leagueId}:${target.offerId}` : 'arena-offer',
      data: target,
    }),
  )
})

async function openOffer(data) {
  const target = offerTarget(data)
  const url = new URL('/', self.location.origin)
  if (target) {
    url.searchParams.set('leagueId', target.leagueId)
    url.searchParams.set('offerId', target.offerId)
    const windows = await self.clients.matchAll({ type: 'window' })
    for (const client of windows) {
      const current = new URL(client.url)
      if (current.origin !== url.origin || current.pathname !== '/') continue
      if (current.searchParams.get('leagueId') !== target.leagueId) continue
      try {
        // Evita recarregar o jogo e perder alterações em andamento.
        await client.focus()
        client.postMessage({ type: 'arena:offer', ...target })
        return
      } catch {
        // A aba pode ter sido fechada entre a busca e o toque.
      }
    }
  }
  await self.clients.openWindow(url.href)
}

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  event.waitUntil(openOffer(event.notification.data))
})
