import { hasPrintings, type Game } from './types'
import { riftboundVariantFlags } from './utils'
import { variantKey, EDITION_LABELS } from '@/scripts/lib/pokemon-variants.mjs'

// The printings Add Card offers a card in, as chips with a price on each (2026-12-16). One rule for
// every printing game (lib/types.ts PRINTING_GAMES), so search, the scanner and Add Card agree:
//
//  · Pokémon, Yu-Gi-Oh!, Flesh and Blood — the catalog card's own `variantPrices` (edition × finish)
//    plus `unpricedPrintings` (sold, never priced: shown as "no price", not hidden).
//  · Magic, Lorcana, Riftbound — a finish chip instead of the separate "✦ Foil" search row they had.
//    Most cards don't store per-printing prices: the chips come from the classic pair (marketPrice =
//    Normal, marketPriceFoil = Foil / Cold Foil). Only cards the pair can't describe store
//    `variantPrices` (scripts/lib/mtg-printings.mjs: Magic's Foil Etched and shared-number special
//    foils; the Lorcana sync: the Holofoil printing beside Cold Foil).
//
// A card sold in a single finish gets no chips (null) — its search row says what it is, as before.

export interface CardPrintings {
  variantPrices: Record<string, number>
  /** printings sold but without a market price yet */
  unpricedPrintings?: string[]
  /** a Magic special foil's own name ("Surge Foil"), for its Foil chip */
  foilLabel?: string
  /** printings TCGplayer prices that the card was never made in (ghostPrintings) — not offered,
   *  kept here only so a copy already saved on one still shows it when edited */
  hiddenPrintings?: Record<string, number>
}

interface PrintingSource {
  rarity?: string
  publicCode?: string
  marketPrice?: number
  marketPriceFoil?: number
  variantPrices?: Record<string, number>
  unpricedPrintings?: string[]
  foilLabel?: string
}

/** Lorcana rarities only ever printed foil — no Normal / Cold Foil choice (Iconic added 2026-12-16) */
export const LORCANA_FOIL_ONLY_RARITIES = new Set(['Epic', 'Enchanted', 'Iconic', 'Mythic', 'Special'])

const priced = (n?: number) => (n ?? 0) > 0

/** Pokémon rarities only ever printed holo (2026-12-29 scan of the catalog) */
const POKEMON_HOLO_ONLY = /^(Rare Holo|Rare Holo (EX|ex|GX|V|VMAX|VSTAR|LV\.X|Star)|Holo Rare V(MAX|STAR)?|Rare Ultra|Ultra Rare|Double Rare|Illustration Rare|Special Illustration Rare|Rare Secret|Rare Rainbow|Rare Shiny( GX)?|Shiny Rare|Shiny Ultra Rare|Trainer Gallery Rare Holo|Hyper Rare|Mega Hyper Rare|ACE SPEC Rare|Radiant Rare|Rare Prism Star|Rare BREAK|Rare Prime|LEGEND|Rare Shining|Rare ACE|Amazing Rare)$/

/** Printings TCGplayer lists that the card was never made in. Pokémon: a holo-only card (Rare
 *  Holo, ex …) priced as Normal *beside* its Holo price — holos sellers filed as "Normal" (65 cards
 *  on 2026-12-29, almost all FireRed & LeafGreen, Emerald, Deoxys and Team Rocket Returns: Normal
 *  $25.71 vs Holo $19.39 on Beedrill). A holo-only card priced *only* as Normal (metal / jumbo cards,
 *  "(Non-Holo)" products, Evolutions' secret rares) is left alone: that one price is the card's.
 *  Not offered in Add Card or the scanner; a copy already saved on one keeps it (and its price). */
export function ghostPrintings(game: Game, card: Pick<PrintingSource, 'rarity' | 'variantPrices'>): string[] {
  if (game !== 'pokemon' || !POKEMON_HOLO_ONLY.test(card.rarity ?? '')) return []
  const vp = card.variantPrices ?? {}
  const out: string[] = []
  for (const ed of ['unlimited', '1st', 'shadowless']) {
    if (priced(vp[`${ed}:normal`]) && priced(vp[`${ed}:holofoil`])) out.push(`${ed}:normal`)
  }
  return out
}

export function printingsOf(game: Game, card: PrintingSource): CardPrintings | null {
  if (!hasPrintings(game)) return null
  const stored = card.variantPrices && Object.keys(card.variantPrices).length ? card.variantPrices : null
  const unpriced = card.unpricedPrintings?.length ? card.unpricedPrintings : undefined
  const out = (vp: Record<string, number>, u?: string[]): CardPrintings => ({
    variantPrices: vp, ...(u?.length && { unpricedPrintings: u }), ...(card.foilLabel && { foilLabel: card.foilLabel }),
  })
  // (No priced printing at all — a backup-priced Pokémon card — keeps its classic price, no chips)
  if (game === 'pokemon' || game === 'yugioh' || game === 'fab') {
    if (!stored) return null
    const ghosts = ghostPrintings(game, card)
    if (!ghosts.length) return out(stored, unpriced)
    const vp = { ...stored }, hidden: Record<string, number> = {}
    for (const k of ghosts) { hidden[k] = vp[k]; delete vp[k] }
    return { ...out(vp, unpriced), hiddenPrintings: hidden }
  }

  // Magic / Lorcana / Riftbound: chips only when there's a real choice of finish
  const offered = (vp: Record<string, number>, u?: string[]) => Object.keys(vp).filter((k) => vp[k] > 0).length + (u?.length ?? 0)
  if (game === 'lorcana') {
    if (LORCANA_FOIL_ONLY_RARITIES.has(card.rarity ?? '') || (!priced(card.marketPrice) && priced(card.marketPriceFoil))) return null
    if (stored) return offered(stored, unpriced) > 1 ? out(stored, unpriced) : null
    // Every other Lorcana card is printed Normal and Cold Foil — a Cold Foil that hasn't sold yet is
    // still offered (it used to have no row at all)
    const vp: Record<string, number> = {}
    if (priced(card.marketPrice)) vp[variantKey('unlimited', 'normal')] = card.marketPrice!
    if (priced(card.marketPriceFoil)) vp[variantKey('unlimited', 'cold')] = card.marketPriceFoil!
    const u = ['normal', 'cold'].map((f) => variantKey('unlimited', f)).filter((k) => !(k in vp))
    return offered(vp, u) > 1 ? out(vp, u) : null
  }
  if (game === 'riftbound') {
    // Alt Art, Signature and Overnumbered are single-finish versions (their one price can sit in
    // either field); Rares and Epics are foil-only — only a card priced both ways has a choice
    const { isStar, isOvernumber, isAltArtShowcase } = riftboundVariantFlags(card.rarity ?? '', card.publicCode)
    if (isStar || isOvernumber || isAltArtShowcase) return null
  }
  if (stored) return offered(stored, unpriced) > 1 ? out(stored, unpriced) : null
  if (game === 'mtg' && card.foilLabel === 'Foil Etched') return null   // etched-only: one finish
  if (!priced(card.marketPrice) || !priced(card.marketPriceFoil)) return null
  return out({ [variantKey('unlimited', 'normal')]: card.marketPrice!, [variantKey('unlimited', 'foil')]: card.marketPriceFoil! })
}

/** Finish chips in each game's own order (Lorcana: Normal, Cold Foil, Holofoil) */
export function orderFinishes<T extends string>(game: Game, finishes: T[]): T[] {
  if (game !== 'lorcana') return finishes
  const rank: Record<string, number> = { normal: 0, cold: 1, holofoil: 2 }
  return [...finishes].sort((a, b) => (rank[a] ?? 9) - (rank[b] ?? 9))
}

/** An edition's name on a card: Flesh and Blood's first Welcome to Rathe print run is "Alpha" —
 *  TCGplayer files it as WTR's 1st Edition (there's no Alpha subtype or group) */
export function editionLabel(game: Game | string, edition: string, setName?: string): string {
  if (game === 'fab' && edition === '1st' && /^welcome to rathe$/i.test(String(setName ?? '').trim())) return 'Alpha (1st Ed)'
  return (EDITION_LABELS as Record<string, string>)[edition] ?? edition
}
