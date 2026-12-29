import { NextResponse } from 'next/server'
import { verifyAdminRequest } from '@/lib/firebase/verifyAdminRequest'
import { ensureAdminAuth } from '@/lib/firebase/adminAuth'
import { planBundleRepair, applyBundleRepair } from '@/lib/api/riftboundBundleRepair'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

// Staff only. Riftbound bundle repair (lib/api/riftboundBundleRepair.ts):
//   GET  → the plan (each "Bundles" duplicate and the original it merges into) — changes nothing
//   POST → works the plan out again and applies it
export async function GET(request: Request) {
  const denied = await verifyAdminRequest(request)
  if (denied) return denied
  try {
    return NextResponse.json(await planBundleRepair())
  } catch (e) {
    return NextResponse.json({ error: `Couldn't work out the repair: ${(e as Error).message}` }, { status: 502 })
  }
}

export async function POST(request: Request) {
  const denied = await verifyAdminRequest(request)
  if (denied) return denied
  try { await ensureAdminAuth() } catch (e) {
    return NextResponse.json({ error: `Nothing was changed — this server couldn't sign in to the database (${(e as Error).message}).` }, { status: 503 })
  }
  try {
    const result = await applyBundleRepair(await planBundleRepair())
    return NextResponse.json({ ok: true, ...result })
  } catch (e) {
    return NextResponse.json({ error: `The repair stopped: ${(e as Error).message}` }, { status: 500 })
  }
}
