import { conditionPrice } from './pricing'
import type { Card } from './types'
import type { PriceBaseline } from './store'
import type { GradedSource } from './api/gradedPrices'

// ── How TCG Haven counts a card's money (2026-12-29, the Owner) ─────────────────────────────────────
// One rule, everywhere a gain is shown (Portfolio's Since Entry P&L and Top Performers, the card page,
// Inventory, the Gains & Losses chart, Analytics, sales):
//
//   invested (money actually spent) = what was paid × quantity + grading fees
//   gain basis (what a gain is measured from) = what was paid — or, when nothing was paid (a pull, a
//       gift, a trade), the card's price the day it was added, so it starts at $0 — plus grading fees
//   gain = what it's worth now − its gain basis
//
// Sending a card to grade (Edit card → Sent to Grade) adds the fee to both and switches the card to
// its graded price: bought $60, worth $90 raw, graded for $25 into a $150 PSA 10 → invested $85, gain $65.

type MoneyFields = Pick<Card, 'id' | 'purchasePrice' | 'priceAtEntry' | 'condition' | 'gradingCompany' | 'gradedOn' | 'gradingFee' | 'quantity'>

/** Grading fees paid for the whole lot */
export const gradingFeeOf = (c: Pick<Card, 'gradingFee'>) => (c.gradingFee && c.gradingFee > 0 ? c.gradingFee : 0)

/** Money actually spent on `qty` copies of a lot (default: the whole lot) — what was paid plus their
 *  share of the grading fees. A pull or gift with nothing paid is $0. Total Invested, the Sold page. */
export function invested(c: Pick<Card, 'purchasePrice' | 'quantity' | 'gradingFee'>, qty = c.quantity || 1): number {
  const lot = Math.max(1, c.quantity || 1)
  return (c.purchasePrice > 0 ? c.purchasePrice * qty : 0) + gradingFeeOf(c) * (qty / lot)
}

/** One copy's gain basis (see above). Null = not known: no gain is shown rather than a fake one. */
export function gainBasis(card: MoneyFields, baselines: Record<string, PriceBaseline>, graded: Record<string, GradedSource>): number | null {
  const fee = gradingFeeOf(card) / Math.max(1, card.quantity || 1)
  if (card.purchasePrice > 0) return card.purchasePrice + fee
  const entry = entryBaseline(card, baselines, graded)
  return entry == null ? null : entry + fee
}

/** A copy's price the day it was added — the gain basis of a card nothing was paid for, and the daily
 *  snapshots' "e" (lib/valueHistory.ts). Null = not known.
 *  - A card graded after it was added (Sent to Grade — `gradedOn`): its RAW price that day, discounted
 *    for its condition — the grading jump is a real gain, not part of the starting price.
 *  - A slab added as a slab and valued at PriceCharting's graded price: its graded price on the day it
 *    was logged (baselines.first, lib/api/priceHistory.ts loadBaselines), else what was paid if anything
 *    was entered. Its saved priceAtEntry is TCGplayer's ungraded price, and an empty purchase price is
 *    $0 — measured from either, the whole slab looked like gain (2026-11-20).
 *  - Anything else: the market price saved when it was added (discounted for its condition), else
 *    the earliest shared-history price, else what was paid. */
export function entryBaseline(
  card: Pick<Card, 'id' | 'purchasePrice' | 'priceAtEntry' | 'condition' | 'gradingCompany' | 'gradedOn'>,
  baselines: Record<string, PriceBaseline>,
  graded: Record<string, GradedSource>,
): number | null {
  if (card.gradedOn) return card.priceAtEntry != null ? conditionPrice(card.priceAtEntry, { condition: card.condition }) : (card.purchasePrice > 0 ? card.purchasePrice : null)
  if (graded[card.id]) return baselines[card.id]?.first ?? (card.purchasePrice > 0 ? card.purchasePrice : null)
  if (card.priceAtEntry != null) return conditionPrice(card.priceAtEntry, card)
  return baselines[card.id]?.first ?? card.purchasePrice
}
