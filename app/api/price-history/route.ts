import { NextResponse } from 'next/server'
import { verifyUserRequest } from '@/lib/firebase/verifyAdminRequest'
import { callerAccess } from '@/lib/premiumServer'
import { gradedAllowed } from '@/lib/api/gradedPrices'
import { loadBaselines, loadPriceSeries, TooManySetsError, type HistoryItem } from '@/lib/api/priceHistory'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

// Answers questions about the shared price history (lib/api/priceHistory.ts) so the browser only
// ever downloads results, never raw history:
//
//  mode "baselines" — each item's price at the start of each Portfolio window (24h / 7d / 30d /
//                     365d ago), plus its earliest recorded price. Portfolio's P&L — runs on every
//                     app open, so it reads the small daily price files, not months of history.
//  mode "series"    — full daily points for a few items. The card detail chart.
//  mode "portfolio" — one total value per day across all items (qty × that day's price, falling
//                     back to `fallback` where a card has no price yet that day). Analytics.
//
// Signed-in users only: it's real server work per call, so it shouldn't be open to anyone.

const DAY_MS = 86_400_000
const MAX_SERIES_ITEMS = 25
// More distinct cards than any real collection has — a bigger request is refused, so one request
// can't make the server load every set's history and loop over it (security review 2026-11-21)
const MAX_ITEMS = 20000
// "portfolio" reads every owned set's month docs for up to two years — far more work per item than
// baselines, so it takes fewer distinct cards (and loadPriceSeries refuses more than
// MAX_SERIES_SETS sets and reads a few sets at a time).
const MAX_PORTFOLIO_ITEMS = 5000

interface Body {
  mode: 'baselines' | 'series' | 'portfolio'
  days?: number
  items: (HistoryItem & { qty?: number; fallback?: number })[]
}

export async function POST(request: Request) {
  const unauthorized = await verifyUserRequest(request)
  if (unauthorized) return unauthorized

  const body = (await request.json().catch(() => null)) as Body | null
  if (!body || !Array.isArray(body.items)) return NextResponse.json({ error: 'Expected { mode, items }' }, { status: 400 })
  if (body.items.length > MAX_ITEMS) return NextResponse.json({ error: 'Too many items' }, { status: 413 })
  // Haven Premium (docs/premium-business.md): price history and the portfolio over time are
  // Premium once the launch switch is on — today's change (baselines) stays free. Without Premium,
  // slabs follow the raw history, as their value does (lib/api/gradedPrices.ts gradedAllowed).
  // (Baselines never need the check — it was two Firestore reads on every app open for nothing)
  if (body.mode !== 'baselines' && !(await callerAccess(request)).unlocked) return NextResponse.json({ error: 'premium', reason: 'history' }, { status: 402 })
  // Without graded prices a slab stays a slab: it reads the raw history at the Near Mint price, no
  // condition discount — what the live price routes value it at (lib/pricing.ts copyPrice)
  const graded = await gradedAllowed(request)
  const items = body.items.filter((i) => i && i.key && i.apiId && i.game)
  const now = Date.now()

  if (body.mode === 'baselines') {
    return NextResponse.json(await loadBaselines(items, now, graded))
  }

  if (body.mode === 'series') {
    // A card's own chart can reach back to the first archived day, 2024-02-08 (scripts/backfill-price-history.mjs)
    const days = Math.min(Math.max(Number(body.days) || 365, 1), 1500)
    const series = await loadPriceSeries(items.slice(0, MAX_SERIES_ITEMS), new Date(now - days * DAY_MS), graded)
    return NextResponse.json(Object.fromEntries(series))
  }

  if (body.mode === 'portfolio') {
    if (items.length > MAX_PORTFOLIO_ITEMS) return NextResponse.json({ error: 'Too many items' }, { status: 413 })
    const days = Math.min(Math.max(Number(body.days) || 365, 1), 730)
    let series: Awaited<ReturnType<typeof loadPriceSeries>>
    try {
      series = await loadPriceSeries(items, new Date(now - days * DAY_MS), graded)
    } catch (err) {
      if (err instanceof TooManySetsError) return NextResponse.json({ error: 'Too many sets' }, { status: 413 })
      throw err
    }
    // One point per calendar day that has any recorded price.
    const daySet = new Set<string>()
    series.forEach((points) => points.forEach((p) => daySet.add(p.date.slice(0, 10))))
    // Days in order, so each item's price is found by stepping one pointer forward through its
    // (date-ordered) points — not by re-reading them from the start every day
    const tracks = items.map((item) => {
      const points = series.get(item.key) ?? []
      return { item, times: points.map((p) => new Date(p.date).getTime()), prices: points.map((p) => p.price), at: -1 }
    })
    const timeline = Array.from(daySet).sort().map((day) => {
      const endOfDay = new Date(`${day}T23:59:59.999Z`).getTime()
      let value = 0
      for (const t of tracks) {
        while (t.at + 1 < t.times.length && t.times[t.at + 1] <= endOfDay) t.at++
        const price = (t.at >= 0 ? t.prices[t.at] : null) ?? t.item.fallback ?? 0
        value += price * (t.item.qty ?? 1)
      }
      return { day, value }
    })
    return NextResponse.json({ timeline })
  }

  return NextResponse.json({ error: 'Unknown mode' }, { status: 400 })
}
