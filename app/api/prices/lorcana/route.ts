import { NextRequest } from 'next/server'
import { loadCatalogMap } from '@/lib/api/catalog'
import { copyPrice, gradingOf } from '@/lib/pricing'
import type { Edition, Finish } from '@/lib/types'
import { gradedFor, withGraded, noteGradedSource, priceReply, type GradingInput, type GradedSource } from '@/lib/api/gradedPrices'

export const dynamic = 'force-dynamic'

interface CardInput extends GradingInput {
  id: string
  apiId: string
  isFoil: boolean
  edition?: Edition   // a printing picked in Add Card (lib/printings.ts) — always 'unlimited' here
  finish?: Finish     // Magic Nonfoil / Foil / Foil Etched; Lorcana Normal / Cold Foil / Holofoil; Riftbound Normal / Foil
}

interface CatalogCard {
  id: string
  marketPrice: number
  marketPriceFoil: number
  variantPrices?: Record<string, number>
}

// Reads prices straight from the catalog (kept fresh by the 6-hourly cron —
// app/api/cron/sync-prices/route.ts — rather than live-fetching lorcast.com one card at a time
// on every Portfolio refresh, which used to be the slowest of the three games by far; see
// CLAUDE.md "Price Data" for the full rationale).
export async function POST(req: NextRequest) {
  const body: { cards: CardInput[]; withSources?: boolean } = await req.json()
  const { cards } = body
  if (!cards.length) return priceReply(req, body, {}, {})

  const byId = await loadCatalogMap<CatalogCard>('lorcana') // the cache's own lookup — no per-request copy
  const graded = await gradedFor('lorcana', cards, req)

  // Same rule every other price display uses (lib/pricing.ts), so this can never disagree with
  // the Cardex or Personalized Collections.
  const results: Record<string, number> = {}
  const sources: Record<string, GradedSource> = {}
  for (const card of cards) {
    const raw = card.apiId ? byId.get(card.apiId) : undefined
    if (!raw) continue
    const cat = withGraded(raw, graded)
    const choice = { isFoil: card.isFoil, edition: card.edition, finish: card.finish, grading: gradingOf(card), condition: card.condition }
    const price = copyPrice('lorcana', cat, choice)
    if (price > 0) results[card.id] = price
    noteGradedSource(sources, card.id, 'lorcana', cat, choice, graded)
  }

  return priceReply(req, body, results, sources)
}
