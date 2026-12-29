// A TCGplayer price row's price — the one rule every sync reads a row with (2026-12-29).
//
// TCGplayer (through tcgcsv) gives each printing a `marketPrice` (what copies recently sold for) and
// the listings' `lowPrice` / `midPrice` / `highPrice`. The market price is the price of record.
// When there's no market price (nothing has sold), the middle of the listings stands in — but only
// when the listings roughly agree. One troll listing makes the middle meaningless: a Japanese Cosmog
// promo listed at $90 and at $69,420.67 had a "price" of $34,755.34; Regigigas EX (BW3) listed at
// $4.99 and $10,009.50 showed $5,007.25; a League Buddy-Buddy Poffin, $85,007.35. The low listing is
// never the price itself — it's any condition, damaged included (lib/pricing.ts) — it only checks the
// middle here. A row whose middle doesn't hold is unpriced: Add Card shows that printing as "no
// price", and a card with nothing priced is stagnant ('unsold'), so PriceCharting's ungraded price or
// staff can price it (scripts/lib/stagnant.mjs).
//
// Measured on 2026-12-29's lists: of the rows priced from the middle, 22 English Pokémon and 91
// Japanese lose it (every one of the absurd ones); none in Riftbound. Tests: npm run test:prices.

const num = (v) => {
  const n = typeof v === 'number' ? v : parseFloat(v)
  return Number.isFinite(n) && n > 0 ? n : 0
}

/** The middle of the listings is a fair stand-in: within 3× of the lowest listing, or within $5 of
 *  it (cheap cards — $0.25 and $0.90 listings are fine). No lowest listing to check against: kept, as
 *  before. */
export function midAgrees(low, mid) {
  const l = num(low), m = num(mid)
  if (!(m > 0)) return false
  if (!(l > 0)) return true
  return m <= l * 3 || m - l <= 5
}

/** A tcgcsv row's price: the market price, else the middle of the listings when they agree, else 0.
 *  Accepts both tcgcsv's names (marketPrice / midPrice / lowPrice) and the backup APIs' (market /
 *  mid / low). */
export function tcgRowPrice(row) {
  if (!row || typeof row !== 'object') return 0
  const market = num(row.marketPrice ?? row.market)
  if (market > 0) return market
  const mid = num(row.midPrice ?? row.mid)
  return midAgrees(row.lowPrice ?? row.low, mid) ? mid : 0
}

/** The row had listings but no price we trust (no sales, listings far apart) — so the printing is
 *  on sale but unpriced today, and the card must not keep an old price made from the same listings */
export function tcgRowDistrusted(row) {
  if (!row || typeof row !== 'object') return false
  return !(num(row.marketPrice ?? row.market) > 0) && num(row.midPrice ?? row.mid) > 0 && tcgRowPrice(row) === 0
}
