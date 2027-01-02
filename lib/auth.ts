import { createHash, createHmac, randomBytes, randomInt, randomUUID, timingSafeEqual } from 'node:crypto'
import { MongoServerError } from 'mongodb'
import { type NextRequest, NextResponse } from 'next/server'
import { database, type Store } from './db'
import { sendCode, smtpReady } from './email'
import type { Manager, User } from './types'

export class RequestError extends Error {
  constructor(
    message: string,
    public readonly status = 400,
  ) {
    super(message)
  }
}

const sessionCookie = 'arena_session'
const demoCookie = 'arena_demo'
const sessionAge = 60 * 60 * 24 * 7
const digest = (text: string) => createHash('sha256').update(text).digest('hex')
const random = () => randomBytes(32).toString('base64url')
const localHost = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i
const cookieOptions = (maxAge: number, secure: boolean) => ({
  maxAge,
  secure,
  path: '/',
  httpOnly: true,
  sameSite: 'lax' as const,
})

export function validId(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{1,80}$/.test(value)
}

export function mode(req: NextRequest) {
  const host = req.headers.get('host') || req.nextUrl.host
  const forwarded = req.headers.get('x-forwarded-host')
  const local =
    localHost.test(host) && localHost.test(req.nextUrl.host) && (!forwarded || localHost.test(forwarded))
  const app = process.env.APP_URL || (local ? req.nextUrl.protocol + '//' + host : '')
  const origin = app ? new URL(app).origin : ''
  const localOrigin = !!origin && local && localHost.test(new URL(origin).host)
  const smtpHost = process.env.SMTP_HOST?.trim().toLowerCase().replace(/\.+$/, '')
  const mailtrap = smtpHost === 'sandbox.smtp.mailtrap.io' || smtpHost === 'smtp.mailtrap.io'
  const sandbox = mailtrap || smtpHost === '127.0.0.1' || smtpHost === '::1' || smtpHost === 'localhost'
  const scope = sandbox ? 'sandbox' : 'email'
  const emailAuth = smtpReady() && (localOrigin || (!sandbox && origin.startsWith('https://')))
  const demo =
    localOrigin &&
    !process.env.SMTP_HOST &&
    !process.env.SMTP_USER &&
    !process.env.SMTP_PASS &&
    !process.env.SMTP_FROM &&
    (process.env.DEMO_MODE === 'true' ||
      (process.env.NODE_ENV !== 'production' && process.env.DEMO_MODE !== 'false'))
  return { emailAuth, demo, origin, scope, mailtrap, secure: origin.startsWith('https://') }
}

export function requireSameOrigin(req: NextRequest) {
  const origin = req.headers.get('origin')
  const site = req.headers.get('sec-fetch-site')
  if ((origin && origin !== mode(req).origin) || (site && site !== 'same-origin')) {
    throw new RequestError('Origem inválida.', 403)
  }
  if (req.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    throw new RequestError('Envie os dados em JSON.', 415)
  }
}

type Identity = Manager & { email: string; picture?: string; trusted: boolean }
type Session = { _id: string; profile: Identity; expiresAt: Date; scope?: string }
type Account = { _id: string; id: string; name: string; email: string; createdAt: Date }
const sessions = async () => (await database()).collection<Session>('sessions')

export async function accountByEmail(email: string, scope: string): Promise<Manager | null> {
  return (await database())
    .collection<Account>('users')
    .findOne<Manager>({ _id: scope + ':' + digest(email) }, { projection: { _id: 0, id: 1, name: 1 } })
}

export const personas: Manager[] = [
  'Marco Silva',
  'Ana Costa',
  'Rafael Lima',
  'Lívia Reis',
  'Bruno Alves',
  'Caio Melo',
  'Pedro Dias',
  'Júlia Luz',
  'Dani Rocha',
  'Lucas Souza',
].map((name) => ({
  id:
    'demo-' +
    name
      .split(' ')[0]
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase(),
  name,
}))

export function demoProfile(id: string, canCreate = false): User | null {
  const persona = personas.find((p) => p.id === id)
  if (!persona) return null
  const admin = persona.id === personas[0].id
  return { ...persona, email: persona.id.slice(5) + '@demo.local', admin, canCreate: admin || canCreate }
}

export function adminEmails() {
  return (process.env.ADMIN_EMAILS || '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean)
}

async function sessionProfile(req: NextRequest, emailAuth: boolean, scope: string) {
  const token = req.cookies.get(sessionCookie)?.value
  if (!emailAuth || !token) return null
  const session = await (await sessions()).findOne({ _id: digest(token), expiresAt: { $gt: new Date() } })
  if (!session || (session.scope ?? 'email') !== scope) return null
  const profile = session.profile
  if (!session.scope && profile.id.startsWith('g-')) {
    await accountFor('email:' + digest(profile.email), profile.email)
    await (await sessions()).updateOne({ _id: session._id }, { $set: { scope: 'email' } })
  }
  return profile
}

// Input packets need a valid session and club ownership, not league creation permissions.
export async function controllerId(req: NextRequest) {
  const { demo, emailAuth, scope } = mode(req)
  if (demo) return demoProfile(req.cookies.get(demoCookie)?.value ?? personas[0].id)?.id
  return (await sessionProfile(req, emailAuth, scope))?.id
}

export async function currentUser(req: NextRequest, store: Store): Promise<User | null> {
  const { demo, emailAuth, scope } = mode(req)
  if (demo) {
    const user = demoProfile(req.cookies.get(demoCookie)?.value ?? personas[0].id)
    if (user && !user.admin) user.canCreate = await store.mayCreate(user.email)
    return user
  }
  const identity = await sessionProfile(req, emailAuth, scope)
  if (!identity) return null
  const { trusted, ...profile } = identity
  const admin = trusted && adminEmails().includes(profile.email)
  const canCreate = admin || (trusted && (await store.mayCreate(profile.email)))
  return { ...profile, admin, canCreate }
}

export function sessionIdFor(req: NextRequest) {
  const token = req.cookies.get(sessionCookie)?.value
  return token ? digest(token) : undefined
}

export async function signOut(req: NextRequest) {
  const sessionId = sessionIdFor(req)
  if (!mode(req).emailAuth || !sessionId) return
  const db = await database()
  await db.collection('push_devices').deleteMany({ sessionId })
  await (await sessions()).deleteOne({ _id: sessionId })
}

export function setLoginCookie(req: NextRequest, res: NextResponse, demoId: string | null) {
  const { demo, secure } = mode(req)
  if (demo) res.cookies.set(demoCookie, demoId || 'guest', cookieOptions(sessionAge, secure))
  else res.cookies.set(sessionCookie, '', cookieOptions(0, secure))
}

export async function readJson(req: NextRequest, max = 16_384): Promise<Record<string, unknown>> {
  requireSameOrigin(req)
  if (Number(req.headers.get('content-length')) > max) throw new RequestError('Pedido muito grande.', 413)
  const reader = req.body?.getReader()
  if (!reader) throw new RequestError('Pedido vazio.')
  const chunks: Uint8Array[] = []
  let length = 0
  while (true) {
    const { value, done } = await reader.read()
    if (done) break
    length += value.byteLength
    if (length > max) {
      await reader.cancel()
      throw new RequestError('Pedido muito grande.', 413)
    }
    chunks.push(value)
  }
  try {
    const body = JSON.parse(Buffer.concat(chunks).toString())
    if (body && typeof body === 'object' && !Array.isArray(body)) return body
  } catch {
    /* Invalid JSON. */
  }
  throw new RequestError('Pedido inválido.')
}

const minute = 60_000
const validity = 10 * minute
const maxAttempts = 5
const invalidCode = 'Código inválido ou expirado. Verifique os dígitos ou solicite outro código.'
const authHeaders = { 'Cache-Control': 'private, no-store' }

type Challenge = {
  _id: string
  nonce: string
  proof?: string
  sentAt: Date
  expiresAt: Date
  attempts: number
  ready: boolean
}
type Budget = { _id: string; count: number; expiresAt: Date }

export function normalizedEmail(value: unknown): string {
  const email = typeof value === 'string' ? value.trim().toLowerCase() : ''
  const [local, domain, extra] = email.split('@')
  const labels = domain?.split('.') ?? []
  if (
    !local ||
    !domain ||
    extra !== undefined ||
    email.length > 254 ||
    local.length > 64 ||
    !/^[a-z0-9_+%'-]+(?:\.[a-z0-9_+%'-]+)*$/.test(local) ||
    labels.length < 2 ||
    !labels.every((label) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))
  )
    throw new RequestError('Informe um e-mail válido.')
  return email
}

function displayName(value: unknown) {
  if (value === undefined || value === '') return undefined
  if (typeof value !== 'string' || /[\p{Cc}\p{Cf}<>@]/u.test(value)) {
    throw new RequestError('Informe apenas o nome que aparecerá no jogo.')
  }
  const name = value.trim().replace(/\s+/g, ' ')
  if (name.length < 2 || name.length > 60) throw new RequestError('Use de 2 a 60 caracteres no nome.')
  return name
}

function proof(id: string, nonce: string, code: string) {
  // A database dump alone must not let someone test the million possible codes.
  const key =
    process.env.OTP_SECRET ||
    createHmac('sha256', process.env.SMTP_PASS!).update('arena:email-auth:v1').digest()
  return createHmac('sha256', key).update([id, nonce, code].join(':')).digest('hex')
}

class SlowDown extends RequestError {
  constructor(readonly seconds: number) {
    super('Aguarde antes de tentar novamente.', 429)
  }
}

async function limit(scope: string, period: number, maximum: number) {
  const now = Date.now()
  const window = Math.floor(now / period)
  const until = (window + 1) * period
  const table = (await database()).collection<Budget>('login_limits')
  const row = await table.findOneAndUpdate(
    { _id: scope + ':' + window },
    { $inc: { count: 1 }, $setOnInsert: { expiresAt: new Date(until) } },
    { upsert: true, returnDocument: 'after' },
  )
  if (!row || row.count > maximum) throw new SlowDown(Math.ceil((until - now) / 1000))
}

function failure(error: unknown) {
  const headers = new Headers(authHeaders)
  if (error instanceof SlowDown) headers.set('Retry-After', String(error.seconds))
  if (error instanceof RequestError)
    return NextResponse.json({ error: error.message }, { status: error.status, headers })
  // Never expose transport errors, credentials, message contents or the account list.
  return NextResponse.json(
    { error: 'Não foi possível concluir o acesso. Tente novamente mais tarde.' },
    { status: 503, headers },
  )
}

async function authInput(req: NextRequest) {
  const body = await readJson(req, 2048)
  const { emailAuth, scope, secure } = mode(req)
  if (!emailAuth) throw new RequestError('O acesso por e-mail está indisponível.', 503)
  const email = normalizedEmail(body.email)
  return { body, email, id: scope + ':' + digest(email), scope, secure }
}

export async function requestCode(req: NextRequest) {
  try {
    const { email, id } = await authInput(req)
    // Shared ceilings protect the mail service even behind an untrusted proxy.
    await limit('send', minute, 30)
    const codes = (await database()).collection<Challenge>('login_codes')
    const now = Date.now()
    const previous = await codes.findOne({ _id: id }, { projection: { sentAt: 1 } })
    if (previous && previous.sentAt.getTime() + minute > now) {
      throw new SlowDown(Math.ceil((previous.sentAt.getTime() + minute - now) / 1000))
    }
    await limit('recipient:' + id, 60 * minute, 6)
    const nonce = random()
    const code = randomInt(1_000_000).toString().padStart(6, '0')
    const challenge: Challenge = {
      _id: id,
      nonce,
      proof: proof(id, nonce, code),
      sentAt: new Date(now),
      expiresAt: new Date(now + validity),
      attempts: 0,
      ready: false,
    }
    try {
      // Keep this row even after successful verification to enforce the resend delay.
      await codes.replaceOne({ _id: id, sentAt: { $lte: new Date(now - minute) } }, challenge, {
        upsert: true,
      })
    } catch (error) {
      if (error instanceof MongoServerError && error.code === 11000) {
        const last = await codes.findOne({ _id: id }, { projection: { sentAt: 1 } })
        throw new SlowDown(Math.max(1, Math.ceil(((last?.sentAt.getTime() ?? now) + minute - now) / 1000)))
      }
      throw error
    }
    await sendCode(email, code)
    await codes.updateOne({ _id: id, nonce }, { $set: { ready: true } })
    return NextResponse.json({ ok: true }, { headers: authHeaders })
  } catch (error) {
    return failure(error)
  }
}

async function accountFor(id: string, email: string, name?: string) {
  const users = (await database()).collection<Account>('users')
  const existing = await users.findOne({ _id: id })
  if (existing) return existing
  // Older installations only retained the identity inside saved sessions.
  // A verified e-mail may recover that manager ID while its session record exists.
  const legacy = id.startsWith('email:')
    ? await (
        await sessions()
      ).findOne({ 'profile.email': email, 'profile.id': { $regex: '^g-' } }, { sort: { expiresAt: -1 } })
    : null
  const account = await users.findOneAndUpdate(
    { _id: id },
    {
      $setOnInsert: {
        id: legacy?.profile.id ?? 'e-' + randomUUID(),
        email,
        name: name ?? legacy?.profile.name ?? 'Participante',
        createdAt: new Date(),
      },
    },
    { upsert: true, returnDocument: 'after' },
  )
  if (!account) throw new Error('Conta indisponível.')
  return account
}

export async function verifyCode(req: NextRequest) {
  try {
    const { body, email, id, secure, scope } = await authInput(req)
    const name = displayName(body.name)
    const code = body.code
    if (typeof code !== 'string' || !/^\d{6}$/.test(code))
      throw new RequestError('Digite os seis dígitos do código.')
    await limit('verify', minute, 300)
    const codes = (await database()).collection<Challenge>('login_codes')
    const row = await codes.findOne({
      _id: id,
      ready: true,
      expiresAt: { $gt: new Date() },
      attempts: { $lt: maxAttempts },
    })
    if (!row?.proof) throw new RequestError(invalidCode, 401)
    const guard = {
      _id: id,
      nonce: row.nonce,
      ready: true,
      expiresAt: { $gt: new Date() },
      attempts: { $lt: maxAttempts },
    }
    if (!timingSafeEqual(Buffer.from(row.proof, 'hex'), Buffer.from(proof(id, row.nonce, code), 'hex'))) {
      await codes.updateOne(guard, { $inc: { attempts: 1 } })
      throw new RequestError(invalidCode, 401)
    }
    // Concurrent verification, expiry, a new request or the last failed attempt invalidates this claim.
    const claimed = await codes.updateOne(guard, { $set: { ready: false }, $unset: { proof: '' } })
    if (!claimed.modifiedCount) throw new RequestError(invalidCode, 401)
    const account = await accountFor(id, email, name)
    const profile: Identity = { id: account.id, name: account.name, email, trusted: true }
    const token = random()
    await signOut(req)
    await (
      await sessions()
    ).insertOne({
      _id: digest(token),
      scope,
      profile,
      expiresAt: new Date(Date.now() + sessionAge * 1000),
    })
    const res = NextResponse.json({ ok: true }, { headers: authHeaders })
    res.cookies.set(sessionCookie, token, cookieOptions(sessionAge, secure))
    return res
  } catch (error) {
    return failure(error)
  }
}
