import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID, createHash } from 'node:crypto'
import { createServer } from 'node:net'
import { once } from 'node:events'
import { NextRequest } from 'next/server'
import type { State } from '../lib/types'

const uri = process.env.ARENA_TEST_MONGODB_URI
const dbName = 'arena_auth_test_' + randomUUID().replaceAll('-', '')
const origin = 'http://127.0.0.1:3222'
const email = 'ana+arena@example.test'
Object.assign(process.env, {
  MONGODB_URI: uri || '',
  MONGODB_DB: dbName,
  APP_URL: origin,
  DEMO_MODE: 'true',
  SMTP_HOST: '',
  SMTP_PORT: '',
  SMTP_USER: '',
  SMTP_PASS: '',
  SMTP_FROM: '',
  OTP_SECRET: '',
  ADMIN_EMAILS: email,
})

function req(path: string, body?: object, cookie = '', from = origin) {
  return new NextRequest(origin + path, {
    method: body ? 'POST' : 'GET',
    headers: { 'content-type': 'application/json', origin: from, cookie },
    body: body && JSON.stringify(body),
  })
}

// Minimal loopback-only mail sink. Never log the message, code, cookie or credentials.
async function inbox() {
  const messages: string[] = []
  const server = createServer((socket) => {
    let buffer = ''
    let receiving = false
    const reply = (line: string) => socket.write(line + '\r\n')
    socket.setEncoding('utf8')
    socket.on('error', () => {})
    socket.on('data', (data) => {
      buffer += data
      while (true) {
        const end = receiving ? '\r\n.\r\n' : '\r\n'
        const index = buffer.indexOf(end)
        if (index === -1) return
        const line = buffer.slice(0, index)
        buffer = buffer.slice(index + end.length)
        if (receiving) {
          receiving = false
          messages.push(line.replace(/=\r\n/g, ''))
          reply('250 Accepted')
        } else if (/^EHLO/i.test(line)) reply('250-test.local\r\n250 AUTH PLAIN')
        else if (/^AUTH PLAIN/i.test(line)) reply('235 OK')
        else if (/^DATA$/i.test(line)) {
          receiving = true
          reply('354 Send message')
        } else if (/^QUIT/i.test(line)) {
          socket.end('221 Bye\r\n')
          return
        } else reply('250 OK')
      }
    })
    reply('220 test.local ESMTP')
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  assert.ok(address && typeof address !== 'string')
  Object.assign(process.env, {
    SMTP_HOST: '127.0.0.1',
    SMTP_PORT: String(address.port),
    SMTP_USER: 'local',
    SMTP_PASS: randomUUID(),
    SMTP_FROM: 'Na Estante <no-reply@naestante.local>',
  })
  return {
    server,
    messages,
    latest() {
      const digits = messages.at(-1)?.match(/(?:^|\n)\s*(\d{6})\s*\r?\n/)?.[1]
      assert.ok(digits, 'O e-mail deve conter um código de seis dígitos.')
      return digits
    },
  }
}

test('sem SMTP as rotas recusam login e não exibem códigos. Mailtrap é restrito à máquina local', async () => {
  const { mode, normalizedEmail } = await import('../lib/auth')
  const { POST } = await import('../app/api/auth/code/route')
  const input = req('/api/auth/code', { email })
  assert.equal(mode(input).demo, true)
  assert.equal((await POST(input)).status, 503)
  assert.equal(normalizedEmail(' ANA+arena@EXAMPLE.test '), email)
  for (const bad of [
    1,
    {},
    'nome <a@b.test>',
    'a,b@example.test',
    'a@b.test\r\nBcc:someone@local.test',
    'a@b@c.d',
    'a@host',
  ]) {
    assert.throws(() => normalizedEmail(bad))
  }
  Object.assign(process.env, {
    SMTP_HOST: 'sandbox.smtp.mailtrap.io',
    SMTP_PORT: '2525',
    SMTP_USER: 'test',
    SMTP_PASS: 'test',
    SMTP_FROM: 'test@example.test',
  })
  assert.equal(mode(req('/')).emailAuth, true)
  assert.equal(mode(req('/')).demo, false)
  const external = new NextRequest('https://public.example.test/')
  assert.equal(mode(external).emailAuth, false)
  process.env.APP_URL = 'https://public.example.test'
  assert.equal(mode(external).emailAuth, false)
  assert.equal(mode(req('/')).emailAuth, false)
  process.env.SMTP_HOST = 'smtp.example.test'
  assert.equal(mode(external).emailAuth, true)
  assert.equal(mode(external).secure, true)
  process.env.APP_URL = origin
  process.env.SMTP_HOST = ''
})

test(
  'MongoDB e SMTP local • entrega, limites, reenvio, expiração, uso único e permissões',
  { skip: !uri },
  async (t) => {
    const mail = await inbox()
    t.after(() => {
      mail.server.close()
    })
    const { POST: requestCode } = await import('../app/api/auth/code/route')
    const { POST: verifyCode } = await import('../app/api/auth/verify/route')
    const { game } = await import('../lib/server')
    const { database, disconnect } = await import('../lib/db')
    const db = await database()
    assert.equal(db.databaseName, dbName)
    t.after(async () => {
      try {
        if (db.databaseName === dbName && /^arena_auth_test_[a-f0-9]{32}$/.test(dbName))
          await db.dropDatabase()
      } finally {
        await disconnect()
      }
    })
    const send = (address = email) => requestCode(req('/api/auth/code', { email: address }))
    const verify = (code: string, address = email, name?: string) =>
      verifyCode(req('/api/auth/verify', { email: address, code, name }))
    const state = async (cookie = ''): Promise<State> =>
      (await game(req('/api/game', undefined, cookie))).json()
    const post = (cookie: string, body: object) => game(req('/api/game', body, cookie))
    const table = db.collection('login_codes')
    const resend = async () => {
      await table.updateMany({}, { $set: { sentAt: new Date(Date.now() - 61_000) } })
      assert.equal((await send()).status, 200)
      return mail.latest()
    }
    assert.equal((await state('arena_demo=demo-marco')).user, null)
    assert.equal((await post('', { type: 'demo', userId: 'demo-marco' })).status, 403)
    assert.equal(
      (await requestCode(req('/api/auth/code', { email }, '', 'https://public.example.test'))).status,
      403,
    )
    assert.equal((await send('a@b.test,otros@example.test')).status, 400)
    assert.equal((await send('a'.repeat(2600))).status, 413)
    assert.equal(mail.messages.length, 0)
    const attempts = await Promise.all([send(email.toUpperCase()), send()])
    assert.deepEqual(attempts.map((r) => r.status).sort(), [200, 429])
    assert.deepEqual(await attempts.find((r) => r.ok)!.json(), { ok: true })
    assert.ok(Number(attempts.find((r) => !r.ok)!.headers.get('retry-after')) > 0)
    assert.equal(mail.messages.length, 1)
    const initial = mail.latest()
    const challenge = await table.findOne({})
    assert.equal(challenge?.expiresAt.getTime() - challenge?.sentAt.getTime(), 600000)
    assert.equal(challenge?.proof.length, 64)
    assert.equal(challenge?.code, undefined)
    assert.equal((await verify(initial, 'nobody@example.test')).status, 401)
    assert.equal((await verify(initial, email, '<admin>')).status, 400)
    const wrong = initial === '000000' ? '111111' : '000000'
    for (let i = 0; i < 5; i++) assert.equal((await verify(wrong)).status, 401)
    assert.equal((await verify(initial)).status, 401)
    const expired = await resend()
    await table.updateMany({}, { $set: { expiresAt: new Date(Date.now() - 50) } })
    assert.equal((await verify(expired)).status, 401)
    const obsolete = await resend()
    const current = await resend()
    if (obsolete !== current) assert.equal((await verify(obsolete)).status, 401)
    const concurrent = await Promise.all([
      verify(current, email, 'Ana Luz'),
      verify(current, email, 'Ana Luz'),
    ])
    assert.deepEqual(concurrent.map((r) => r.status).sort(), [200, 401])
    const success = concurrent.find((r) => r.ok)!
    assert.deepEqual(await success.json(), { ok: true })
    const header = success.headers.get('set-cookie')!
    assert.ok(header.includes('HttpOnly') && /SameSite=lax/i.test(header))
    const cookie = header.split(';')[0]
    const admin = await state(cookie)
    assert.equal(admin.user?.admin, true)
    assert.equal(admin.user?.name, 'Ana Luz')
    assert.equal(admin.emailAuth, true)
    assert.equal(admin.demo, false)
    assert.ok(!(await table.findOne({}))?.proof)
    assert.equal((await verify(current)).status, 401)
    assert.equal((await send()).status, 429)
    const second = 'outra@example.test'
    assert.equal((await send(second)).status, 200)
    const auth = await verify(mail.latest(), second)
    const userCookie = auth.headers.get('set-cookie')!.split(';')[0]
    assert.equal((await state(userCookie)).user?.name, 'Participante')
    const grant = { type: 'grant', email: second }
    assert.equal((await post(userCookie, grant)).status, 403)
    assert.equal((await state(userCookie)).user?.canCreate, false)
    assert.equal((await post(cookie, grant)).status, 200)
    assert.equal((await state(userCookie)).user?.canCreate, true)
    assert.equal((await post(cookie, { ...grant, type: 'revoke' })).status, 200)
    assert.equal((await state(userCookie)).user?.canCreate, false)
    assert.equal((await post(cookie, { type: 'logout' })).status, 200)
    assert.equal((await state(cookie)).user, null)
    const signed = await verify(await resend())
    const restored = await state(signed.headers.get('set-cookie')!.split(';')[0])
    assert.equal(restored.user?.id, admin.user?.id)
    assert.equal(restored.user?.name, 'Ana Luz')
    // Switch to a non-sandbox configuration for read-only session migration. Never send mail.
    process.env.SMTP_HOST = 'smtp.example.test'
    assert.equal((await state(userCookie)).user, null)
    const legacyToken = randomUUID()
    const tokenHash = createHash('sha256').update(legacyToken).digest('hex')
    const profile = { id: 'g-old', name: 'Perfil antigo', trusted: true, email: 'legacy@example.test' }
    await db.collection<{ _id: string; profile: typeof profile; expiresAt: Date }>('sessions').insertOne({
      _id: tokenHash,
      profile,
      expiresAt: new Date(Date.now() + 60_000),
    })
    assert.equal((await state('arena_session=' + legacyToken)).user?.id, profile.id)
    assert.equal((await db.collection('users').findOne({ email: profile.email }))?.id, profile.id)
  },
)
