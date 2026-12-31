import { realSquad } from '../../../lib/football'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(request: Request) {
  const id = new URL(request.url).searchParams.get('clubId')
  const result = id && (await realSquad(id))
  if (!result) return Response.json({ error: 'Clube não encontrado.' }, { status: 404 })
  return Response.json(result, { headers: { 'Cache-Control': 'no-store' } })
}
