import { after, type NextRequest } from 'next/server'
import { game } from '../../../lib/server'
import { sendOfferPush } from '../../../lib/push'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export function GET(req: NextRequest) {
  return game(req)
}

export function POST(req: NextRequest) {
  return game(req, (notice, auth) => after(() => sendOfferPush(notice, auth)))
}
