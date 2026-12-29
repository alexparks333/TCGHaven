import type { CatalogKey, Game, Language } from '../types'
import { catalogKeyFor, hasPrintings, isTcgplayerSourced } from '../types'
import { doc, getDoc } from 'firebase/firestore'
import { db } from '../firebase/config'
import { searchPokemonCards, getPokemonSets, getPokemonCardMarketPrice, isPokemonSetsCacheReliable } from './pokemon'
import { searchLorcanaCards, getLorcanaSets } from './lorcana'
import { searchRiftboundCards, getRiftboundSets } from './riftbound'
import { searchOnePieceCards, getOnePieceSets } from './onepiece'
import { searchMtgCards, getMtgSets, isMtgSetsCacheReliable } from './mtg'
import { searchYugiohCards, getYugiohSets, yugiohDisplayName } from './yugioh'
import { searchTcgplayerGameCards, getTcgplayerGameSets, tcgplayerGameDisplayName } from './tcgplayerGames'
import { loadSetRegistry } from './registry'
import { riftboundDisplayNumber, riftboundVariantFlags } from '../utils'
import { parseQuery, buildSearchIndex, type SearchableCard } from './cardSearch'
import { loadVisibleCatalog } from './catalog'
import { searchOptionsFor } from './searchTerms'
import { printingsOf, LORCANA_FOIL_ONLY_RARITIES } from '../printings'

export interface CardSearchResult {
  id: string
  name: string
  set: string
  setName: string
  number: string
  imageUrl: string
  marketPrice: number
  marketPriceFoil: number
  lowPriceNM?: number
  lowPriceNMFoil?: number
  isFoil: boolean
  game: Game
  rarity?: string
  // A printing game's printings (lib/printings.ts printingsOf) — Add Card's Edition/Finish chips
  variantPrices?: Record<string, number>
  unpricedPrintings?: string[]   // printings sold but never priced: chips that say "no price"
  foilLabel?: string             // a Magic special foil's name ("Surge Foil") for its Foil chip
  hiddenPrintings?: Record<string, number>  // printings never made (ghostPrintings) — only for editing a copy saved on one
  language?: Language   // 'ja' for a Japanese Pokémon card
}

export interface SetOption {
  code: string
  name: string
  releaseDate: string
  cardCount?: number
  symbolUrl?: string
  isCustom?: boolean
  series?: string // Pokemon only — powers the Cardex's automatic era-based set grouping
  setType?: string // MTG only — Scryfall's set_type; powers the Cardex's automatic set grouping
}

// ── Card Search ─────────────────────────────────────────────────────────────

// AddCardDialog's dropdown only ever shows a handful of rows at a time (max-h-80,
// overflow-y-auto) — a short query against a big catalog (MTG's ~100k printings, Pokemon's
// ~20k+ cards) could otherwise match thousands of cards, all fully JSON-serialized and shipped
// to the browser for a list nobody scrolls that far into. Each per-game search*Cards() already
// returns its matches best-first (cardSearch.ts's ranking), so slicing here after building the
// full result list keeps exactly the best matches.
const MAX_SEARCH_RESULTS = 40

export async function searchCards(game: Game, query: string, language?: Language): Promise<CardSearchResult[]> {
  const results = preferFinish(await searchCardsUncapped(game, query, undefined, language), parseQuery(query).finish)
  return results.slice(0, MAX_SEARCH_RESULTS)
}

// "charizard holo" / "elsa foil": the finish word isn't part of any card name, so the ranking
// ignores it — here it just puts each card's foil row ahead of its regular row (rows for one
// card are always adjacent), and "nonfoil" does the opposite.
function preferFinish(results: CardSearchResult[], finish: 'foil' | 'normal' | null): CardSearchResult[] {
  if (!finish) return results
  const want = finish === 'foil'
  const out = [...results]
  for (let i = 0; i + 1 < out.length; i++) {
    if (out[i].id === out[i + 1].id && out[i].isFoil !== want && out[i + 1].isFoil === want) {
      const t = out[i]; out[i] = out[i + 1]; out[i + 1] = t
      i++
    }
  }
  return out
}

// One exact catalog card, built the same way a search dropdown row is (variant suffixes,
// foil-only handling, prices) — used when the Cardex opens Add Card for a card it already knows,
// so the added card is identical to one picked from the dropdown. Looks the card up by id (no
// ranking involved) and returns its row(s) — a foil row too when the card is priced both ways.
export async function findCardById(game: Game, id: string, name: string, language?: Language): Promise<CardSearchResult[]> {
  const results = await searchCardsUncapped(game, name || id, id, language)
  return results.filter((r) => r.id === id)
}

// Loads a game's catalog and builds its search index ahead of the first real search — Add Card
// calls this (GET /api/cards/search?warm=1) as it opens, so a cold server instance does that work
// while the user is still typing. Any query builds the whole index; the results are discarded.
export async function warmCardSearch(game: Game, language?: Language): Promise<void> {
  // Load the catalog and build its search index. Not a real search: a word that matches nothing
  // (it used to search "warm") sends the engine through its typo pass over every name (~1s).
  const key = catalogKeyFor(game, language)
  buildSearchIndex(await loadVisibleCatalog<SearchableCard & { hidden?: boolean }>(key), searchOptionsFor(game))
}

async function searchCardsUncapped(game: Game, query: string, onlyId?: string, language?: Language): Promise<CardSearchResult[]> {
  if (!query || (query.length < 2 && !onlyId)) return []

  if (game === 'pokemon') {
    const japanese = language === 'ja'
    const cards = await searchPokemonCards(query, onlyId, language)
    const results: CardSearchResult[] = []
    for (const c of cards) {
      const normalPrice = getPokemonCardMarketPrice(c, false)
      const foilPrice = getPokemonCardMarketPrice(c, true)
      const lowNM     = c.tcgplayer?.prices?.normal?.low ?? 0
      const lowNMFoil = c.tcgplayer?.prices?.holofoil?.low ?? 0
      const base = {
        id: c.id,
        name: c.name,
        set: c.set.id,
        setName: c.set.name,
        number: c.number,
        rarity: c.rarity || undefined,
        imageUrl: c.images.large ?? c.images.small,
        game: 'pokemon' as Game,
        lowPriceNM: lowNM,
        lowPriceNMFoil: lowNMFoil,
        ...(japanese && { language: 'ja' as Language }),
      }
      // A card with per-printing prices is ONE row — Add Card's Edition/Finish pickers choose the
      // printing (and its price). Only cards without them (backup-priced) keep a separate
      // "✦ Holo" row the old way.
      const printings = printingsOf('pokemon', c)
      if (printings) {
        results.push({ ...base, ...printings, marketPrice: normalPrice, marketPriceFoil: foilPrice, isFoil: false })
        continue
      }
      results.push({ ...base, marketPrice: normalPrice, marketPriceFoil: foilPrice, isFoil: false })
      if (foilPrice > 0 && foilPrice !== normalPrice) {
        results.push({ ...base, name: `${c.name} ✦ Holo`, marketPrice: foilPrice, marketPriceFoil: foilPrice, lowPriceNM: lowNMFoil, lowPriceNMFoil: lowNMFoil, isFoil: true })
      }
    }
    return results
  }

  if (game === 'lorcana') {
    const cards = await searchLorcanaCards(query, onlyId)
    const results: CardSearchResult[] = []
    for (const c of cards) {
      const name = c.version ? `${c.name} - ${c.version}` : c.name
      const regularPrice = parseFloat(c.prices?.usd as unknown as string) || 0
      const foilPrice = parseFloat(c.prices?.usd_foil as unknown as string) || 0
      // Enchanted / Epic / Iconic… are always foil-only — no non-foil version exists
      const isFoilOnly = LORCANA_FOIL_ONLY_RARITIES.has(c.rarity) || (regularPrice === 0 && foilPrice > 0)
      const base = {
        id: c.id,
        set: c.set?.code ?? '',
        setName: c.set?.name ?? '',
        number: c.collector_number,
        imageUrl: c.image_uris?.digital?.large ?? c.image_uris?.digital?.normal ?? c.image_uris?.digital?.small ?? '',
        game: 'lorcana' as Game,
        rarity: c.rarity || undefined,
      }
      // Normal / Cold Foil (/ Holofoil): one row, the finish picked with chips in Add Card (2026-12-16 —
      // it used to be a second "✦ Foil" row)
      const printings = isFoilOnly ? null : printingsOf('lorcana', { rarity: c.rarity, marketPrice: regularPrice, marketPriceFoil: foilPrice, variantPrices: c.variantPrices })
      if (printings) {
        results.push({ ...base, name, ...printings, marketPrice: regularPrice, marketPriceFoil: foilPrice, isFoil: false })
        continue
      }
      if (isFoilOnly) {
        // Show one foil-only entry with rarity label so it's distinguishable from the regular version
        const rarityLabel = c.rarity ? ` · ${c.rarity}` : ' ✦ Foil'
        results.push({
          ...base,
          name: `${name}${rarityLabel}`,
          marketPrice: foilPrice,
          marketPriceFoil: foilPrice,
          isFoil: true,
        })
      } else {
        results.push({ ...base, name, marketPrice: regularPrice, marketPriceFoil: foilPrice, isFoil: false })
        if (foilPrice > 0 && foilPrice !== regularPrice) {
          results.push({ ...base, name: `${name} ✦ Foil`, marketPrice: foilPrice, marketPriceFoil: foilPrice, isFoil: true })
        }
      }
    }
    return results
  }

  if (game === 'riftbound') {
    const cards = await searchRiftboundCards(query, onlyId)
    const results: CardSearchResult[] = []
    for (const c of cards) {
      const isLegend = c.cardType === 'Legend'
      const { isStar, isOvernumber, isAltArtShowcase } = riftboundVariantFlags(c.rarity, c.publicCode)
      const isSpecial = isAltArtShowcase || isStar

      // Build the display name suffix
      let suffix = ''
      if (isLegend && isStar) suffix = ' · Legend Overnumbered Signature'
      else if (isLegend && isOvernumber) suffix = ' · Legend Overnumbered'
      else if (isLegend) suffix = ' · Legend'
      else if (isStar) suffix = ' · Star'
      else if (isOvernumber && c.rarity === 'Ultimate') suffix = ' · Ultimate'
      else if (isOvernumber) suffix = ' · Overnumbered'
      else if (isAltArtShowcase) suffix = ' · Alt Art'

      const normalPrice = c.marketPrice ?? 0
      const foilPrice = c.marketPriceFoil ?? 0
      const lowNM = c.lowPriceNM ?? 0
      const lowNMFoil = c.lowPriceNMFoil ?? 0
      const base = {
        id: c.id,
        name: `${c.name}${suffix}`,
        set: c.setCode,
        setName: c.setName,
        number: riftboundDisplayNumber(c.number, c.publicCode),
        imageUrl: c.imageUrl ?? '',
        game: 'riftbound' as Game,
        lowPriceNM: lowNM,
        lowPriceNMFoil: lowNMFoil,
        rarity: c.rarity || undefined,
      }

      // Normal / Foil: one row, the finish picked with chips in Add Card (2026-12-16)
      const printings = printingsOf('riftbound', c)
      if (printings) {
        results.push({ ...base, ...printings, marketPrice: normalPrice, marketPriceFoil: foilPrice, isFoil: false })
        continue
      }
      if (isSpecial) {
        // Alt-art Showcase / Star are foil-only — one entry
        results.push({ ...base, marketPrice: normalPrice, marketPriceFoil: normalPrice, isFoil: true })
      } else {
        // Regular cards (including Overnumbered, which prints like a normal card): show a
        // Normal entry, plus a separate Foil entry if it has a distinct price
        results.push({ ...base, marketPrice: normalPrice, marketPriceFoil: foilPrice, isFoil: false })
        if (foilPrice > 0 && foilPrice !== normalPrice) {
          results.push({
            ...base,
            name: `${c.name}${suffix} ✦ Foil`,
            marketPrice: foilPrice, marketPriceFoil: foilPrice,
            lowPriceNM: lowNMFoil, lowPriceNMFoil: lowNMFoil,
            isFoil: true,
          })
        }
      }
    }
    return results
  }

  if (game === 'onepiece') {
    const cards = await searchOnePieceCards(query, onlyId)
    // Every print variant (regular, Parallel, a rarer 2nd/3rd Parallel art) is already its own
    // catalog id (apitcg's own "OP01-024" / "OP01-024_p1" / "OP01-024_p2" scheme — see
    // catalog-sync.mjs's downloadOnePiece()), so unlike the other three games there's no
    // separate foil/non-foil toggle to synthesize here: one catalog card = one search result.
    // The "_pN" suffix is the only signal for which print it is, so the display label is derived
    // from it rather than from anything the catalog stores directly.
    return cards.map((c) => {
      const parallelMatch = c.id.match(/_p(\d+)$/)
      const suffix = !parallelMatch ? '' : parallelMatch[1] === '1' ? ' (Parallel)' : ` (Parallel ${parallelMatch[1]})`
      return {
        id: c.id,
        // a few apitcg names carry stray newlines/indentation from its scrape
        name: `${c.name.replace(/\s+/g, ' ').trim()}${suffix}`,
        set: c.set,
        setName: c.setName,
        number: c.number,
        imageUrl: c.imageUrl ?? '',
        game: 'onepiece' as Game,
        rarity: c.rarity || undefined,
        marketPrice: c.marketPrice ?? 0,
        marketPriceFoil: 0,
        isFoil: false,
      }
    })
  }

  if (game === 'mtg') {
    const cards = await searchMtgCards(query, onlyId)
    const results: CardSearchResult[] = []
    for (const c of cards) {
      const regularPrice = c.marketPrice ?? 0
      const foilPrice = c.marketPriceFoil ?? 0
      // Unlike Lorcana, MTG has no fixed foil-only rarity list — whether a printing is
      // foil-only (many promos, showcase/borderless treatments, etc.) is purely a function of
      // which price Scryfall actually reports, so the same "no regular price, only foil"
      // heuristic Lorcana falls back to is the only signal here at all.
      const isFoilOnly = regularPrice === 0 && foilPrice > 0
      const base = {
        id: c.id,
        set: c.set,
        setName: c.setName,
        number: c.number,
        imageUrl: c.imageUrl ?? '',
        game: 'mtg' as Game,
        rarity: c.rarity || undefined,
      }
      // Nonfoil / Foil / Foil Etched: one row, the finish picked with chips in Add Card (2026-12-16)
      const printings = printingsOf('mtg', c)
      if (printings) {
        results.push({ ...base, name: c.name, ...printings, marketPrice: regularPrice, marketPriceFoil: foilPrice, isFoil: false })
        continue
      }
      if (isFoilOnly) {
        const rarityLabel = c.rarity ? ` · ${c.rarity}` : ' ✦ Foil'
        results.push({ ...base, name: `${c.name}${rarityLabel}`, marketPrice: foilPrice, marketPriceFoil: foilPrice, isFoil: true, ...(c.foilLabel && { foilLabel: c.foilLabel }) })
      } else {
        results.push({ ...base, name: c.name, marketPrice: regularPrice, marketPriceFoil: foilPrice, isFoil: false })
        if (foilPrice > 0 && foilPrice !== regularPrice) {
          results.push({ ...base, name: `${c.name} ✦ Foil`, marketPrice: foilPrice, marketPriceFoil: foilPrice, isFoil: true })
        }
      }
    }
    return results
  }

  if (game === 'yugioh') {
    // One row per card: its editions (1st Edition / Unlimited / Limited) are printings with their
    // own prices (variantPrices), picked in Add Card like a Pokémon card's — not separate rows.
    // A rarity version is its own card, shown with its version ("… (Starlight Rare)").
    const cards = await searchYugiohCards(query, onlyId)
    return cards.map((c) => ({
      id: c.id,
      name: yugiohDisplayName(c),
      set: c.set,
      setName: c.setName,
      number: c.number,
      imageUrl: c.imageUrl ?? '',
      game: 'yugioh' as Game,
      rarity: c.rarity || undefined,
      marketPrice: c.marketPrice ?? 0,
      marketPriceFoil: 0,
      lowPriceNM: c.lowPriceNM ?? 0,
      isFoil: false,
      ...printingsOf('yugioh', c),
    }))
  }

  if (isTcgplayerSourced(game)) {
    const cards = await searchTcgplayerGameCards(game, query, onlyId)
    const results: CardSearchResult[] = []
    for (const c of cards) {
      const base = {
        id: c.id,
        set: c.set,
        setName: c.setName,
        number: c.number,
        imageUrl: c.imageUrl ?? '',
        game,
        rarity: c.rarity || undefined,
      }
      const name = tcgplayerGameDisplayName(c)
      // Flesh and Blood: one row; its editions × finishes (1st Edition / Unlimited × Normal /
      // Rainbow Foil / Cold Foil) are printings picked in Add Card, like a Yu-Gi-Oh! card's
      if (hasPrintings(game)) {
        results.push({
          ...base, name, marketPrice: c.marketPrice ?? 0, marketPriceFoil: c.marketPriceFoil ?? 0, lowPriceNM: c.lowPriceNM ?? 0, isFoil: false,
          ...printingsOf(game, c),
        })
        continue
      }
      // The others: Normal / Foil, like Magic. Most foil versions are their own TCGplayer product
      // (and card) with only a foil price — one foil row; a card priced both ways gets both rows.
      const regular = c.marketPrice ?? 0
      const foil = c.marketPriceFoil ?? 0
      if (regular === 0 && foil > 0) {
        results.push({ ...base, name, marketPrice: foil, marketPriceFoil: foil, lowPriceNM: c.lowPriceNMFoil ?? 0, isFoil: true })
      } else {
        results.push({ ...base, name, marketPrice: regular, marketPriceFoil: foil, lowPriceNM: c.lowPriceNM ?? 0, lowPriceNMFoil: c.lowPriceNMFoil ?? 0, isFoil: false })
        if (foil > 0 && foil !== regular) {
          results.push({ ...base, name: `${name} ✦ Foil`, marketPrice: foil, marketPriceFoil: foil, lowPriceNM: c.lowPriceNMFoil ?? 0, lowPriceNMFoil: c.lowPriceNMFoil ?? 0, isFoil: true })
        }
      }
    }
    return results
  }

  return []
}

// ── Sets ────────────────────────────────────────────────────────────────────

const setsCache: Partial<Record<CatalogKey, SetOption[]>> = {}
// invalidateSetsCache() only reaches the server that handled the write — on Vercel other warm
// instances kept an old set list until they recycled, so the cache also expires on its own.
const SETS_TTL_MS = 5 * 60 * 1000
const setsCachedAt: Partial<Record<CatalogKey, number>> = {}
const JP_SETS_TTL_MS = 10 * 60 * 1000
let jpSetsFetchedAt = 0

export async function getSetsForGame(game: Game, language?: Language): Promise<SetOption[]> {
  if (game === 'pokemon' && language === 'ja') return getJapanesePokemonSets()
  if (setsCache[game] && Date.now() - (setsCachedAt[game] ?? 0) < SETS_TTL_MS) return setsCache[game]!

  let sets: SetOption[] = []

  if (game === 'pokemon') {
    const raw = await getPokemonSets()
    sets = raw
      .map((s) => ({
        code: s.id,
        name: s.name,
        releaseDate: s.releaseDate,
        cardCount: s.total,
        symbolUrl: s.images?.symbol,
        isCustom: s.source === 'manual',
        series: s.series,
      }))
      .reverse() // newest first
    // getPokemonSets() only populates its own cache on a genuine live-API success — a
    // manual-only fallback (after every retry failed) is non-empty as long as at least one
    // custom set exists, which would otherwise satisfy the generic "only cache non-empty
    // results" check below and permanently reduce the whole set picker down to just that
    // custom set for the rest of this process's life. Return early to skip caching it here.
    if (!isPokemonSetsCacheReliable()) return sets
  }

  if (game === 'lorcana') {
    const raw = await getLorcanaSets()
    sets = raw
      .map((s) => ({
        code: s.code,
        name: s.name,
        releaseDate: s.released_at ?? '',
        cardCount: s.card_count,
        isCustom: s.source === 'manual',
      }))
      .reverse()
    // lorcast lists promo series whose cards the catalog holds under TCGplayer's sets (PD1, RPH…):
    // an empty one only cluttered the pickers. Shown again as soon as a card is in it; a set staff
    // made (New Set) always shows, so cards can be added to it. (2026-12-29)
    const withCards = new Set((await loadVisibleCatalog<{ setName?: string; hidden?: boolean }>('lorcana')).map((c) => c.setName ?? ''))
    if (withCards.size > 0) sets = sets.filter((s) => s.isCustom || withCards.has(s.name))
  }

  if (game === 'riftbound') {
    sets = (await getRiftboundSets()).map((s) => ({
      code: s.code,
      name: s.name,
      releaseDate: s.releaseDate,
      cardCount: s.cardCount,
      isCustom: s.source === 'manual',
    })).reverse()
  }

  if (game === 'onepiece') {
    // Registry array order is roughly discovery order (oldest-first, sets get appended as a
    // sync finds them) — reverse for newest-first, matching every other game's dropdown order.
    sets = (await getOnePieceSets()).map((s) => ({
      code: s.code,
      name: s.name,
      releaseDate: s.releaseDate,
      cardCount: s.cardCount,
      isCustom: s.source === 'manual',
    })).reverse()
  }

  if (game === 'mtg') {
    sets = (await getMtgSets()).map((s) => ({
      code: s.code,
      name: s.name,
      releaseDate: s.releaseDate,
      cardCount: s.cardCount,
      isCustom: s.source === 'manual',
      setType: s.setType,
    })).reverse() // newest first, matching every other game's dropdown order
    // Same reasoning as the pokemon branch above — don't let a manual-only fallback (after every
    // retry failed) satisfy the generic "non-empty" cache check below.
    if (!isMtgSetsCacheReliable()) return sets
  }

  if (game === 'yugioh') {
    // The set list the sync writes (catalog_meta/yugioh.sets) — newest first, with each set's
    // Cardex group (setType); custom sets made with "New Set" come from the registry
    const custom = (await loadSetRegistry().catch(() => null))?.yugioh?.sets ?? []
    sets = [
      ...(await getYugiohSets()).map((s) => ({ code: s.code, name: s.name, releaseDate: s.releaseDate, cardCount: s.cardCount, setType: s.setType })),
      ...custom.map((s) => ({ code: s.code ?? '', name: s.setName, releaseDate: s.releaseDate ?? '', isCustom: true })),
    ]
  }

  if (isTcgplayerSourced(game)) {
    // The set list the sync writes (catalog_meta/{game}.sets) — newest first, with each set's
    // Cardex group; custom sets made with "New Set" come from the registry
    const custom = (await loadSetRegistry().catch(() => null))?.[game]?.sets ?? []
    sets = [
      ...(await getTcgplayerGameSets(game)).map((s) => ({ code: s.code, name: s.name, releaseDate: s.releaseDate, cardCount: s.cardCount, setType: s.setType })),
      ...custom.map((s) => ({ code: s.code ?? '', name: s.setName, releaseDate: s.releaseDate ?? '', isCustom: true })),
    ]
  }

  // Only cache non-empty results so a transient API failure doesn't stick
  if (sets.length > 0) { setsCache[game] = sets; setsCachedAt[game] = Date.now() }
  return sets
}

// Japanese Pokémon's set list, written by its sync (catalog_meta/pokemon-jp.sets — see
// scripts/lib/pokemon-jp.mjs), newest first. `series` is the era, for the Japanese Cardex.
async function getJapanesePokemonSets(): Promise<SetOption[]> {
  const cached = setsCache['pokemon-jp']
  if (cached && Date.now() - jpSetsFetchedAt < JP_SETS_TTL_MS) return cached
  try {
    const raw = ((await getDoc(doc(db, 'catalog_meta', 'pokemon-jp'))).data()?.sets ?? []) as SetOption[]
    const sets = raw.map((s) => ({ code: s.code, name: s.name, releaseDate: s.releaseDate, cardCount: s.cardCount, series: s.series }))
    if (sets.length) { setsCache['pokemon-jp'] = sets; jpSetsFetchedAt = Date.now() }
    return sets
  } catch {
    return cached ?? []
  }
}

/** Drops the cached set list for a game (or all games) — called after registering a new set
 * in the registry so it shows up without waiting for server restart. */
export function invalidateSetsCache(game?: CatalogKey) {
  if (game) delete setsCache[game]
  else for (const g of Object.keys(setsCache) as CatalogKey[]) delete setsCache[g]
}
