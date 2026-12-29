import { NextResponse } from 'next/server'
import { verifyAdminRequest } from '@/lib/firebase/verifyAdminRequest'
import { ensureAdminAuth } from '@/lib/firebase/adminAuth'
import { planLorcanaPromoSort, applyLorcanaPromoSort } from '@/lib/api/lorcanaPromoSort'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

// Staff only. Lorcana promo sort (lib/api/lorcanaPromoSort.ts):
//   GET  → the plan (which cards move where, the Cardex categories) — changes nothing
//   POST → works the plan out again and applies it
export async function GET(request: Request) {
  const denied = await verifyAdminRequest(request)
  if (denied) return denied
  try {
    return NextResponse.json(await planLorcanaPromoSort())
  } catch (e) {
    return NextResponse.json({ error: `Couldn't work out the sort: ${(e as Error).message}` }, { status: 502 })
  }
}

export async function POST(request: Request) {
  const denied = await verifyAdminRequest(request)
  if (denied) return denied
  try { await ensureAdminAuth() } catch (e) {
    return NextResponse.json({ error: `Nothing was changed — this server couldn't sign in to the database (${(e as Error).message}).` }, { status: 503 })
  }
  try {
    const plan = await planLorcanaPromoSort()
    const result = await applyLorcanaPromoSort(plan)
    return NextResponse.json({ ok: true, ...result, plan })
  } catch (e) {
    return NextResponse.json({ error: `The sort stopped: ${(e as Error).message}` }, { status: 500 })
  }
}
