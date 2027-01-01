import { createHash } from 'node:crypto'
import { type NextRequest, NextResponse } from 'next/server'
import webPush, { type PushSubscription, type RequestOptions } from 'web-push'
import { currentUser, mode, readJson, RequestError, sessionIdFor } from './auth'
import { database, storeFor } from './db'
import type { offerPush } from './push-offer'

type Device = {
  _id: string
  userId: string
  scope: string
  sessionId: string
  subscription: PushSubscription
  updatedAt: Date
}
type Credentials = { _id: string; publicKey: string; privateKey: string }
type Delivery = (subscription: PushSubscription, payload: string, options: RequestOptions) => Promise<unknown>

const devices = async () => (await database()).collection<Device>('push_devices')

// All instances and builds must sign for the same application.
async function credentials() {
  const config = (await database()).collection<Credentials>('push_config')
  const id = { _id: 'vapid' }
  const saved = await config.findOne(id)
  if (saved) return saved
  const keys = await config.findOneAndUpdate(
    id,
    { $setOnInsert: webPush.generateVAPIDKeys() },
    { upsert: true, returnDocument: 'after' },
  )
  if (!keys) throw new Error('VAPID indisponível')
  return keys
}

// The endpoint is supplied by a browser, never accept an arbitrary outbound URL.
function subscriptionFrom(input: unknown): PushSubscription {
  const invalid = new RequestError('Inscrição de notificações inválida.')
  const { endpoint, keys } = (input ?? {}) as Partial<PushSubscription>
  if (typeof endpoint !== 'string' || endpoint.length > 4096 || !URL.canParse(endpoint)) throw invalid
  const url = new URL(endpoint)
  const allowed =
    url.hostname === 'fcm.googleapis.com' ||
    url.hostname === 'updates.push.services.mozilla.com' ||
    url.hostname.endsWith('.push.apple.com') ||
    url.hostname.endsWith('.notify.windows.com')
  if (
    !allowed ||
    url.protocol !== 'https:' ||
    url.port ||
    url.username ||
    url.password ||
    url.hash ||
    url.pathname === '/'
  )
    throw invalid
  const validKey = (s: unknown, bytes: number): s is string =>
    typeof s === 'string' && /^[a-zA-Z0-9_-]+$/.test(s) && Buffer.from(s, 'base64url').length === bytes
  if (
    !validKey(keys?.auth, 16) ||
    !validKey(keys?.p256dh, 65) ||
    Buffer.from(keys.p256dh, 'base64url')[0] !== 4
  )
    throw invalid
  return { endpoint: url.href, keys: { auth: keys.auth, p256dh: keys.p256dh } }
}

function response(data: object, status = 200) {
  return NextResponse.json(data, { status, headers: { 'Cache-Control': 'private, no-store' } })
}

export async function pushSettings(req: NextRequest) {
  try {
    const { type, subscription: input } = await readJson(req)
    const { emailAuth, demo, scope } = mode(req)
    const sessionId = sessionIdFor(req)
    const user = emailAuth && !demo && sessionId && (await currentUser(req, await storeFor(false)))
    if (!user || !sessionId) throw new RequestError('Entre para configurar os avisos.', 401)
    if (type !== 'status' && type !== 'subscribe' && type !== 'unsubscribe')
      throw new RequestError('Opção inválida.')
    const subscription = type === 'status' && !input ? null : subscriptionFrom(input)
    const { publicKey } = await credentials()
    if (!subscription) return response({ publicKey, enabled: false })
    const collection = await devices()
    const _id = createHash('sha256').update(subscription.endpoint).digest('hex')
    const userId = user.id
    const owner = { _id, userId, scope }
    if (type === 'subscribe') {
      const device = { userId, scope, sessionId, subscription, updatedAt: new Date() }
      await collection.updateOne({ _id }, { $set: device }, { upsert: true })
      return response({ publicKey, enabled: true })
    }
    if (type === 'unsubscribe') {
      await collection.deleteOne(owner)
      return response({ publicKey, enabled: false })
    }
    // Reconnect after an expired login only for the same account on this device.
    const proof = {
      _id,
      'subscription.keys.auth': subscription.keys.auth,
      'subscription.keys.p256dh': subscription.keys.p256dh,
    }
    await collection.deleteOne({ ...proof, $or: [{ userId: { $ne: userId } }, { scope: { $ne: scope } }] })
    const result = await collection.updateOne({ ...proof, ...owner }, { $set: { sessionId } })
    return response({ publicKey, enabled: result.matchedCount === 1 })
  } catch (error) {
    if (error instanceof RequestError) return response({ error: error.message }, error.status)
    return response({ error: 'Não foi possível configurar os avisos. Tente novamente.' }, 503)
  }
}

export async function sendOfferPush(
  notice: NonNullable<ReturnType<typeof offerPush>>,
  auth: { scope: string; origin: string },
  deliver: Delivery = webPush.sendNotification.bind(webPush),
) {
  try {
    const collection = await devices()
    const targets = await collection.find({ userId: notice.userId, scope: auth.scope }).toArray()
    if (!targets.length) return
    const { publicKey, privateKey } = await credentials()
    const subject = auth.origin.startsWith('https://') ? auth.origin : 'https://arenafc.spaceodyssey.com.br'
    const payload = JSON.stringify(notice.payload)
    const results = await Promise.allSettled(
      targets.map(async (device) => {
        try {
          await deliver(device.subscription, payload, {
            TTL: notice.ttl,
            urgency: 'high',
            timeout: 5000,
            vapidDetails: { subject, publicKey, privateKey },
          })
        } catch (error) {
          const status = (error as { statusCode?: number })?.statusCode
          if (status !== 404 && status !== 410) throw error
          // A replacement subscription may already be active by the time the provider answers.
          await collection.deleteOne({ _id: device._id, updatedAt: device.updatedAt })
        }
      }),
    )
    const failures = results.filter((r) => r.status === 'rejected').length
    if (failures) console.warn('Falhas no envio de avisos de oferta:', failures)
  } catch {
    console.error('Não foi possível entregar os avisos de oferta.')
  }
}
