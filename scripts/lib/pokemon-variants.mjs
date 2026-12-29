// Pokémon printings: edition (Unlimited / Shadowless / 1st Edition) × finish (Normal / Holo /
// Reverse Holo). TCGplayer prices each of these separately ("1st Edition Holofoil", "Unlimited",
// "Reverse Holofoil", ...), so a catalog card carries every one it has in `variantPrices`, keyed
// `${edition}:${finish}` — e.g. Jungle Snorlax:
//   { 'unlimited:holofoil': 164.03, '1st:holofoil': 445.14 }
//
// Before this, the sync only understood "Normal"/"Holofoil"/"Reverse Holofoil" and let whichever
// edition row came first fill the regular price — every WotC-era card (Jungle, Fossil, Team
// Rocket, Gym, Neo, Base Set Shadowless …) showed its 1st Edition price as the card's price.
//
// Plain .mjs (like price-history.mjs) so the sync script and the Next.js app share one copy:
// scripts/lib/catalog-sync.mjs builds the prices, lib/pricing.ts reads them.

import { tcgRowPrice, tcgRowDistrusted } from './tcgplayer-price.mjs'

const EARLY_PRINT_FLOOR = 0.75, EARLY_PRINT_GAP = 5   // entryVariantPrices

/** On a card built today whose only price was distrusted (legacyFields) — see keepLastPrices */
export const DISTRUSTED_PRICE = Symbol.for('tcghaven.distrustedPrice')

// also the default-edition order. 'limited' is Yu-Gi-Oh!'s Limited Edition (yugioh-tcgplayer.mjs)
export const EDITIONS = ['unlimited', 'shadowless', '1st', 'limited']
// rainbow / cold: Flesh and Blood (cold: Lorcana's Cold Foil too); foil: Magic / Riftbound; etched: Magic
export const FINISHES = ['normal', 'foil', 'holofoil', 'reverse', 'rainbow', 'cold', 'etched']

export const EDITION_LABELS = { unlimited: 'Unlimited', shadowless: 'Shadowless', '1st': '1st Edition', limited: 'Limited Edition' }
export const FINISH_LABELS = { normal: 'Normal', foil: 'Foil', holofoil: 'Holo', reverse: 'Reverse Holo', rainbow: 'Rainbow Foil', cold: 'Cold Foil', etched: 'Foil Etched' }

/** A finish's name in one game: Magic's plain copy is "Nonfoil", Lorcana's holofoil is "Holofoil";
 *  a Magic special foil's own name ("Surge Foil") when the card has one (`foilLabel`) */
export function finishLabel(game, finish, foilLabel) {
  if (finish === 'normal' && game === 'mtg') return 'Nonfoil'
  if (finish === 'holofoil' && game === 'lorcana') return 'Holofoil'
  if (finish === 'foil' && foilLabel && foilLabel !== 'Foil Etched') return foilLabel
  return FINISH_LABELS[finish] ?? finish
}

export function variantKey(edition, finish) {
  return `${edition}:${finish}`
}

// TCGplayer groups whose edition subtypes mean something other than their names. "Base Set
// (Shadowless)" holds both of Base Set's early print runs: its "1st Edition" rows are 1st Edition,
// and its "Unlimited" rows are the Shadowless print (Base Set Unlimited is its own group, "Base
// Set"). Keyed by exact TCGplayer group name, per language category.
export const EDITION_GROUPS = {
  'Base Set (Shadowless)': { setId: 'base1', unlimitedIs: 'shadowless' },
}

/**
 * TCGplayer subTypeName → { edition, finish }, or null for a row that isn't a priced printing.
 * Rows with no subtype at all ('') are kept as a weak "normal" — the old sync's behavior for
 * them — only used when nothing better prices that card.
 */
export function classifySubtype(subTypeName, { unlimitedIs = 'unlimited' } = {}) {
  const sub = String(subTypeName ?? '').trim()
  if (!sub) return { edition: 'unlimited', finish: 'normal', weak: true }
  const lower = sub.toLowerCase()
  let edition = 'unlimited'
  if (lower.startsWith('1st edition')) edition = '1st'
  else if (lower.startsWith('limited')) edition = 'limited'
  else if (lower.startsWith('unlimited')) edition = unlimitedIs
  const finish = lower.includes('reverse') ? 'reverse' : (lower.includes('holo') || lower.includes('foil')) ? 'holofoil' : 'normal'
  return { edition, finish, weak: false }
}

const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100

/**
 * Accumulator for one card's TCGplayer rows. `earlyPrintsWorthMore` (English Pokémon): a 1st Edition
 * or Shadowless price below the same card's Unlimited one is not believed — see entryVariantPrices. TCGplayer files variants under the card's own
 * number — "Charizard (Black Dot Error)" shares 004/102 with Charizard, as do stamped/staff/
 * prerelease copies. The plain-named product is the card itself: once it has set a price for a
 * printing, a "(...)" variant row never overwrites it.
 */
export function newPriceEntry({ earlyPrintsWorthMore = false } = {}) {
  return { market: {}, low: {}, plain: new Set(), exists: new Set(), distrusted: new Set(), weak: { market: 0, low: 0 }, earlyPrintsWorthMore }
}

// A bare number in brackets TCGplayer adds to tell same-named cards apart ("Pikachu (1)",
// "Drowzee (74a)") — not a variant; cleanEnName() (pokemon-tcgplayer.mjs) drops it from names
export const NUMBER_TAG = /\s*\(\d+[a-z]?\)/g

export function addPriceRow(entry, row, opts = {}) {
  const v = classifySubtype(row.subTypeName, opts)
  if (!v) return
  // Market, else the listings' middle only when the listings agree (tcgplayer-price.mjs)
  const price = tcgRowPrice(row)
  const low = parseFloat(row.lowPrice) || 0
  if (v.weak) {
    if (price > 0 && !entry.weak.market) entry.weak.market = price
    if (low > 0 && !entry.weak.low) entry.weak.low = low
    return
  }
  const key = variantKey(v.edition, v.finish)
  const isVariantProduct = /\(/.test(String(row.name ?? '').replace(NUMBER_TAG, ''))
  // A printing the card itself is sold in, priced or not (Base Set 1st Edition Mewtwo has a row but
  // no sales) — shown in Add Card as "no price" rather than hidden (unpricedOf)
  if (!isVariantProduct) entry.exists.add(key)
  // Listed, but its only price was a middle of listings far apart: on sale, unpriced today ("no
  // price") — and the card mustn't keep an old price made from those listings (keepLastPrices).
  // `ownProduct`: the card IS this product (a tcg- / jp- card), so a "(…)" in its name doesn't make
  // the row another product's.
  if ((!isVariantProduct || opts.ownProduct) && tcgRowDistrusted(row)) entry.distrusted.add(key)
  if (isVariantProduct && entry.plain.has(key)) return
  if (!isVariantProduct && price > 0) entry.plain.add(key)
  if (price > 0) entry.market[key] = price
  if (low > 0) entry.low[key] = low
}

/** Every priced printing, `${edition}:${finish}` → price. */
export function entryVariantPrices(entry) {
  const out = {}
  for (const [k, v] of Object.entries(entry.market)) if (v > 0) out[k] = round2(v)
  // English Pokémon's 1st Edition and Shadowless prints are never worth less than the same card's
  // Unlimited print. A price well under it (below 75%, and $5 or more less) is an old, thin sale
  // against today's market (2026-12-29: Base Set 1st Edition Charizard $500 against Unlimited
  // $1,047.87 — its cheapest listing was $100,000; Neo Discovery 1st Edition Espeon $175 vs $445.97;
  // Neo Destiny Dark Espeon $201.60 vs $534.87; Team Rocket Dark Charizard $265.83 vs $389.32). It's
  // left unpriced ("no price", unpricedOf) rather than shown. Cheap prints within a little of each
  // other (Gym Heroes Celadon City Gym $2.53 vs $2.62) are just noise and stay.
  if (entry.earlyPrintsWorthMore) {
    for (const f of FINISHES) {
      const unl = out[variantKey('unlimited', f)] ?? 0
      if (!(unl > 0)) continue
      for (const e of ['1st', 'shadowless']) {
        const k = variantKey(e, f)
        if (out[k] > 0 && out[k] < unl * EARLY_PRINT_FLOOR && unl - out[k] >= EARLY_PRINT_GAP) { delete out[k]; entry.distrusted?.add(k) }
      }
    }
  }
  if (!Object.keys(out).length && entry.weak.market > 0) out[variantKey('unlimited', 'normal')] = round2(entry.weak.market)
  return out
}

/**
 * The printings a card is sold in that have no market price yet, sorted — stored on the catalog card
 * as `unpricedPrintings` (only when there are some) so Add Card can offer them as "no price" instead
 * of hiding them (2026-12-16: LOB 1st Edition Blue-Eyes, Base Set 1st Edition Mewtwo couldn't be
 * logged). Never a price: a copy of one is worth $0 until TCGplayer has a sale.
 * @param {Iterable<string>} keys every printing the card's own rows list
 * @param {Record<string, number> | undefined} vp its priced printings
 * @returns {string[]}
 */
export function unpricedOf(keys, vp) {
  return [...new Set(keys)].filter((k) => !((vp?.[k] ?? 0) > 0)).sort()
}

/** `{ unpricedPrintings }` when there are any, else nothing — spread into a catalog card */
export function unpricedField(keys, vp) {
  const u = unpricedOf(keys, vp)
  return u.length ? { unpricedPrintings: u } : {}
}

/** Is this printing on offer: priced, or listed as sold-but-unpriced */
const offered = (vp, unpriced, key) => (vp?.[key] ?? 0) > 0 || (unpriced?.includes(key) ?? false)

/**
 * Editions with a price — or, given the card's `unpricedPrintings`, every edition it's sold in.
 * @param {Record<string, number> | undefined} vp @param {string[]} [unpriced] @returns {string[]}
 */
export function editionsOf(vp, unpriced) {
  if (!vp) return []
  return EDITIONS.filter((e) => FINISHES.some((f) => offered(vp, unpriced, variantKey(e, f))))
}

/** @param {Record<string, number> | undefined} vp @param {string} edition @param {string[]} [unpriced] @returns {string[]} */
export function finishesOf(vp, edition, unpriced) {
  if (!vp) return []
  return FINISHES.filter((f) => offered(vp, unpriced, variantKey(edition, f)))
}

/**
 * Unlimited when it's priced (what most copies are), else the first edition that is.
 * @param {Record<string, number> | undefined} vp @returns {string}
 */
export function defaultEdition(vp) {
  return editionsOf(vp)[0] ?? 'unlimited'
}

/**
 * The finish a plain / foil copy most likely is, among those priced for `edition`.
 * @param {Record<string, number> | undefined} vp @param {string} edition @param {boolean} [isFoil]
 * @returns {string}
 */
export function defaultFinish(vp, edition, isFoil = false) {
  // A foil copy: the game's usual foil first (Lorcana's Cold Foil before its rarer Holofoil, Magic's
  // Foil before Foil Etched) — the one its classic foil price is
  const order = isFoil ? ['foil', 'rainbow', 'cold', 'holofoil', 'etched', 'reverse', 'normal'] : ['normal', 'holofoil', 'foil', 'rainbow', 'cold', 'etched', 'reverse']
  const have = finishesOf(vp, edition)
  return order.find((f) => have.includes(f)) ?? (isFoil ? 'holofoil' : 'normal')
}

/**
 * Price of one printing; 0 if TCGplayer has no market price for it.
 * @param {Record<string, number> | undefined} vp
 * @param {{ edition?: string, finish?: string, isFoil?: boolean }} [choice]
 * @returns {number}
 */
export function variantPrice(vp, { edition, finish, isFoil = false } = {}) {
  if (!vp) return 0
  const e = edition || defaultEdition(vp)
  const f = finish || defaultFinish(vp, e, isFoil)
  return vp[variantKey(e, f)] ?? 0
}

/**
 * The catalog's classic price fields, for the default edition — what every card without a chosen
 * edition/finish is priced by (all inventory added before editions existed). Same shape as the
 * pre-edition sync: regular = normal, else holo; foil = holo, else reverse.
 */
export function legacyFields(entry) {
  const vp = entryVariantPrices(entry)
  const e = defaultEdition(vp)
  const m = (f) => entry.market[variantKey(e, f)] ?? 0
  const l = (f) => entry.low[variantKey(e, f)] ?? 0
  const weakM = Object.keys(entry.market).length ? 0 : entry.weak.market
  const weakL = Object.keys(entry.low).length ? 0 : entry.weak.low
  // One finish per slot, and both its prices from it (never market from Normal and low from Holo):
  // the first with a market price, else the first with a low one
  const pick = (finishes) => finishes.find((f) => m(f) > 0) ?? finishes.find((f) => l(f) > 0)
  const regular = pick(['normal', 'holofoil'])
  const foil = pick(['holofoil', 'reverse'])
  return {
    variantPrices: vp,
    ...unpricedField([...entry.exists, ...(entry.distrusted ?? [])], vp),
    // Nothing priced, and a distrusted middle is why: keepLastPrices mustn't bring the old one back.
    // A symbol key — carried through spreads to the sync's keepLastPrices, never written to Firestore.
    ...(!Object.keys(vp).length && entry.distrusted?.size && { [DISTRUSTED_PRICE]: true }),
    marketPrice: round2(regular ? m(regular) : weakM),
    marketPriceFoil: round2(foil ? m(foil) : 0),
    lowPriceNM: round2(regular ? l(regular) : weakL),
    lowPriceNMFoil: round2(foil ? l(foil) : 0),
  }
}

/**
 * The "no price → keep the last" rule for cards rebuilt from TCGplayer each sync (tcg- / jp-):
 * a card with no price at all today keeps `old`'s prices (`old`: the card as the catalog has it
 * now; none = a new card, nothing to keep).
 */
export function keepLastPrices(fresh, old) {
  if (!old || fresh.marketPrice > 0 || fresh.marketPriceFoil > 0 || Object.keys(fresh.variantPrices ?? {}).length) return fresh
  // Today's only price was a middle of listings far apart (e.g. $90 and $69,420 — tcgplayer-price.mjs):
  // the card IS unpriced, so yesterday's price, made from those same listings, doesn't stay. (A
  // product with no rows, or rows with nothing in them, still keeps its last price.)
  if (fresh[DISTRUSTED_PRICE]) return fresh
  const out = { ...fresh }
  for (const k of ['variantPrices', 'marketPrice', 'marketPriceFoil', 'lowPriceNM', 'lowPriceNMFoil']) if (old[k] !== undefined) out[k] = old[k]
  return out
}

/**
 * Whether price history must keep this card's full printing prices: only when the classic
 * [regular, foil] pair can't express a printing someone might own — another edition exists, or a
 * reverse holo sits alongside a holo (the foil slot only has room for one of them). Keeps the
 * shared history docs small (the vast majority of cards need nothing extra).
 */
export function historyNeedsVariants(vp) {
  if (!vp) return false
  if (editionsOf(vp).some((e) => e !== 'unlimited')) return true
  const has = (f) => (vp[variantKey('unlimited', f)] ?? 0) > 0
  // Magic's Foil Etched; Lorcana's Holofoil beside its Cold Foil — the foil slot holds only one
  return (has('holofoil') && has('reverse')) || has('etched') || (has('holofoil') && has('cold'))
}
