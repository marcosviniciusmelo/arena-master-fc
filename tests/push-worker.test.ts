import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { runInNewContext } from 'node:vm'

const source = readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8')
const origin = 'https://arena.example'
const target = { leagueId: 'liga-1', offerId: 'oferta_2' }
const payload = { ...target, title: 'Nova oferta', body: 'O Milan ofereceu € 20 mi.' }

function worker(windows: object[] = []) {
  const listeners: Record<string, (event: object) => void> = {}
  const notifications: { title: string; options: NotificationOptions }[] = []
  const opened: string[] = []
  const self = {
    location: { origin },
    addEventListener(name: string, listener: (event: object) => void) {
      listeners[name] = listener
    },
    registration: {
      async showNotification(title: string, options: NotificationOptions) {
        notifications.push({ title, options: structuredClone(options) })
      },
    },
    clients: {
      async matchAll(options: object) {
        assert.deepEqual(structuredClone(options), { type: 'window' })
        return windows
      },
      async openWindow(url: string) {
        opened.push(url)
      },
    },
  }
  runInNewContext(source, { self, URL })

  async function fire(name: string, event: object) {
    let pending: Promise<unknown> | undefined
    listeners[name]({ ...event, waitUntil: (promise: Promise<unknown>) => (pending = promise) })
    assert.ok(pending)
    await pending
  }
  async function click(data: unknown) {
    let closed = false
    await fire('notificationclick', { notification: { data, close: () => (closed = true) } })
    assert.ok(closed)
  }
  return { listeners, notifications, opened, fire, click }
}

test('push sem janela exibe a oferta e abre o jogo na liga correta ao tocar', async () => {
  const sw = worker()
  assert.equal(sw.listeners.fetch, undefined)
  await sw.fire('push', { data: { json: () => ({ ...payload, url: 'https://externo.example' }) } })
  const [{ title, options }] = sw.notifications
  assert.equal(title, payload.title)
  assert.deepEqual(options, {
    body: payload.body,
    lang: 'pt-BR',
    icon: '/arena-192.png',
    badge: '/arena-badge.png',
    tag: 'arena-offer:liga-1:oferta_2',
    data: target,
  })
  await sw.click(options.data)
  assert.deepEqual(sw.opened, [origin + '/?leagueId=liga-1&offerId=oferta_2'])
})

test('toque reaproveita a aba da liga sem recarregar nem interferir em outra liga', async () => {
  const actions: unknown[] = []
  const sw = worker([
    { url: origin + '/?leagueId=outra', focus: () => actions.push('outra') },
    {
      url: origin + '/?leagueId=liga-1',
      focus: () => actions.push('focus'),
      postMessage: (data: unknown) => actions.push(structuredClone(data)),
    },
  ])
  await sw.click(target)
  assert.deepEqual(actions, ['focus', { type: 'arena:offer', ...target }])
  assert.deepEqual(sw.opened, [])
})

test('se a aba foi fechada durante o toque, a oferta abre em outra janela', async () => {
  const sw = worker([
    { url: origin + '/?leagueId=liga-1', focus: () => Promise.reject(new Error('fechada')) },
  ])
  await sw.click(target)
  assert.deepEqual(sw.opened, [origin + '/?leagueId=liga-1&offerId=oferta_2'])
})

test('dados ausentes ou inválidos só podem abrir a página inicial', async () => {
  const sw = worker()
  await sw.fire('push', { data: { json: () => JSON.parse('inválido') } })
  const [{ title, options }] = sw.notifications
  assert.equal(title, 'ARENA MASTER FC')
  assert.equal(options.data, null)
  await sw.click(options.data)
  await sw.click({ ...target, leagueId: '//externo.example' })
  await sw.click({ ...target, offerId: 'x'.repeat(81) })
  assert.deepEqual(sw.opened, Array(3).fill(origin + '/'))
})
