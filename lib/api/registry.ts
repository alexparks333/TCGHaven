import { doc, getDoc, runTransaction, type DocumentSnapshot } from 'firebase/firestore'
import { db } from '@/lib/firebase/config'

// Single source of truth for Lorcana/Riftbound set metadata that used to be hardcoded
// across CardexPage.tsx and lib/api/{lorcana,riftbound}.ts, then
// lived in data/set-registry.json before moving to Firestore (registry/main) so the Admin
// Catalog sync routes can write it from a Vercel serverless function, which has no writable
// local filesystem. Reads are cached in-process with a short staleness window (like
// lib/api/catalog.ts, just without the chunked-snapshot machinery — this doc is tiny) rather
// than the old "always re-read the file" approach, since a Firestore read isn't free the way a
// local fs read was.

// Pokemon has no cardexGroup — and unlike
// Lorcana/Riftbound its Cardex groups aren't registry-curated at all: CardexPage.tsx derives
// them automatically from the live api.pokemontcg.io `series` field instead (see CLAUDE.md
// quirk #9 for why hand-curating a cardexGroup per set isn't worth it for 170+ Pokemon sets). A
// manual entry here exists purely to make a custom set addable/searchable in the catalog, the
// same way Lorcana/Riftbound custom sets are — it still shows up in the Cardex too, just in its
// own "Custom Sets" group rather than a real era (see buildPokemonGroups() in CardexPage.tsx).
export interface PokemonRegistrySet {
  setName: string
  code: string | null
  releaseDate: string | null
  source: string
}

export interface LorcanaRegistrySet {
  setName: string
  code: string | null
  lorcastId: string | null
  releaseDate: string | null
  cardexGroup: string | null
  cardexLabel?: string
  needsReview: boolean
  source: string
}

export interface RiftboundRegistrySet {
  setName: string
  setCode: string
  releaseDate: string | null
  cardCount: number
  cardexGroup: string | null
  tcgcsvGroupId: number | null
  groupMatchConfidence: number | null
  needsReview: boolean
  source: string
  // Built straight from its TCGplayer group (tcgcsvGroupId) instead of Riot's card gallery — for
  // real products the gallery never lists (event/bundle promos). See catalog-sync.mjs's
  // fetchTcgplayerOnlyRiftboundSets().
  tcgplayerOnly?: boolean
  // With tcgplayerOnly: only take TCGplayer products whose name contains this (e.g. "(Metal)"),
  // and/or give the set's cards this rarity instead of "Event Promo".
  tcgplayerNameFilter?: string
  // With tcgplayerOnly: only these TCGplayer productIds — a hand-picked set out of a bigger group.
  tcgplayerProductIds?: number[]
  // On a main set: extra TCGplayer products from OTHER groups that belong in this set — e.g. the
  // Nexus Night Runes (Organized Play promo group) numbered as this set's next Rune variant.
  // See catalog-sync.mjs's placedExtraCard().
  extraTcgplayerProducts?: Array<{ groupId: number; productIds: number[]; nameSuffix?: string }>
  tcgplayerRarity?: string
  addedAt?: string
}

// A TCGplayer product the sync found outside any set (a promo from the Organized Play group, say)
// and placed into the set it guessed — or left out (setName null) when it couldn't tell. Staff
// review these on Needs Review and can move any of them. The card's id is `tcg-{productId}`
// wherever it's placed. See catalog-sync.mjs's discoverRiftboundProducts().
export interface RiftboundPlacement {
  productId: number
  groupId: number
  groupName?: string
  name: string     // TCGplayer's product name and number, for the review list
  number: string
  setName: string | null
  auto: boolean    // still the sync's guess (false once staff chose)
  reviewed: boolean
  addedAt: string
  // Staff said "don't use this card": hidden, and syncs never add it back. Recoverable from the
  // Denied list, back into `previousSetName` (where it was) unless staff pick another set.
  denied?: boolean
  previousSetName?: string | null
  // The name the website shows, set by staff; otherwise it's built from TCGplayer's name.
  displayName?: string
  // Staff chose "Ignore" (not sure yet): hidden for now, and the next sync offers it again in its
  // own batch (addedAt = that sync), maybe with a photo by then. Unlike `denied`, not final.
  ignored?: boolean
  // The picture staff chose for it: TCGplayer's photo, Riot's art for the same card, or none.
  // Unset = TCGplayer's photo when there is one, else Riot's art.
  image?: 'tcgplayer' | 'riot' | 'none'
  // Its Needs Review ID (`YGO-0007-12` — reviewId() in lib/reviewIds.ts): the sync's review number in
  // its game (linear, oldest first) and its card number in that review, given once and never changed.
  // `numberedAt` = the addedAt it was numbered in — an ignored card offered again by a later sync is in
  // a new review, so it gets new numbers there (numberPlacements()).
  reviewNo?: number
  cardNo?: number
  numberedAt?: string
  // When staff last accepted / ignored / denied / moved it (unset while it's waiting for review)
  decidedAt?: string
}

// One Piece has no live external "sets" API (unlike Pokemon) and no group-name-matching
// ambiguity for prices (unlike Riftbound — see catalog-sync.mjs's downloadOnePiece() comment:
// tcgcsv's extNumber IS the card code, so there's nothing to fuzzy-match). That means this
// registry entry is simpler than either: no tcgcsvGroupId/groupMatchConfidence/needsReview, but
// (like Riftbound) it IS the authoritative set list — app/api/sync/onepiece/route.ts backfills
// new entries here the same way Riftbound's sync route does, since there's no live API to read
// the set list from instead. No cardexGroup either — CardexPage.tsx's buildOnePieceGroups()
// derives the Cardex grouping automatically from `code`'s prefix (OP/ST/EB/PRB vs everything
// else), the same "don't hand-curate 50+ sets" reasoning as Pokemon's series-based grouping.
export interface OnePieceRegistrySet {
  setName: string
  code: string    // e.g. "OP01", "ST13", "EB01" — a promo/event "set" with no official bracketed
                   // code (e.g. a single-card tournament giveaway) falls back to its card's own
                   // print-numbering prefix instead, so this is never actually empty in practice
  releaseDate: string | null
  cardCount: number
  source: string
  addedAt?: string  // when an auto-detected sync discovered this set, for Settings/debugging
}

// Magic has a live external "sets" API (api.scryfall.com/sets) exactly like Pokemon does, so —
// same reasoning as PokemonRegistrySet above — this registry entry exists purely to make a
// custom/manual set (Admin Catalog "New Set") addable/searchable, not to describe real upstream
// sets (those come live from Scryfall, never written here). No cardexGroup either: MTG's Cardex
// grouping is derived automatically from Scryfall's own `set_type` field, the same "don't
// hand-curate hundreds of sets" reasoning as Pokemon's series-based grouping — see CLAUDE.md
// quirk #9 and buildMtgGroups() in CardexPage.tsx.
export interface MtgRegistrySet {
  setName: string
  code: string | null
  releaseDate: string | null
  source: string
}

export interface SetRegistry {
  schemaVersion: number
  pokemon: { sets: PokemonRegistrySet[] }
  lorcana: {
    groupOrder: string[]
    sets: LorcanaRegistrySet[]
    // TCGplayer-only promo cards, reviewed on Needs Review exactly like Riftbound's (see
    // catalog-sync.mjs's reviewTcgplayerPromos)
    placements?: RiftboundPlacement[]
    completedReviews?: Array<{ at: string; completedAt: string }>
  }
  riftbound: {
    groupOrder: string[]
    sets: RiftboundRegistrySet[]
    placements?: RiftboundPlacement[]
    // Sync reviews staff marked complete on Needs Review (by the sync's `addedAt`) — filed away
    // under Completed, reopenable
    completedReviews?: Array<{ at: string; completedAt: string }>
  }
  onepiece: { sets: OnePieceRegistrySet[] }
  mtg: { sets: MtgRegistrySet[] }
  // Yu-Gi-Oh!'s set list is automatic (catalog_meta/yugioh.sets, from TCGplayer — lib/api/yugioh.ts);
  // the registry only holds custom sets made with Admin Catalog's "New Set", like Magic's
  yugioh: { sets: MtgRegistrySet[] }
  // The TCGplayer-sourced games (lib/api/tcgplayerGames.ts) — the same: custom sets only
  swu: { sets: MtgRegistrySet[] }
  gundam: { sets: MtgRegistrySet[] }
  fab: { sets: MtgRegistrySet[] }
  digimon: { sets: MtgRegistrySet[] }
  palworld: { sets: MtgRegistrySet[] }
  cyberpunk: { sets: MtgRegistrySet[] }
  mlp: { sets: MtgRegistrySet[] }
}

const EMPTY_REGISTRY: SetRegistry = {
  schemaVersion: 1,
  pokemon: { sets: [] },
  lorcana: { groupOrder: [], sets: [] },
  riftbound: { groupOrder: [], sets: [] },
  onepiece: { sets: [] },
  mtg: { sets: [] },
  yugioh: { sets: [] },
  swu: { sets: [] },
  gundam: { sets: [] },
  fab: { sets: [] },
  digimon: { sets: [] },
  palworld: { sets: [] },
  cyberpunk: { sets: [] },
  mlp: { sets: [] },
}

const REGISTRY_DOC_PATH = ['registry', 'main'] as const
const STALE_MS = 2 * 60 * 1000 // same staleness window as lib/api/catalog.ts

let _cache: { data: SetRegistry; loadedAt: number } | null = null

export function invalidateRegistryCache() {
  _cache = null
}

export async function loadSetRegistry(): Promise<SetRegistry> {
  if (_cache && Date.now() - _cache.loadedAt < STALE_MS) return _cache.data
  const data = fromSnap(await getDoc(doc(db, ...REGISTRY_DOC_PATH)))
  _cache = { data, loadedAt: Date.now() }
  return data
}

// Merge over EMPTY_REGISTRY rather than trusting the stored doc alone — the real Firestore
// document predates every game added after the registry's first write, so a brand-new game
// key (e.g. `onepiece`) is genuinely `undefined` on it at runtime despite `SetRegistry` (and
// the `as` cast below) claiming it's always present. Without this merge, every reader of
// `registry.onepiece.sets` throws "Cannot read properties of undefined" the first time it
// runs against real production data — caught when One Piece's own sync route hit exactly that.
// Deep-copied, so a caller changing it can never touch EMPTY_REGISTRY or another caller's copy.
function fromSnap(snap: DocumentSnapshot): SetRegistry {
  const data = snap.exists() ? { ...EMPTY_REGISTRY, ...(snap.data() as Partial<SetRegistry>) } : EMPTY_REGISTRY
  return structuredClone(data)
}

/** A change refused by updateSetRegistry's `change` (bad input, a name taken…) — nothing is saved. */
export class RegistryRejection extends Error {
  constructor(message: string, public status = 400) { super(message) }
}

// The ONLY way to write the registry. Several staff (and the syncs) change this one doc, so a
// plain read → edit → save lets whoever saves last silently undo everyone else's changes made in
// between. This runs `change` on the latest copy inside a Firestore transaction — if anyone else
// writes the doc meanwhile, Firestore re-runs `change` on their version — so every change lands.
// `change` may run more than once: it must only edit the registry it's given (no fetches, no
// other writes) — do slow work before. Throw RegistryRejection to save nothing.
// Callers must have already authenticated the shared `auth` instance as the admin sync account
// (lib/firebase/adminAuth.ts's ensureAdminAuth()) — Firestore rejects the write otherwise (see the
// `registry/{doc}` rule in firestore.rules).
export async function updateSetRegistry<T>(change: (registry: SetRegistry) => T): Promise<T> {
  const ref = doc(db, ...REGISTRY_DOC_PATH)
  const { registry, result } = await runTransaction(db, async (tx) => {
    const registry = fromSnap(await tx.get(ref))
    const result = change(registry)
    tx.set(ref, registry)
    return { registry, result }
  })
  _cache = { data: registry, loadedAt: Date.now() }
  return result
}

export async function getPokemonRegistrySets(): Promise<PokemonRegistrySet[]> {
  return (await loadSetRegistry()).pokemon.sets
}

export async function getLorcanaRegistrySets(): Promise<LorcanaRegistrySet[]> {
  return (await loadSetRegistry()).lorcana.sets
}

export async function getRiftboundRegistrySets(): Promise<RiftboundRegistrySet[]> {
  return (await loadSetRegistry()).riftbound.sets
}

export async function getOnePieceRegistrySets(): Promise<OnePieceRegistrySet[]> {
  return (await loadSetRegistry()).onepiece.sets
}

export async function getMtgRegistrySets(): Promise<MtgRegistrySet[]> {
  return (await loadSetRegistry()).mtg.sets
}
