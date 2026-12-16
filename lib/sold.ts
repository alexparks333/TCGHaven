import type { SoldCard, SoldVia } from './types'

// The Sold page's money rules (2026-12-16, the Owner's Sold page rework) — shared by the Sold page and
// the sell flow (InventoryPage), so a sale's numbers read the same everywhere.
//
//  · sold for  = soldPrice — what the buyer paid for the lot (`quantity` cards)
//  · kept      = sold for − fees (fees + shipping, optional; sales before 2026-12-16 have none)
//  · cost      = purchasePrice × quantity — only when a purchase price was entered; a card with
//                no price paid has an UNKNOWN cost, never $0 (it used to count as pure profit, so
//                22 Riftbound cards with no price showed $1,738.78 "P&L" — all of it)
//  · profit    = kept − cost, or null when the cost is unknown

export const SOLD_VIA: { id: SoldVia; label: string }[] = [
  { id: 'ebay', label: 'eBay' },
  { id: 'tcgplayer', label: 'TCGplayer' },
  { id: 'local', label: 'Local / card show' },
  { id: 'trade', label: 'Trade' },
  { id: 'other', label: 'Other' },
]
export const soldViaLabel = (v?: SoldVia) => SOLD_VIA.find((o) => o.id === v)?.label ?? ''

export interface SaleMoney {
  soldFor: number
  fees: number
  kept: number
  cost: number | null
  profit: number | null
}

export function saleMoney(c: Pick<SoldCard, 'soldPrice' | 'fees' | 'purchasePrice' | 'quantity'>): SaleMoney {
  const soldFor = c.soldPrice || 0
  const fees = c.fees && c.fees > 0 ? c.fees : 0
  const kept = soldFor - fees
  const cost = c.purchasePrice > 0 ? c.purchasePrice * (c.quantity || 1) : null
  return { soldFor, fees, kept, cost, profit: cost === null ? null : kept - cost }
}

/** A "YYYY-MM-DD" as that day in the viewer's own time zone. `new Date('2026-12-16')` is midnight UTC —
 *  the evening before in the Americas, which dropped a day's sales from "Today" / "This Week". */
export function localDay(ymd: string): Date {
  const [y, m, d] = String(ymd).split('-').map(Number)
  return y && m && d ? new Date(y, m - 1, d) : new Date(ymd)
}

export type TimeFilter = 'today' | 'week' | 'month' | 'year' | 'all'

export function startOf(filter: TimeFilter, now = new Date()): Date | null {
  if (filter === 'today') return new Date(now.getFullYear(), now.getMonth(), now.getDate())
  if (filter === 'week') return new Date(now.getFullYear(), now.getMonth(), now.getDate() - now.getDay())
  if (filter === 'month') return new Date(now.getFullYear(), now.getMonth(), 1)
  if (filter === 'year') return new Date(now.getFullYear(), 0, 1)
  return null
}

export interface SoldTotals {
  soldFor: number
  fees: number
  kept: number
  cards: number
  /** profit over the sales with a known cost */
  profit: number
  /** cards sold with no purchase price — left out of `profit` */
  unknownCostCards: number
}

export function soldTotals(list: SoldCard[]): SoldTotals {
  const t: SoldTotals = { soldFor: 0, fees: 0, kept: 0, cards: 0, profit: 0, unknownCostCards: 0 }
  for (const c of list) {
    const m = saleMoney(c)
    t.soldFor += m.soldFor
    t.fees += m.fees
    t.kept += m.kept
    t.cards += c.quantity || 1
    if (m.profit === null) t.unknownCostCards += c.quantity || 1
    else t.profit += m.profit
  }
  return t
}

/** Money kept per month, oldest first, every month from the first sale to now (empty months as 0) —
 *  at most the last `max` months */
export function monthlyKept(list: SoldCard[], max = 12, now = new Date()): { key: string; label: string; kept: number; profit: number; cards: number }[] {
  if (!list.length) return []
  const byMonth = new Map<string, { kept: number; profit: number; cards: number }>()
  let first = now
  for (const c of list) {
    const d = localDay(c.soldDate)
    if (d < first) first = d
    const k = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
    const m = byMonth.get(k) ?? { kept: 0, profit: 0, cards: 0 }
    const money = saleMoney(c)
    m.kept += money.kept
    m.profit += money.profit ?? 0
    m.cards += c.quantity || 1
    byMonth.set(k, m)
  }
  const out = []
  const cur = new Date(now.getFullYear(), now.getMonth(), 1)
  const start = new Date(first.getFullYear(), first.getMonth(), 1)
  while (cur >= start && out.length < max) {
    const k = `${cur.getFullYear()}-${String(cur.getMonth() + 1).padStart(2, '0')}`
    const m = byMonth.get(k) ?? { kept: 0, profit: 0, cards: 0 }
    out.push({ key: k, label: cur.toLocaleDateString(undefined, { month: 'short' }), ...m })
    cur.setMonth(cur.getMonth() - 1)
  }
  out.reverse()
  // The year on the first month shown and on each January ("Sep '26 … Jan '27")
  out.forEach((o, i) => { if (i === 0 || o.key.endsWith('-01')) o.label += ` '${o.key.slice(2, 4)}` })
  return out
}
