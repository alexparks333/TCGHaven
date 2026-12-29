import { NextResponse } from 'next/server'
import { ensureAdminAuth } from '@/lib/firebase/adminAuth'
import { verifyAdminRequest } from '@/lib/firebase/verifyAdminRequest'
import { invalidateSetsCache } from '@/lib/api/search'
import { emptyRegistrySets, removeEmptyRegistrySets, isEmptySetGame } from '@/lib/api/emptySets'

export const dynamic = 'force-dynamic'

// Admin Catalog's "empty sets" notice (lib/api/emptySets.ts). Staff only.
//   GET  ?game=onepiece                    → { sets: [names of registry sets with no cards] }
//   POST { game, setNames: [...] }         → removes those still empty → { removed: [...] }

export async function GET(request: Request) {
  const unauthorized = await verifyAdminRequest(request)
  if (unauthorized) return unauthorized
  const game = new URL(request.url).searchParams.get('game')
  if (!isEmptySetGame(game)) return NextResponse.json({ sets: [] })
  return NextResponse.json({ sets: await emptyRegistrySets(game) }, { headers: { 'Cache-Control': 'no-store' } })
}

export async function POST(request: Request) {
  const unauthorized = await verifyAdminRequest(request)
  if (unauthorized) return unauthorized
  const body = await request.json().catch(() => null)
  const names = Array.isArray(body?.setNames) ? (body.setNames as unknown[]).filter((n): n is string => typeof n === 'string' && !!n) : null
  if (!isEmptySetGame(body?.game) || !names?.length) {
    return NextResponse.json({ error: 'Expected { game: "onepiece"|"lorcana"|"riftbound", setNames: string[] }' }, { status: 400 })
  }
  try { await ensureAdminAuth() } catch (e) {
    return NextResponse.json({ error: `Nothing was removed — this server couldn't sign in to the database (${(e as Error).message}).` }, { status: 503 })
  }
  const removed = await removeEmptyRegistrySets(body.game, names)
  invalidateSetsCache(body.game)
  return NextResponse.json({ ok: true, removed })
}
