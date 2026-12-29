// Magic printings (2026-12-16, the Owner: "add the etched Magic stuff"). Scryfall gives every
// printing its own card, but one printing can come in up to three finishes — Nonfoil, Foil and
// Foil Etched — each with its own TCGplayer price (`usd`, `usd_foil`, `usd_etched`). The catalog
// keeps the classic pair (marketPrice = nonfoil, marketPriceFoil = foil, else etched — what every
// copy logged before this is priced by, unchanged) and, only where that pair can't say it, the
// printings Add Card offers as Finish chips — Pokémon's `variantPrices` scheme (pokemon-variants.mjs):
//
//   · a printing sold etched AND foil/nonfoil (285 at the time — STA, CMM, Commander decks…):
//     variantPrices { 'unlimited:normal', 'unlimited:foil', 'unlimited:etched' } — the etched price
//     was thrown away before (marketPriceFoil only had room for one)
//   · a special foil that shares its collector number with the nonfoil (Surge / Ripple / Rainbow /
//     Galaxy — ~1,290: Warhammer 40K, Final Fantasy Commander, Modern Horizons 3 Commander…):
//     TCGplayer sells the foil as its own product ("Brawn (Ripple Foil)"), so Scryfall has no foil
//     price and a foil copy was priced as the nonfoil ($0.76 instead of $2.87). Its price comes from
//     that TCGplayer product (tcgcsv category 1, matchSpecialFoils) into marketPriceFoil + a 'foil'
//     printing, and `foilLabel` names it ("Ripple Foil") wherever the finish is shown.
//   · an etched-only printing: `foilLabel: 'Foil Etched'`, and its TCGplayer id (Scryfall's
//     `tcgplayer_etched_id` — it has no `tcgplayer_id`) so graded prices can find it.
//
// Plain .mjs so the sync and its tests share it (npm run test:mtg-printings).

import { unpricedField } from './pokemon-variants.mjs'

const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100
const num = (v) => round2(parseFloat(v) || 0)

/** Scryfall promo_type → the label TCGplayer and collectors use for that special foil */
export const SPECIAL_FOILS = {
  surgefoil: 'Surge Foil',
  ripplefoil: 'Ripple Foil',
  rainbowfoil: 'Rainbow Foil',
  galaxyfoil: 'Galaxy Foil',
}

/** The special foil a shared-number printing is sold in, when Scryfall can't price it (else null) */
export function specialFoilOf(c) {
  const finishes = c.finishes ?? []
  if (!finishes.includes('foil') || num(c.prices?.usd_foil) > 0) return null
  const t = (c.promo_types ?? []).find((p) => SPECIAL_FOILS[p])
  return t ? SPECIAL_FOILS[t] : null
}

/**
 * A Scryfall card's printing fields for the catalog card (spread over the base card). `specialFoil`:
 * the TCGplayer price found for its shared-number special foil (matchSpecialFoils), if any.
 * @returns {{ marketPrice: number, marketPriceFoil: number, variantPrices?: Record<string, number>,
 *   unpricedPrintings?: string[], foilLabel?: string, tcgProductId?: number }}
 */
export function mtgPrintingFields(c, specialFoil) {
  const finishes = c.finishes ?? []
  const usd = num(c.prices?.usd), foil = num(c.prices?.usd_foil), etched = num(c.prices?.usd_etched)
  const out = { marketPrice: usd, marketPriceFoil: foil || etched }
  const tcg = Number(c.tcgplayer_id) > 0 ? Number(c.tcgplayer_id) : Number(c.tcgplayer_etched_id) > 0 ? Number(c.tcgplayer_etched_id) : 0
  if (tcg) out.tcgProductId = tcg

  const special = specialFoilOf(c)
  if (special) {
    out.foilLabel = special
    if (specialFoil?.price > 0) out.marketPriceFoil = round2(specialFoil.price)
    const vp = {}
    if (usd > 0) vp['unlimited:normal'] = usd
    if (out.marketPriceFoil > 0) vp['unlimited:foil'] = out.marketPriceFoil
    const listed = [finishes.includes('nonfoil') && 'unlimited:normal', 'unlimited:foil'].filter(Boolean)
    return { ...out, variantPrices: vp, ...unpricedField(listed, vp) }
  }

  if (finishes.includes('etched') && finishes.length === 1) return { ...out, foilLabel: 'Foil Etched' }
  if (finishes.includes('etched')) {
    const vp = {}
    if (usd > 0) vp['unlimited:normal'] = usd
    if (foil > 0) vp['unlimited:foil'] = foil
    if (etched > 0) vp['unlimited:etched'] = etched
    const listed = [finishes.includes('nonfoil') && 'unlimited:normal', finishes.includes('foil') && 'unlimited:foil', 'unlimited:etched'].filter(Boolean)
    return { ...out, variantPrices: vp, ...unpricedField(listed, vp) }
  }
  return out
}

/** "Brawn (Ripple Foil)" → its bracket tags, lower-case ("ripple foil") */
const tagsOf = (name) => [...String(name ?? '').matchAll(/\(([^)]+)\)/g)].map((m) => m[1].trim().toLowerCase())
const numKey = (n) => String(n ?? '').trim().toLowerCase().replace(/^0+(?=\d)/, '')
const nameKey = (s) => String(s ?? '').replace(/\s*\([^)]*\)/g, '').split(' // ')[0].trim().toLowerCase()

/**
 * TCGplayer's price for each shared-number special foil. `cards`: Scryfall cards (specialFoilOf
 * not null); `groups`: tcgcsv category 1 groups; `productsOf(groupId)`: async → that group's
 * products, each { name, number, foilPrice }. Groups are matched to a card's set by abbreviation
 * (TCGplayer's "M3C" = Scryfall's "m3c"); a product matches on collector number, name and the
 * special-foil tag. Returns Map(scryfall id → { price, productId }).
 */
export async function matchSpecialFoils(cards, groups, productsOf) {
  const out = new Map()
  const bySet = new Map()
  for (const c of cards) {
    const label = specialFoilOf(c)
    if (!label) continue
    if (!bySet.has(c.set)) bySet.set(c.set, [])
    bySet.get(c.set).push({ c, tag: label.toLowerCase() })
  }
  const groupsByAbbr = new Map()
  for (const g of groups) {
    const k = String(g.abbreviation ?? '').trim().toLowerCase()
    if (k) groupsByAbbr.set(k, [...(groupsByAbbr.get(k) ?? []), g])
  }
  for (const [set, list] of bySet) {
    const gs = groupsByAbbr.get(set) ?? []
    for (const g of gs) {
      const products = await productsOf(g.groupId)
      for (const { c, tag } of list) {
        if (out.has(c.id)) continue
        const hit = products.find((p) => numKey(p.number) === numKey(c.collector_number) && tagsOf(p.name).includes(tag) &&
          nameKey(p.name) === nameKey(c.name) && p.foilPrice > 0)
        if (hit) out.set(c.id, { price: hit.foilPrice, productId: hit.productId })
      }
    }
  }
  return out
}

// ── Foreign-language twins (2026-12-29) ─────────────────────────────────────────────────────────
// Scryfall's default_cards gives a printing in English where one exists, plus "foreign-only"
// printings — and it counts the Japanese-language copies of Japan Showcase / booster-fun treatments
// (Foundations' fracture-foil Doubling Season #438, Teenage Mutant Ninja Turtles, Aetherdrift, Edge
// of Eternities …) as their own printings under the SAME set and collector number as the English
// one. TCGplayer lists only the one product (its id is on the English card), so the Japanese twin
// sat in the catalog as a second, never-priced copy of the card — 80 of them on 2026-12-29. A
// non-English printing whose set and number an English printing already has isn't a card of its own.
/** Cards without the non-English printings an English printing shares a set + number with.
 *  `langOf(card)` → the card's Scryfall `lang` ('en', 'ja' …; missing = English). */
export function dropForeignTwins(cards, langOf = (c) => c.lang) {
  const isEn = (c) => (langOf(c) ?? 'en') === 'en'
  const english = new Set(cards.filter(isEn).map((c) => `${c.set}|${c.number}`))
  return cards.filter((c) => isEn(c) || !english.has(`${c.set}|${c.number}`))
}

