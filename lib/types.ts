export type Game = 'pokemon' | 'lorcana' | 'riftbound' | 'onepiece' | 'mtg' | 'yugioh'
  | 'swu' | 'gundam' | 'fab' | 'digimon' | 'palworld' | 'cyberpunk'   // TCGplayer-sourced (scripts/lib/tcgplayer-games.mjs)
  | 'mlp'   // Kayou My Little Pony — from Kayou's site (scripts/lib/kayou-mlp.mjs), served like the TCGplayer-sourced games

/** Every game, in the app's usual order — the one list to use (it was typed out in ~16 files). Adding a
 *  game: add it to `Game` above and here; the line below fails to compile until both match. */
export const ALL_GAMES = ['pokemon', 'lorcana', 'riftbound', 'onepiece', 'mtg', 'yugioh', 'swu', 'gundam', 'fab', 'digimon', 'palworld', 'cyberpunk', 'mlp'] as const satisfies readonly Game[]
export const _allGamesListed: Exclude<Game, (typeof ALL_GAMES)[number]> extends never ? true : never = true

export type Condition = 'mint' | 'near_mint' | 'lightly_played' | 'moderately_played' | 'heavily_played'

export interface Card {
  id: string
  game: Game
  name: string
  set: string
  setCode: string
  number: string
  condition: Condition
  quantity: number
  purchasePrice: number
  purchaseDate: string
  isFoil: boolean
  imageUrl?: string
  apiId?: string
  currentPrice?: number
  priceUpdatedAt?: string
  createdAt?: string
  priceAtEntry?: number   // market price snapshotted when card was first added
  // Sent to Grade (Edit card, 2026-12-29): what grading cost for the whole lot (USD, added to what was
  // invested — lib/entryBaseline.ts) and the local day it was graded. A card added as a slab has neither.
  gradingFee?: number
  gradedOn?: string       // YYYY-MM-DD
  gradingCompany?: string // e.g. "PSA", "CGC", "BGS", "SGC"
  grade?: string          // e.g. "10", "9.5", "Authentic"
  certNumber?: string     // the slab's certification number ("Slab ID") — looks the slab up on the grader's site
  gradeTier?: 'pristine' | 'black'  // which label a 10 carries — BGS Pristine / Black Label; CGC, SGC, TAG Pristine (lib/grading.ts)
  subgrades?: { centering?: string; corners?: string; edges?: string; surface?: string } // BGS, printed on its label
  group?: string          // user-defined group label, e.g. "Alex & Brother's Cards"
  priceLocked?: boolean   // retired (2026-10-26): every card is priced from the shared catalog;
                          // old cards may still carry it, nothing reads it
  rarity?: string         // from the catalog at add time; Pokemon catalog cards don't carry one
  nexus?: boolean         // Riftbound only — user-flagged Nexus Night promo-foil variant
  // Pokémon printing (scripts/lib/pokemon-variants.mjs). Absent on cards added before editions
  // existed — those are priced by the catalog's default printing, exactly as before.
  edition?: Edition       // 'unlimited' | 'shadowless' | '1st'
  finish?: Finish         // 'normal' | 'holofoil' | 'reverse'
  language?: Language     // Pokémon only — absent = English; 'ja' = from the Japanese catalog
}

// Which catalog a card lives in. Japanese Pokémon is its own catalog (catalog/pokemon-jp, built
// from TCGplayer's Japanese category — different sets, numbers, names and prices from English),
// but its cards are still `game: 'pokemon'` in a user's inventory, with `language: 'ja'`.
export type CatalogKey = Game | 'pokemon-jp'

export function catalogKeyFor(game: Game, language?: Language | string): CatalogKey {
  return game === 'pokemon' && language === 'ja' ? 'pokemon-jp' : game
}

export type Edition = 'unlimited' | 'shadowless' | '1st' | 'limited'   // 'limited': Yu-Gi-Oh!'s Limited Edition
export type Finish = 'normal' | 'holofoil' | 'reverse' | 'rainbow' | 'cold' | 'foil' | 'etched'   // rainbow / cold: Flesh and Blood (cold: Lorcana too); foil: Magic / Riftbound; etched: Magic
export type Language = 'en' | 'ja'

export interface SoldCard extends Card {
  soldDate: string    // YYYY-MM-DD
  soldPrice: number   // total amount received for this lot (USD) — `quantity` is how many were sold
  soldAt: string      // ISO timestamp of the sale
  // Optional, since 2026-12-16 (lib/sold.ts) — sales logged before have none
  soldVia?: SoldVia   // where it sold
  soldNote?: string
}

export type SoldVia = 'ebay' | 'tcgplayer' | 'local' | 'trade' | 'other'

export interface PricePoint {
  date: string
  price: number
}

export interface PriceHistory {
  cardId: string
  points: PricePoint[]
}

export const CONDITION_LABELS: Record<Condition, string> = {
  mint: 'Mint',
  near_mint: 'Near Mint',
  lightly_played: 'Lightly Played',
  moderately_played: 'Moderately Played',
  heavily_played: 'Heavily Played',
}

// What to show in a "Condition" column: a graded card shows its slab ("PSA 9") instead of a raw
// condition, since the grade is what actually describes it.
export function conditionLabel(card: { condition: Condition; gradingCompany?: string; grade?: string; gradeTier?: 'pristine' | 'black' | null }): string {
  if (card.gradingCompany) {
    // "BGS Black Label 10", "CGC Pristine 10" (a BGS 10 is always Pristine, so it isn't repeated)
    const tier = card.gradeTier === 'black' ? ' Black Label'
      : card.gradeTier === 'pristine' && card.gradingCompany.toUpperCase() !== 'BGS' ? ' Pristine' : ''
    return `${card.gradingCompany}${tier}${card.grade ? ` ${card.grade}` : ''}`
  }
  return CONDITION_LABELS[card.condition]
}

export const GAME_LABELS: Record<Game, string> = {
  pokemon: 'Pokémon',
  lorcana: 'Lorcana',
  riftbound: 'Riftbound',
  onepiece: 'One Piece',
  mtg: 'Magic: The Gathering',
  yugioh: 'Yu-Gi-Oh!',
  swu: 'Star Wars: Unlimited',
  gundam: 'Gundam',
  fab: 'Flesh and Blood',
  digimon: 'Digimon',
  palworld: 'Palworld',
  cyberpunk: 'Cyberpunk',
  mlp: 'My Little Pony',
}

export const GAME_COLORS: Record<Game, string> = {
  // Muted, earthy takes on each game's brand color so nothing clashes with the parchment theme
  pokemon: '#B8860B',
  lorcana: '#6e4f6a',
  riftbound: '#b5532f',
  onepiece: '#566a5e',
  mtg: '#a8642e',
  yugioh: '#5b4a8a',
  swu: '#2f4f6f',
  gundam: '#b0283c',
  fab: '#7a5a2b',
  digimon: '#e07b1a',
  palworld: '#2a9d8f',
  cyberpunk: '#b03a7a',
  mlp: '#a0628f',
}

/** Games whose cards come in priced printings — an edition and/or finish of the one card, picked
 *  with chips in Add Card (scripts/lib/pokemon-variants.mjs `variantPrices`; lib/printings.ts
 *  printingsOf): Pokémon (Unlimited / Shadowless / 1st Edition × Normal / Holo / Reverse Holo),
 *  Yu-Gi-Oh! (1st Edition / Unlimited / Limited), Flesh and Blood (1st Edition / Unlimited × Normal /
 *  Rainbow / Cold Foil), and since 2026-12-16 Magic (Nonfoil / Foil / Foil Etched), Lorcana (Normal /
 *  Cold Foil / Holofoil) and Riftbound (Normal / Foil) — which used to be a separate "✦ Foil" search
 *  row. A copy saved without a printing is priced by the classic regular / foil pair, as always. */
export const PRINTING_GAMES: readonly Game[] = ['pokemon', 'yugioh', 'fab', 'mtg', 'lorcana', 'riftbound']
export const hasPrintings = (game: Game): boolean => PRINTING_GAMES.includes(game)

/** Games served by the shared catalog engine: set list in catalog_meta/{game}, one catalog card per
 *  printing, prices on the catalog card. The six come from TCGplayer (scripts/lib/tcgplayer-games.mjs);
 *  `mlp` (Kayou My Little Pony) is built from Kayou's site the same shape (scripts/lib/kayou-mlp.mjs). */
export const TCGPLAYER_SOURCED_GAMES = ['swu', 'gundam', 'fab', 'digimon', 'palworld', 'cyberpunk', 'mlp'] as const
export type TcgplayerSourcedGame = typeof TCGPLAYER_SOURCED_GAMES[number]
export const isTcgplayerSourced = (game: string): game is TcgplayerSourcedGame =>
  (TCGPLAYER_SOURCED_GAMES as readonly string[]).includes(game)

// A raw copy's share of the Near Mint price (TCGplayer's market price is the Near Mint one, and
// tcgcsv has no per-condition prices) — lib/pricing.ts conditionPrice(). A slab's grade is its
// condition, so slabs never use these. Mint is priced as Near Mint.
export const CONDITION_MULTIPLIER: Record<Condition, number> = {
  mint: 1.0,
  near_mint: 1.0,
  lightly_played: 0.9,
  moderately_played: 0.65,
  heavily_played: 0.45,
}

// Short names for a condition (the Cardex zoom's "Raw · LP")
export const CONDITION_SHORT: Record<Condition, string> = {
  mint: 'M', near_mint: 'NM', lightly_played: 'LP', moderately_played: 'MP', heavily_played: 'HP',
}
