'use client'

import { useState, useEffect, useLayoutEffect, useMemo, useRef, useCallback, createContext, useContext, useDeferredValue } from 'react'
import { useSearchParams } from 'next/navigation'
import { GamePicker } from '@/components/GamePicker'
import Link from 'next/link'
import { Package, FolderHeart, ChevronRight, Search, X, Eye, Check, Edit2, Loader2 } from 'lucide-react'
import dynamic from 'next/dynamic'
import { useStore, DEFAULT_TRACKED_GAMES } from '@/lib/store'
import { AuthGuard } from '@/components/auth/AuthGuard'
import { GAME_COLORS, TCGPLAYER_SOURCED_GAMES, CONDITION_LABELS, CONDITION_SHORT, isTcgplayerSourced, type Game, type Card, type Language, type TcgplayerSourcedGame } from '@/lib/types'
import { cn, RARITY_LABELS_BY_GAME, openEbaySearch, zoomGlowColor, printingText, cardIdentityKey, formatCurrency } from '@/lib/utils'
import { CARDEX_RARITY_ORDER } from '@/lib/api/catalog'
import { db as appDb } from '@/lib/firebase/config'
import { useRarityOrder, sortRarities } from '@/lib/rarityOrder'
import { LogoLoader } from '@/components/LogoLoader'
import { useScrollLock } from '@/lib/useScrollLock'
import { nearMintPrice, conditionFactor, conditionPrice } from '@/lib/pricing'
import { AddCardDialog } from '@/components/inventory/AddCardDialog'
import type { CardSearchResult } from '@/lib/api/search'
import { cardImage, NO_CARD_IMAGE } from '@/lib/cardImage'
import { CardName } from '@/components/CardName'
import { SET_TYPE_LABELS as YUGIOH_SET_TYPE_LABELS } from '@/scripts/lib/yugioh-tcgplayer.mjs'
import { TCGPLAYER_GAMES } from '@/scripts/lib/tcgplayer-games.mjs'
import { FullSlab, slabStyle, type SlabInfo } from '@/components/SlabCase'
import { PriceChartingCredit, gradedLabel, slabName, useUngradedUrl } from '@/components/GradedPriceTag'
import type { GradedSource } from '@/lib/api/gradedPrices'
import { NewCardTag } from '@/components/NewCardTag'
import { anyNewCard, isNewCard } from '@/lib/newCards'
import { isGameComingSoon } from '@/lib/comingSoon'
import { onePieceSetGroup, onePieceSetLabel, OP_GROUP_LABELS, OP_SMALL_SETS_ID, type OnePieceSetGroup } from '@/lib/onepieceSets'

// The Collections tab (and its drag-and-drop library) loads only when it's opened
const PersonalCollectionsView = dynamic(() => import('./PersonalCollectionsView').then((m) => m.PersonalCollectionsView), {
  ssr: false,
  loading: () => <div className="flex justify-center py-16"><Loader2 className="animate-spin text-slate-500" size={22} /></div>,
})

// ── Types ─────────────────────────────────────────────────────────────────────

export interface CatalogCard {
  id: string
  name: string
  number: string
  setCode: string
  setName: string
  rarity: string
  imageUrl: string
  // Raw catalog price fields (from /api/cardex) — the price actually shown is computed from these
  // with the shared rule in lib/pricing.ts, the same one Inventory/Portfolio prices come from.
  marketPrice: number
  marketPriceFoil?: number
  lowPriceNM?: number
  lowPriceNMFoil?: number
  publicCode?: string
  cardType?: string   // Riftbound only — 'Battlefield' cards are landscape (see CardZoomOverlay)
  // Set when the price isn't from TCGplayer's own feed (scripts/lib/price-fallback.mjs);
  // 'cardmarket' is an EUR→USD estimate and is labeled Est.; 'pricecharting' is PriceCharting's
  // ungraded price for a card nothing else prices (scripts/lib/stagnant.mjs) — credited in the zoom
  priceSource?: string
  pcUrl?: string
}

type BaseGame = 'lorcana' | 'riftbound' | 'pokemon' | 'onepiece' | 'mtg' | 'yugioh' | TcgplayerSourcedGame
// The Cardex's own tabs: every game, plus Japanese Pokémon — its own catalog with its own sets
// (catalog/pokemon-jp), shown as its own Cardex. Its cards are still Pokémon (game 'pokemon',
// language 'ja') everywhere else in the app.
type CatalogGame = BaseGame | 'pokemon-jp'
const baseGameOf = (g: CatalogGame): BaseGame => (g === 'pokemon-jp' ? 'pokemon' : g)

/** A search found nothing: report it as a missing card (/support, prefilled with the game and the search) */
function MissingCardLink({ game, query }: { game: BaseGame; query: string }) {
  return (
    <Link
      href={`/support?type=missing&game=${game}&q=${encodeURIComponent(query.trim())}&from=cardex`}
      className="mt-3 text-xs font-semibold text-slate-500 hover:text-ink underline underline-offset-2"
    >
      Missing a card? Report it
    </Link>
  )
}
const CARDEX_TAB_LABELS: Record<CatalogGame, string> = {
  pokemon: 'Pokémon', 'pokemon-jp': 'Pokémon (Japanese)', onepiece: 'One Piece', lorcana: 'Lorcana', riftbound: 'Riftbound', mtg: 'Magic', yugioh: 'Yu-Gi-Oh!',
  swu: 'Star Wars: Unlimited', gundam: 'Gundam', fab: 'Flesh and Blood', digimon: 'Digimon', palworld: 'Palworld', cyberpunk: 'Cyberpunk', mlp: 'My Little Pony',
}

interface SetMeta {
  name: string           // catalog set name, or '__special__' for inventory-only bucket
  game: CatalogGame
  label?: string         // display label when different from name
  fromInventory?: true   // skip API; show owned inventory cards not in any known set
}

interface SetGroup {
  label: string
  sets: SetMeta[]
}

// The isolated card view CardZoomOverlay renders — normalized so CardTile (catalog-backed,
// carries `owned`/`quantity`), InventoryCardTile (special bucket, always owned), and
// PersonalCardTile (PersonalCollectionsView.tsx, a sibling tab on this same page) can all feed it
// the same shape without the overlay needing to know which kind of tile it came from. Exported so
// PersonalCollectionsView can type its own `onZoom` prop against it — zoomGlowColor() itself lives
// in lib/utils.ts (shared, pure) rather than here, to avoid a circular import between the two
// page-level files; this type-only export carries no such risk (erased at compile time).

/** Whether to show a card's printing beside its rarity: only a real one ("Reverse Holo", "1st Edition"), and
 *  not when the rarity already says it ("Holo" on a "Rare Holo") — never a bare "Foil" tag */
function showPrinting(printing: string | undefined, rarity: string | undefined): printing is string {
  if (!printing) return false
  const r = (rarity ?? '').toLowerCase()
  return !printing.toLowerCase().split(' ').every((w) => r.includes(w))
}

export interface ZoomCardData {
  // Your inventory copy shown (no versions list): the zoom's edit button opens it in Inventory
  inventoryId?: string
  imageUrl: string
  name: string
  number: string
  rarityLabel: string
  rarityColor: string
  marketPrice: number
  priceEstimated?: boolean   // Cardmarket EUR→USD backup price — shown with an Est. label
  // A slab valued from PriceCharting's sales for its grade — the credit + link shown under the price
  // (the licence requires it beside every graded price; components/GradedPriceTag.tsx)
  priceSource?: { label: string; url: string }
  // A slab valued at the raw price (no PriceCharting sales for its grade) — says "Raw est."
  rawEstimate?: boolean
  owned: boolean
  quantity: number
  isFoil?: boolean
  printing?: string // the owned copy's printing ("Reverse Holo", "1st Edition") — shown unless the rarity already says it
  // Landscape card (Riftbound Battlefields): the grid tile stays portrait like every other card,
  // but the zoom view shows it sideways, the way the real card is printed.
  landscape?: boolean
  // Owned graded copy → the zoom view shows the card in a full slab
  slab?: SlabInfo
  // Every version of this card the collector owns (each slab grade, the raw copies), best slab
  // first — the zoom view steps through them with arrows, each with its own price. Absent or one
  // entry = no arrows. See ownedVersions().
  versions?: ZoomVersion[]
  setName?: string
  // The card-back/border/glow-ring accent color — rarity-based where lib/utils.ts's
  // ZOOM_GLOW_COLORS has an entry for this game+rarity, falling back to the game's own color
  // otherwise (see zoomGlowColor()). Deliberately its own field, not reusing `rarityColor` (the
  // rarity pill's color elsewhere in the app) — the user wants a distinct, simpler palette just
  // for this glow effect.
  glowColor: string
  // Touch: a second tap right after the one that opened the zoom view = add this card (the old
  // double-tap gesture, without delaying every single tap to wait for it)
  onDoubleTap?: () => void
  ebayCard: Parameters<typeof openEbaySearch>[0]
  originRect: DOMRect
}

// ── Set catalog (fetched from /api/set-registry — see lib/api/registry.ts) ────
// Groups/known-sets used to be hardcoded here; they're now derived from the registry
// (Firestore registry/main doc) so Admin Catalog's "Sync Card Data" feature can register
// newly-discovered sets without editing this file.

interface RegistrySet {
  setName: string
  cardexGroup: string | null
  cardexLabel?: string
}

interface SetRegistryResponse {
  lorcana: { groupOrder: string[]; sets: RegistrySet[] }
  riftbound: { groupOrder: string[]; sets: RegistrySet[] }
}

// Pokemon has no registry-curated cardexGroup (170+ sets — hand-curating a group per set isn't
// worth it). Instead its groups are derived automatically from the `series` field the live
// api.pokemontcg.io set list already carries (e.g. "Scarlet & Violet", "Sword & Shield", "Base")
// — see buildPokemonGroups() below. This is genuinely simpler than the Lorcana/Riftbound
// registry-group approach, not a lesser version of it.
interface PokemonSetOption {
  code: string
  name: string
  releaseDate: string
  series?: string
  isCustom?: boolean
}

// One Piece has no live external "sets" API AND no registry-curated cardexGroup (see CLAUDE.md
// quirk #9 and lib/api/registry.ts's OnePieceRegistrySet comment) — its set list comes from
// /api/sets?game=onepiece (backed by the registry, which catalog-sync.mjs's downloadOnePiece()
// itself populates), and its groups are derived automatically from `code`'s prefix instead of a
// `series` field, since apitcg's data has nothing like Pokemon's series — see
// buildOnePieceGroups() below.
interface OnePieceSetOption {
  code: string
  name: string
  releaseDate: string
  cardCount?: number   // live, from the catalog (lib/api/onepiece.ts getOnePieceSets)
  isCustom?: boolean
}

// MTG has a live external "sets" API (api.scryfall.com/sets) like Pokemon, so it's registry-free
// the same way — but Scryfall carries no `series`-equivalent field, so its Cardex grouping uses
// `setType` (Scryfall's own `set_type`, e.g. "expansion", "core", "commander") instead — see
// buildMtgGroups() below.
interface MtgSetOption {
  code: string
  name: string
  releaseDate: string
  setType?: string
  isCustom?: boolean
}

const PLACEHOLDER_SET: SetMeta = { name: '', game: 'lorcana' }

const EMPTY_GROUPS_BY_GAME: Record<CatalogGame, SetGroup[]> = { lorcana: [], riftbound: [], pokemon: [], 'pokemon-jp': [], onepiece: [], mtg: [], yugioh: [],
  swu: [], gundam: [], fab: [], digimon: [], palworld: [], cyberpunk: [], mlp: [] }

// Deep-link support (e.g. clicking a "Card Unlocked" toast) — ?game=riftbound&set=Secret+Garden
function isCatalogGame(v: string | null): v is CatalogGame {
  return v === 'lorcana' || v === 'riftbound' || v === 'pokemon' || v === 'pokemon-jp' || v === 'onepiece' || v === 'mtg' || v === 'yugioh' || (!!v && isTcgplayerSourced(v))
}

function buildGroups(
  registrySide: { groupOrder: string[]; sets: RegistrySet[] },
  game: 'lorcana' | 'riftbound',
  specialBucket: SetMeta,
  specialBucketOwnGroup: string | null, // if set, special bucket gets its own trailing group with this label; otherwise it's appended to the last existing group
): SetGroup[] {
  const byGroup = new Map<string, SetMeta[]>()
  for (const label of registrySide.groupOrder) byGroup.set(label, [])
  for (const s of registrySide.sets) {
    if (!s.cardexGroup) continue
    if (!byGroup.has(s.cardexGroup)) byGroup.set(s.cardexGroup, [])
    byGroup.get(s.cardexGroup)!.push({ name: s.setName, game, label: s.cardexLabel })
  }
  const groups: SetGroup[] = Array.from(byGroup.entries()).map(([label, sets]) => ({ label, sets }))
  if (specialBucketOwnGroup) {
    // Registry sets can live in this area too (Riftbound's Metal Cards has cardexGroup "Special")
    // — join that group rather than adding a second one with the same label.
    const existing = groups.find((g) => g.label === specialBucketOwnGroup)
    if (existing) existing.sets.push(specialBucket)
    else groups.push({ label: specialBucketOwnGroup, sets: [specialBucket] })
  } else if (groups.length > 0) {
    // Lorcana: into "Promos & Other" when it exists — a category added after it (Lorcana Challenge,
    // 2026-12-29) mustn't take the bucket — else the last group, as before
    const home = groups.find((g) => g.label === 'Promos & Other') ?? groups[groups.length - 1]
    home.sets.push(specialBucket)
  } else {
    groups.push({ label: 'Special', sets: [specialBucket] })
  }
  return groups
}

function buildGroupsByGame(registry: SetRegistryResponse): Record<'lorcana' | 'riftbound', SetGroup[]> {
  return {
    lorcana: buildGroups(
      registry.lorcana, 'lorcana',
      { name: '__special__', game: 'lorcana', label: 'D23, Cruise & Special', fromInventory: true },
      null, // appended to the existing last group ("Promos & Other"), matching prior behavior
    ),
    riftbound: buildGroups(
      registry.riftbound, 'riftbound',
      { name: '__special__', game: 'riftbound', label: 'Other Special Cards', fromInventory: true },
      'Special', // its own trailing group, matching prior behavior
    ),
  }
}

// Builds Pokemon's Cardex groups from the live api.pokemontcg.io set list (already fetched
// newest-first by getSetsForGame/getPokemonSets — see lib/api/pokemon.ts). Grouping by `series`
// and relying on Map insertion order (first occurrence = each series' newest set, since the
// input is newest-first) naturally produces newest-era-first groups with zero manual curation —
// no registry entry is needed per set the way Lorcana/Riftbound need `cardexGroup`.
// Japanese Pokémon (game 'pokemon-jp') uses the same shape: its sets carry an era as `series`
// (scripts/lib/pokemon-jp.mjs), and its promo/special sets go after the eras.
function buildPokemonGroups(sets: PokemonSetOption[], game: 'pokemon' | 'pokemon-jp' = 'pokemon'): SetGroup[] {
  const officialSets = sets.filter((s) => !s.isCustom)
  const customSets = sets.filter((s) => s.isCustom)

  const byGroup = new Map<string, SetMeta[]>()
  for (const s of officialSets) {
    const label = s.series || 'Other'
    if (!byGroup.has(label)) byGroup.set(label, [])
    byGroup.get(label)!.push({ name: s.name, game })
  }

  const groups: SetGroup[] = Array.from(byGroup.entries()).map(([label, sets]) => ({ label, sets }))
  // Promo / special sets go after the eras: Japanese promo sets, and English TCGplayer promo groups
  // GitHub doesn't have (Prize Pack, Jumbo, World Championship Decks… — pokemon-tcgplayer.mjs)
  const promoIdx = groups.findIndex((g) => g.label === 'Promos & Special')
  if (promoIdx >= 0) groups.push(groups.splice(promoIdx, 1)[0])

  // Custom sets (Admin Catalog "New Set", source: "manual") get their own trailing group rather
  // than being sorted into a real era — they aren't associated with any upstream series.
  if (customSets.length > 0) {
    groups.push({ label: 'Custom Sets', sets: customSets.map((s) => ({ name: s.name, game: 'pokemon' as const })) })
  }

  groups.push({
    label: 'Special',
    sets: [{ name: '__special__', game, label: game === 'pokemon-jp' ? 'Other Japanese Cards' : 'Promos & Other', fromInventory: true }],
  })

  return groups
}

// Builds One Piece's Cardex groups from the set-code `catalog-sync.mjs`'s downloadOnePiece()
// already derived. Only the numbered main-story boosters (OP01, OP02, ... — the sets a collector
// actually thinks of as "a One Piece set") get their own "Main Sets" group, sorted newest-first
// by that number and labeled with it (e.g. "Romance Dawn : OP-01") so it reads at a glance.
// Everything else — starter decks, extra/premium boosters, and the long tail of tournament/event
// promo "sets" apitcg tracks — collapses into a single "Special Sets" group instead of being
// split into its own per-prefix section; there are enough of these (dozens) that splitting them
// out just re-creates the "170+ Pokemon sets" clutter problem this whole scheme exists to avoid.
// Same "don't hand-curate every set" reasoning as Pokemon's series-based grouping either way —
// see CLAUDE.md quirk #9.
function buildOnePieceGroups(sets: OnePieceSetOption[]): SetGroup[] {
  // Grouped by what each set is (lib/onepieceSets.ts — 2026-12-15): Main Sets (OP-01…, newest first),
  // Extra & Premium Boosters, Starter Decks, Pre-Release & Release Events, then the promo and event
  // sets — every set of 5 cards or fewer shares ONE bubble (78 promo "sets" held a single card).
  const byGroup = new Map<OnePieceSetGroup, Array<{ meta: SetMeta; sortKey: number }>>()
  const add = (g: OnePieceSetGroup, meta: SetMeta, sortKey = 0) => {
    if (!byGroup.has(g)) byGroup.set(g, [])
    byGroup.get(g)!.push({ meta, sortKey })
  }
  let smallSets = 0
  let smallCards = 0
  for (const s of sets) {
    const meta: SetMeta = { name: s.name, game: 'onepiece', label: onePieceSetLabel(s) }
    // Custom sets (Admin Catalog "New Set") have no numbering — with the promo / event sets
    if (s.isCustom) { add('promo', meta); continue }
    const g = onePieceSetGroup(s)
    if (g === 'small') { smallSets++; smallCards += s.cardCount ?? 0; continue }
    const num = parseInt(s.code.replace(/^\D+/, ''), 10) || 0
    add(g, meta, num)
  }
  const groups: SetGroup[] = []
  for (const g of ['main', 'extra', 'starter', 'event', 'promo'] as const) {
    const list = byGroup.get(g) ?? []
    if (g === 'promo' && smallSets > 0) {
      list.push({ meta: { name: OP_SMALL_SETS_ID, game: 'onepiece', label: `Other promos & events (${smallSets} small sets · ${smallCards} cards)` }, sortKey: -1 })
    }
    if (!list.length) continue
    // Numbered groups newest first; the rest keep the registry's order (already newest first)
    if (g === 'main' || g === 'extra' || g === 'starter') list.sort((a, b) => b.sortKey - a.sortKey)
    groups.push({ label: OP_GROUP_LABELS[g], sets: list.map((x) => x.meta) })
  }

  groups.push({
    label: 'Unmatched',
    sets: [{ name: '__special__', game: 'onepiece', label: 'Other / Unmatched', fromInventory: true }],
  })

  return groups
}

// Builds MTG's Cardex groups from Scryfall's own `set_type` field (already fetched newest-first
// by getSetsForGame/getMtgSets — see lib/api/mtg.ts), the same "don't hand-curate hundreds of
// sets" reasoning as Pokemon's series-based grouping (CLAUDE.md quirk #9). The handful of types a
// collector actually thinks of as "a Magic set" (expansion, core, masters, commander, draft
// innovation, funny/Un-sets, promo) get their own labeled group; everything else (duel decks,
// premium decks, From the Vault, Spellbook Series, Archenemy/Planechase/Vanguard oversized-card
// products, starter sets, etc.) collapses into one "Special Sets" catch-all, same shape as One
// Piece's Main Sets/Special Sets split.
const MTG_SET_TYPE_LABELS: Record<string, string> = {
  expansion: 'Expansions',
  core: 'Core Sets',
  masters: 'Masters & Reprint Sets',
  commander: 'Commander',
  draft_innovation: 'Draft Innovation',
  funny: 'Un-Sets',
  promo: 'Promos',
}

function buildMtgGroups(sets: MtgSetOption[]): SetGroup[] {
  const officialSets = sets.filter((s) => !s.isCustom)
  const customSets = sets.filter((s) => s.isCustom)

  const byGroup = new Map<string, SetMeta[]>()
  const special: SetMeta[] = []
  for (const s of officialSets) {
    const label = MTG_SET_TYPE_LABELS[s.setType ?? '']
    if (!label) { special.push({ name: s.name, game: 'mtg' }); continue }
    if (!byGroup.has(label)) byGroup.set(label, [])
    byGroup.get(label)!.push({ name: s.name, game: 'mtg' })
  }

  const groups: SetGroup[] = Array.from(byGroup.entries()).map(([label, sets]) => ({ label, sets }))

  if (customSets.length > 0) {
    groups.push({ label: 'Custom Sets', sets: customSets.map((s) => ({ name: s.name, game: 'mtg' as const })) })
  }
  if (special.length > 0) groups.push({ label: 'Special Sets', sets: special })

  groups.push({
    label: 'Unmatched',
    sets: [{ name: '__special__', game: 'mtg', label: 'Other / Unmatched', fromInventory: true }],
  })

  return groups
}

// The games whose set list comes from their sync (catalog_meta/{game}.sets): Yu-Gi-Oh! and the
// TCGplayer-sourced games. Each set carries a type (setTypeOf() in yugioh-tcgplayer.mjs /
// tcgplayer-games.mjs — read from the set's name), which picks its Cardex group.
const META_SET_GAMES = ['yugioh', ...TCGPLAYER_SOURCED_GAMES] as const
type MetaSetGame = typeof META_SET_GAMES[number]
const isMetaSetGame = (g: string): g is MetaSetGame => (META_SET_GAMES as readonly string[]).includes(g)
function setTypeLabelsOf(game: MetaSetGame): Record<string, string> {
  return game === 'yugioh' ? YUGIOH_SET_TYPE_LABELS : TCGPLAYER_GAMES[game].setTypeLabels
}

// Groups in the order the labels are listed; a type without a label goes to the last group;
// custom sets ("New Set") after; the inventory-only bucket last
function buildSetTypeGroups(game: MetaSetGame, sets: MtgSetOption[]): SetGroup[] {
  const labels = setTypeLabelsOf(game)
  const byGroup = new Map<string, SetMeta[]>()
  for (const label of Object.values(labels)) byGroup.set(label, [])
  const fallback = Object.values(labels)[Object.values(labels).length - 1]
  const custom: SetMeta[] = []
  for (const s of sets) {
    if (s.isCustom) { custom.push({ name: s.name, game }); continue }
    byGroup.get(labels[s.setType ?? ''] ?? fallback)!.push({ name: s.name, game })
  }
  const groups: SetGroup[] = Array.from(byGroup.entries()).filter(([, v]) => v.length > 0).map(([label, v]) => ({ label, sets: v }))
  if (custom.length > 0) groups.push({ label: 'Custom Sets', sets: custom })
  groups.push({ label: 'Unmatched', sets: [{ name: '__special__', game, label: 'Other / Unmatched', fromInventory: true }] })
  return groups
}

// ── Rarity colors ─────────────────────────────────────────────────────────────

export const RARITY_COLORS: Record<string, string> = {
  Common: '#7a6a55', Uncommon: '#5f7a32', Rare: '#5d6a55',
  Super_rare: '#7a4a5a', Legendary: '#b0602a', Enchanted: '#9a5a5a', Iconic: '#a8861e',
  Epic: '#5f7360', 'Alt Art': '#a8701e', Overnumbered: '#a8701e', Ultimate: '#a8701e', Showcase: '#a8701e', Star: '#a8701e', Promo: '#7a8030', 'Event Promo': '#b5532f', Metal: '#6f6a5e',
  // One Piece: L(eader), C(ommon), UC(ommon), R(are), S(uper) R(are), T(reasure) R(are — a real
  // premium chase tier, see CARDEX_RARITY_ORDER's comment), SEC(ret rare) — "SP CARD" is a
  // further-out special/promo print tier, P/PR both promotional-card codes.
  L: '#5f7360', C: '#7a6a55', UC: '#5f7a32', R: '#5d6a55', SR: '#7a4a5a', TR: '#a8781e',
  SEC: '#b0602a', 'SP CARD': '#a8701e', P: '#7a8030', PR: '#7a8030',
  // MTG: Scryfall's `rarity` field is always lowercase.
  common: '#7a6a55', uncommon: '#5f7a32', rare: '#5d6a55', mythic: '#b0602a', special: '#7a4a5a', bonus: '#9a5a5a',
  // Pokemon — 44 real values (verified against api.pokemontcg.io/v2/rarities and the full
  // 176-set GitHub dataset), too many for a bespoke color each, so bucketed into 4 value tiers
  // instead: blue (the plain "Rare Holo" baseline, same as Rare) -> purple (the broad "holo
  // rare"-era mechanic tier: EX/GX/V/VMAX/VSTAR/ex, Prime, LEGEND, BREAK, Ultra, Double Rare,
  // ACE SPEC, ...) -> orange (harder pulls: Secret/Rainbow/Shiny/Amazing/Radiant/Illustration
  // Rare/regional exclusives) -> pink (the modern top chase tier: Special Illustration Rare,
  // Hyper Rare, Mega Hyper Rare, Mega Attack Rare). Common/Uncommon/Rare already share the
  // generic keys above. See CARDEX_RARITY_ORDER (lib/api/catalog.ts) for the same 44 values'
  // canonical sort order — that map is the source of truth for what counts as "known" at all;
  // this is purely a display color, unrelated to whether a value is safe to filter by.
  'Rare Holo': '#5d6a55',
  'Rare Holo EX': '#7a4a5a', 'Rare Holo Star': '#7a4a5a', 'Rare Holo LV.X': '#7a4a5a', LEGEND: '#7a4a5a',
  'Rare Prime': '#7a4a5a', 'Rare Ultra': '#7a4a5a', 'Rare ACE': '#7a4a5a', 'Rare BREAK': '#7a4a5a',
  'Rare Holo GX': '#7a4a5a', 'Rare Prism Star': '#7a4a5a', 'Rare Holo V': '#7a4a5a', 'Rare Holo VMAX': '#7a4a5a',
  'Classic Collection': '#7a4a5a', 'Rare Holo VSTAR': '#7a4a5a', 'Trainer Gallery Rare Holo': '#7a4a5a',
  'Double Rare': '#7a4a5a', 'Ultra Rare': '#7a4a5a', 'ACE SPEC Rare': '#7a4a5a',
  'Holo Rare V': '#7a4a5a', 'Holo Rare VMAX': '#7a4a5a', 'Holo Rare VSTAR': '#7a4a5a', 'Rare Holo ex': '#7a4a5a',
  'Rare Secret': '#b0602a', 'Rare Shining': '#b0602a', 'Rare Rainbow': '#b0602a', 'Rare Shiny': '#b0602a',
  'Rare Shiny GX': '#b0602a', 'Amazing Rare': '#b0602a', 'Radiant Rare': '#b0602a', 'Illustration Rare': '#b0602a',
  'Shiny Rare': '#b0602a', 'Shiny Ultra Rare': '#b0602a', 'Black White Rare': '#b0602a',
  'Futuristic Rare': '#b0602a', 'Pikachu Rare': '#b0602a',
  'Special Illustration Rare': '#9a5a5a', 'Hyper Rare': '#9a5a5a', 'Mega Hyper Rare': '#9a5a5a', MEGA_ATTACK_RARE: '#9a5a5a',
  // App-local correction, not a real pokemontcg.io value — see CARDEX_RARITY_ORDER's comment
  // (lib/api/catalog.ts) for why. Same top-tier pink as the rest of the modern chase tier.
  'Secret Anniversary Rare': '#9a5a5a',
}

// Games whose rarity toggle filter is wired up in the Cardex — the filter/toggle-list logic
// below (rarityFilters, hiddenRarities) is fully generic per-game, driven by CARDEX_RARITY_ORDER
// (lib/api/catalog.ts) and RARITY_LABELS_BY_GAME (lib/utils.ts), so enabling it for another game
// is just adding it here plus, if its raw rarity strings need friendlier display text or new
// CARDEX_RARITY_ORDER/RARITY_COLORS entries, filling those in — no filtering-logic changes.
// How many tiles at the top of a set count toward its loading bar (roughly a screenful at
// desktop widths), and how long to wait on them before revealing the set anyway.
const FIRST_SCREEN_ART = 40
const ART_WAIT_LIMIT_MS = 15_000

const RARITY_TOGGLE_GAMES = new Set<CatalogGame>(['riftbound', 'pokemon', 'lorcana', 'onepiece', 'mtg', 'yugioh', 'swu', 'gundam', 'fab', 'digimon', 'palworld', 'cyberpunk', 'mlp'])
const EMPTY_SET: Set<string> = new Set()

// ── Matching helpers ──────────────────────────────────────────────────────────

// ── Owned versions (the zoom view's arrows) ─────────────────────────────────────
// One price per copy, everywhere: a slab is worth PriceCharting's price for its grade (shown with
// the PriceCharting credit — docs/PriceCharting.md), a raw copy TCGplayer's. So a card owned as a
// PSA 10, a PSA 7 and a raw copy has three prices; the zoom view shows one version at a time and
// steps through them. The grid tile's hover always shows the raw price — the card itself.

export interface ZoomVersion {
  label: string                 // "PSA 10", "Raw", "Raw · Foil"
  cardId?: string               // one of your inventory copies of this version — the zoom's edit button opens it
  slab?: SlabInfo
  quantity: number
  printing?: string
  marketPrice: number
  priceEstimated?: boolean      // Cardmarket backup price (raw)
  conditionNote?: string        // a raw copy below Near Mint: its condition ("Lightly Played") — never the pricing math
  priceSource?: { label: string; url: string }  // priced from PriceCharting → the credit link
  rawEstimate?: boolean         // a slab with no sales for its grade: valued at the raw price
  // A different CARD, not another copy of this one (a badge slot's versions — a regular printing and
  // its Signature, components/badges/BadgeCards.tsx): its own picture, name, number, rarity and
  // whether you own it, shown in place of the card's while it's picked
  card?: { imageUrl: string; name: string; number: string; setName?: string; rarityLabel: string; rarityColor: string; owned: boolean }
}

const slabScore = (c: Card) => {
  const n = parseFloat(c.grade ?? '')
  return (Number.isFinite(n) ? n : 0) + (c.gradeTier === 'black' ? 0.2 : c.gradeTier === 'pristine' ? 0.1 : 0)
}

/** The collector's versions of one card, best slab first (the one the tile shows), raw last.
 *  copies = the owned inventory cards matching it; prices are the live ones Inventory shows.
 *  rawSource = the citation when the card's raw price is PriceCharting's ungraded one — shown on
 *  every version valued at that raw price (CLAUDE.md rule 39). */
export function ownedVersions(
  copies: Card[], gradedSources: Record<string, GradedSource>, gradedOn: boolean,
  rawPrice: number, rawEstimated: boolean, rawSource?: { label: string; url: string },
): ZoomVersion[] {
  const groups = new Map<string, Card[]>()
  for (const c of copies) groups.set(cardIdentityKey(c), [...(groups.get(cardIdentityKey(c)) ?? []), c])
  return Array.from(groups.values())
    .map((lots) => {
      const rep = lots[0]
      const quantity = lots.reduce((s, c) => s + c.quantity, 0)
      const printing = printingText(rep) || undefined
      const price = rep.currentPrice ?? rawPrice
      if (rep.gradingCompany) {
        const source = gradedOn ? gradedSources[rep.id] : undefined
        const v: ZoomVersion = {
          label: slabName(rep), cardId: rep.id, slab: bestSlab([rep]), quantity, printing, marketPrice: price,
          ...(source ? { priceSource: { label: gradedLabel(source.key), url: source.url } } : { rawEstimate: gradedOn && Boolean(rep.apiId), ...(rawSource && { priceSource: rawSource }) }),
        }
        return { score: slabScore(rep), v }
      }
      // "Raw", or "Raw · LP" for a copy below Near Mint (worth less: lib/pricing.ts conditionPrice);
      // the printing is added only when raw copies come in more than one (below)
      const cond = conditionFactor(rep) !== 1 ? CONDITION_SHORT[rep.condition] : ''
      const extra = [rep.isFoil && !printing ? 'Foil' : '', printing ?? ''].filter(Boolean).join(' · ')
      const conditionNote = cond ? CONDITION_LABELS[rep.condition] : undefined
      const v: ZoomVersion = { label: cond ? `Raw · ${cond}` : 'Raw', cardId: rep.id, quantity, printing, marketPrice: rep.currentPrice ?? conditionPrice(rawPrice, rep), priceEstimated: rawEstimated, conditionNote, ...(rawSource && { priceSource: rawSource }) }
      return { score: -1, v, extra }
    })
    .sort((a, b) => b.score - a.score)
    .map((x, _i, all) => {
      // Two raw versions (a normal and a foil copy — priced differently) are told apart by printing
      const raws = all.filter((y) => !y.v.slab)
      if (!x.v.slab && raws.length > 1 && 'extra' in x && x.extra) return { ...x.v, label: `${x.v.label} · ${x.extra}` }
      return x.v
    })
}

function getOwnedInfo(
  catalogCard: CatalogCard,
  ownedCards: Card[],
  game: Game,
): { owned: boolean; quantity: number; ownedFoil: boolean; slab?: SlabInfo; copies?: Card[] } {
  const matches = ownedCards.filter((c) => {
    if (c.apiId) return c.apiId === catalogCard.id
    if (game === 'riftbound') return c.setCode === catalogCard.setCode && c.number === catalogCard.number
    if (game === 'lorcana') return c.set === catalogCard.setName && c.number === catalogCard.number
    // Pokemon: unlike Riftbound, a catalog number never has multiple docs sharing it (no
    // alt-art/overnumbered variant scheme) — a plain setName+number fallback match is safe.
    if (game === 'pokemon') return c.set === catalogCard.setName && c.number === catalogCard.number
    // One Piece: same reasoning as Pokemon — each print variant (base, Parallel, a 2nd/3rd
    // Parallel art) is a fully separate catalog id already (see catalog-sync.mjs's
    // downloadOnePiece()), so a plain setName+number fallback can only ever land on one of them
    // per number... except when a base card AND its Parallel share the same bare number, which
    // they do. Card.number here is the same value the search dropdown fills in from result.number
    // (also just the bare digits, no variant marker), so this fallback — only ever hit for a
    // manually-typed card with no apiId — has the same "collapses onto the base card" limitation
    // Riftbound's number-only fallback has; always add via the search dropdown to avoid it.
    if (game === 'onepiece') return c.set === catalogCard.setName && c.number === catalogCard.number
    // MTG: same reasoning as Pokemon/One Piece — a different art/printing of the same card
    // always gets its own distinct collector number as a separate Scryfall object (finish
    // — foil vs. nonfoil — is a price field on that one object, not a second catalog id the way
    // Riftbound's variants are), so a bare setName+number fallback can't collapse two real
    // printings onto one Cardex slot.
    if (game === 'mtg') return c.set === catalogCard.setName && c.number === catalogCard.number
    // Yu-Gi-Oh!: rarity versions share a printed number (MAMS-EN001 as Ultra / Starlight / Extended
    // Art), so a card without apiId can't be told apart by number — match by name too
    if (game === 'yugioh') return c.set === catalogCard.setName && c.number === catalogCard.number && c.name === catalogCard.name
    // The TCGplayer-sourced games: versions share a number too (Hyperspace, parallels, alternate
    // arts) — same rule
    if (isTcgplayerSourced(game)) return c.set === catalogCard.setName && c.number === catalogCard.number && c.name === catalogCard.name
    return false
  })
  return {
    owned: matches.length > 0,
    quantity: matches.reduce((s, c) => s + c.quantity, 0),
    // Every owned copy is foil → show the foil price, matching what Inventory shows for them.
    ownedFoil: matches.length > 0 && matches.every((c) => c.isFoil),
    slab: bestSlab(matches),
    copies: matches,
  }
}

// ── Graded slabs ──────────────────────────────────────────────────────────────

export type { SlabInfo }

// The best graded copy among the owned ones (highest numeric grade), so the tile shows the slab
// you'd actually show off. Undefined when no owned copy is graded.
export function bestSlab(cards: Card[]): SlabInfo | undefined {
  let best: SlabInfo | undefined
  let bestN = -1
  for (const c of cards) {
    if (!c.gradingCompany) continue
    const n = parseFloat(c.grade ?? '')
    const score = Number.isFinite(n) ? n : 0
    // A Black Label / Pristine 10 outranks a plain 10
    const tierBonus = c.gradeTier === 'black' ? 0.2 : c.gradeTier === 'pristine' ? 0.1 : 0
    if (!best || score + tierBonus > bestN) {
      best = { company: c.gradingCompany, grade: c.grade ?? '', cert: c.certNumber, tier: c.gradeTier ?? null, subgrades: c.subgrades, printing: printingText(c) || undefined }
      bestN = score + tierBonus
    }
  }
  return best
}

// Grid-tile slab treatment: drawn over the normal full-size card art. A thin clear-acrylic rim and
// sheen, plus a see-through grade banner across the top that fills in when the tile is hovered
// (the tile's root carries `group`).
export function SlabTileOverlay({ slab }: { slab: SlabInfo }) {
  const label = slabStyle(slab.company, slab.grade, slab.tier)
  return (
    <>
      <div
        className="absolute inset-0 rounded-lg pointer-events-none"
        style={{
          boxShadow: 'inset 0 0 0 2px rgba(255,255,255,0.75), inset 0 0 0 3px rgba(120,130,145,0.45)',
          background: 'linear-gradient(135deg, rgba(255,255,255,0.28) 0%, rgba(255,255,255,0) 32%, rgba(255,255,255,0) 68%, rgba(255,255,255,0.14) 100%)',
        }}
      />
      <div
        className="absolute top-[0.1875rem] inset-x-[0.1875rem] flex items-center justify-between px-1.5 rounded-t-[0.375rem] font-black leading-none pointer-events-none transition-opacity duration-200 opacity-60 backdrop-blur-[2px] group-hover:opacity-100"
        style={{
          height: '14%',
          fontSize: 'clamp(8px, 9cqw, 14px)',
          backgroundColor: label.bg + 'cc',
          color: label.fg,
          borderBottom: `2px solid ${label.accent}`,
        }}
      >
        <span style={{ color: label.accent }} className="tracking-wide">{slab.company}</span>
        {slab.grade && <span>{slab.grade}</span>}
      </div>
    </>
  )
}

// ── Search filtering ─────────────────────────────────────────────────────────

// Plain substring match against name (and collector number, so "#42" or "42" also works) —
// deliberately simpler than AddCardDialog's ranked search (lib/api/cardSearch.ts), since this filters
// a set that's already small (one set's worth of cards, or one personal collection) rather than
// searching the whole catalog for a dropdown.
function matchesSearch(query: string, name: string, number: string): boolean {
  const q = query.trim().toLowerCase()
  if (!q) return true
  return name.toLowerCase().includes(q) || number.toLowerCase().includes(q.replace(/^#/, ''))
}

// ── Page ──────────────────────────────────────────────────────────────────────

// A friend's full Cardex inside their profile (ProfilePage.tsx): their shared cards (no prices or
// purchase info) drive ownership, read-only — no header, no Personalized Collections, no adding,
// no prices, and it leaves the page's URL alone.
const NO_CARDS: Card[] = []

// Catalog sets fetched this session (and prefetched neighbours): `${game}:${setName}` → the request,
// then its cards once they arrive — so revisiting or switching to a prefetched set needs no wait.
const cardexCache = new Map<string, { promise: Promise<CatalogCard[]> } | { cards: CatalogCard[] }>()
function fetchCardexSet(game: CatalogGame, setName: string): Promise<CatalogCard[]> {
  const key = `${game}:${setName}`
  const hit = cardexCache.get(key)
  if (hit) return 'cards' in hit ? Promise.resolve(hit.cards) : hit.promise
  const promise = fetch(`/api/cardex?game=${baseGameOf(game)}&set=${encodeURIComponent(setName)}${game === 'pokemon-jp' ? '&lang=ja' : ''}`)
    .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
    .then((cards: CatalogCard[]) => { cardexCache.set(key, { cards }); return cards })
    .catch((e) => { cardexCache.delete(key); throw e })
  cardexCache.set(key, { promise })
  return promise
}

// The picker lives in the staff portal, which has its own sign-in — the collector sign-in check
// would send staff to the collector login page
function MaybeAuthGuard({ guard, children }: { guard: boolean; children: React.ReactNode }) {
  return guard ? <AuthGuard>{children}</AuthGuard> : <>{children}</>
}

export interface CardexViewer {
  cards: Card[]   // a friend's copies, with currentPrice filled in by the profile (fetchCardPrices)
  graded?: Record<string, GradedSource>   // which of them are priced from PriceCharting (the credit)
  gradedOn?: boolean
}

// A friend's Cardex: their slabs' PriceCharting sources, in place of your own store's (keyed by
// your card ids, so a friend's slab would read as "Raw est.")
const ViewerGraded = createContext<{ sources: Record<string, GradedSource>; on: boolean } | null>(null)

// The Cardex as a card picker (the staff portal's badge editor): one game, every card in full
// colour, click to select, Shift+Click to select a range. No owned state, prices, adding or URL.
export interface CardexPicker {
  game: Game
  /** The games to switch between (the Creator Studio offers all of them); unset = just `game` */
  games?: Game[]
  selected: Set<string>
  /** `on`: whether these cards should end up selected; `game`: the game they're from */
  onSelect: (cards: CatalogCard[], on: boolean, game: Game) => void
  /** Told which game is showing (and again on every switch) */
  onGame?: (game: Game) => void
}

export default function CardexPage(props: { viewer?: CardexViewer; picker?: CardexPicker } = {}) {
  const v = props.viewer
  // Only a friend's view brings its own sources; your own (profile or Cardex) reads the store's
  const graded = useMemo(() => (v?.graded ? { sources: v.graded, on: v.gradedOn ?? false } : null), [v])
  return <ViewerGraded.Provider value={graded}><CardexPageBody {...props} /></ViewerGraded.Provider>
}

function CardexPageBody({ viewer, picker }: { viewer?: CardexViewer; picker?: CardexPicker } = {}) {
  // Just the two things it reads — the whole store re-rendered this page (and every tile) on each
  // price-load step (2026-11-30)
  const storeCards = useStore((s) => s.cards)
  const storeTracked = useStore((s) => s.trackedGames)
  const readOnly = !!viewer || !!picker
  const cards = picker ? NO_CARDS : viewer?.cards ?? storeCards
  const viewerGames = useMemo(() => {
    if (picker) return picker.games?.length ? picker.games : [picker.game]
    if (!viewer) return null
    const games = Array.from(new Set(viewer.cards.map((c) => c.game)))
    return games.length ? games : DEFAULT_TRACKED_GAMES
  }, [viewer, picker])
  const trackedGames = viewerGames ?? storeTracked

  // Deep-link support — e.g. clicking a "Card Unlocked" toast navigates to
  // /cardex?game=riftbound&set=Secret+Garden. Read once; a mid-session change to the URL isn't
  // expected to re-drive the page (the user is already browsing at that point).
  const searchParams = useSearchParams()
  const urlGame = readOnly ? null : searchParams.get('game')
  const urlSet = readOnly ? null : searchParams.get('set')
  // ?card=<inventory card id> ("View in Cardex" on a card's detail page): go to that card once its
  // set is on screen. One-shot — cleared when used, and dropped from the URL by the mirror below.
  const urlCard = useRef(readOnly ? null : searchParams.get('card'))

  // Starts on the deep-linked game if there is one, else the first game this user tracks
  // (trackedGames is already hydrated from localStorage by the time this first renders).
  const [activeGame, setActiveGame] = useState<CatalogGame | 'personal'>(
    picker ? picker.game : isCatalogGame(urlGame) || urlGame === 'personal' ? urlGame : trackedGames[0],
  )
  const [activeSet, setActiveSet] = useState<SetMeta>(PLACEHOLDER_SET)
  const [catalogCards, setCatalogCards] = useState<CatalogCard[]>([])
  const [loading, setLoading] = useState(false)
  // Which game+set `catalogCards` currently belongs to — lets the grid keep showing the loader
  // until the active set's cards have actually arrived, rather than flashing "No cards found"
  // for the render between picking a set and its fetch starting.
  const [loadedSetKey, setLoadedSetKey] = useState('')
  // Card-art progress for the first screen of a freshly opened set: which of those images have
  // actually finished downloading (or failed), keyed to the set they belong to. The set stays
  // behind the logo loader + a real progress bar until they're in, then is revealed once
  // (`revealedSetKey`) — later search/rarity filtering never re-hides it.
  const [artDone, setArtDone] = useState<{ key: string; ids: Set<string> }>({ key: '', ids: new Set() })
  const [revealedSetKey, setRevealedSetKey] = useState('')
  const lastPicked = useRef<string | null>(null) // picker: the last clicked card, for Shift+Click ranges
  // The isolated "zoom" view a plain click on a tile opens — see CardZoomOverlay below. Holding
  // the clicked tile's own bounding rect here (captured at click time) is what lets the overlay
  // fly the card from wherever it actually was in the grid rather than a fixed spot.
  const [zoomCard, setZoomCard] = useState<ZoomCardData | null>(null)
  useScrollLock(zoomCard !== null)
  function openZoom(el: HTMLElement, data: Omit<ZoomCardData, 'originRect'>) {
    // Besides an explicit Battlefield flag, any tile whose loaded art is wider than tall is a
    // landscape card (covers inventory and Personal Collections tiles, which carry no cardType).
    const img = el.querySelector('img')
    const wideArt = !!img && img.naturalWidth > img.naturalHeight
    setZoomCard({ ...data, landscape: data.landscape || wideArt, originRect: el.getBoundingClientRect() })
  }
  // Shift+Click / double-tap on a catalog tile → the same Add Card dialog Inventory uses, opened
  // on that card
  const [addPrefill, setAddPrefill] = useState<CardSearchResult | null>(null)
  const [searchQuery, setSearchQuery] = useState('')
  // What the search box searches: the set that's showing, or every set in the game
  const [searchScope, setSearchScope] = useState<'set' | 'game'>('set')
  // The whole-game search's cards, for the query and game they answer (undefined = on its way)
  const [gameResults, setGameResults] = useState<{ key: string; cards: CatalogCard[] | null } | undefined>(undefined)
  // Riftbound-only rarity toggle filter — persists across sets/tabs on purpose (switching from
  // Origins to Spiritforged with "Alt Art" toggled off should keep it off), so this isn't reset
  // alongside searchQuery. A rarity in this set is hidden; empty set means nothing's hidden.
  const [hiddenRarities, setHiddenRarities] = useState<Set<string>>(new Set())
  const [groupsByGame, setGroupsByGame] = useState(EMPTY_GROUPS_BY_GAME)
  const [registryLoading, setRegistryLoading] = useState(true)
  const [pokemonSetsLoading, setPokemonSetsLoading] = useState(true)
  const [jpSetsLoading, setJpSetsLoading] = useState(true)
  const [onepieceSetsLoading, setOnepieceSetsLoading] = useState(true)
  const [mtgSetsLoading, setMtgSetsLoading] = useState(true)
  // Per game: is its synced set list (catalog_meta) still loading
  const [metaSetsLoading, setMetaSetsLoading] = useState<Record<MetaSetGame, boolean>>(
    () => Object.fromEntries(META_SET_GAMES.map((g) => [g, true])) as Record<MetaSetGame, boolean>)

  // The set picker is a two-level tree: pick a category (an era/product group, e.g. "Scarlet &
  // Violet" or "Main Sets") first, then pick a set from just that category's list — replacing an
  // earlier design that rendered every group's sets expanded all at once (170+ pill buttons for
  // Pokemon alone, most of the page spent scrolling past sets before reaching the actual grid).
  // Remembered per game so switching from Pokemon to Riftbound and back doesn't reset which era
  // you were browsing.
  const [activeCategoryByGame, setActiveCategoryByGame] = useState<Partial<Record<CatalogGame, string>>>({})

  // Only the very first successful group fetch (whichever game it's for) gets to pick the
  // initial active set — otherwise the lorcana/riftbound registry fetch and the Pokemon live-set
  // fetch (which run independently, and can resolve in either order) would race to overwrite
  // each other's default selection. Starts pre-claimed when a deep-link game is present, so none
  // of the four generic pickers below fire — the dedicated effect further down handles picking
  // the actual set (by name, or falling back to the Special bucket) once that game's groups load.
  const initialSetPicked = useRef(isCatalogGame(urlGame))
  // Nothing to apply without a deep link — and claimed up front then, because the page writes its
  // own ?game=&set= into the URL as you browse (see below), which must not re-trigger this.
  const urlSetApplied = useRef(!isCatalogGame(urlGame))

  // "Personalized Collections" isn't a catalog game — fall back to a safe key for the
  // catalog-indexed lookups below (groupsByGame, GAME_COLORS), none of which actually get
  // rendered while that tab is active.
  const catalogGame: CatalogGame = activeGame === 'personal' ? 'lorcana' : activeGame
  const onPickerGame = picker?.onGame
  useEffect(() => { onPickerGame?.((catalogGame === 'pokemon-jp' ? 'pokemon' : catalogGame) as Game) }, [catalogGame, onPickerGame])
  // The real game behind the tab (Japanese Pokémon → 'pokemon') — what pricing, rarity labels,
  // eBay search and ownership matching go by.
  const baseGame = baseGameOf(catalogGame)
  const japanese = catalogGame === 'pokemon-jp'
  const gameColor = activeGame === 'personal' ? '#7a5230' : GAME_COLORS[baseGame]

  // Load Lorcana/Riftbound set groups from the registry once on mount.
  useEffect(() => {
    let stale = false
    fetch('/api/set-registry')
      .then((r) => (r.ok ? r.json() : null))
      .then((data: SetRegistryResponse | null) => {
        if (stale || !data) return
        const built = buildGroupsByGame(data)
        setGroupsByGame((g) => ({ ...g, ...built }))
        if (!initialSetPicked.current && (activeGame === 'lorcana' || activeGame === 'riftbound')) {
          const first = built[activeGame][0]
          setActiveSet(first?.sets[0] ?? PLACEHOLDER_SET)
          if (first) setActiveCategoryByGame((c) => ({ ...c, [activeGame]: first.label }))
          initialSetPicked.current = true
        }
      })
      .catch(() => {})
      .finally(() => { if (!stale) setRegistryLoading(false) })
    return () => { stale = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Load Pokemon's set list (live api.pokemontcg.io data, same endpoint AddCardDialog uses) once
  // on mount and derive Cardex groups from it client-side — see buildPokemonGroups() above for
  // why this doesn't need a registry entry per set the way Lorcana/Riftbound do.
  useEffect(() => {
    // Only the games this person tracks (the Cardex shows tabs for those alone)
    if (!trackedGames.includes('pokemon')) { setPokemonSetsLoading(false); return }
    let stale = false
    fetch('/api/sets?game=pokemon')
      .then((r) => (r.ok ? r.json() : []))
      .then((sets: PokemonSetOption[]) => {
        if (stale) return
        const built = buildPokemonGroups(sets)
        setGroupsByGame((g) => ({ ...g, pokemon: built }))
        if (!initialSetPicked.current && activeGame === 'pokemon') {
          setActiveSet(built[0]?.sets[0] ?? PLACEHOLDER_SET)
          if (built[0]) setActiveCategoryByGame((c) => ({ ...c, pokemon: built[0].label }))
          initialSetPicked.current = true
        }
      })
      .catch(() => {})
      .finally(() => { if (!stale) setPokemonSetsLoading(false) })
    return () => { stale = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Japanese Pokémon's set list (catalog_meta/pokemon-jp, written by its sync) — grouped by era.
  useEffect(() => {
    // Only the games this person tracks (the Cardex shows tabs for those alone)
    if (!trackedGames.includes('pokemon')) { setJpSetsLoading(false); return }
    let stale = false
    fetch('/api/sets?game=pokemon&lang=ja')
      .then((r) => (r.ok ? r.json() : []))
      .then((sets: PokemonSetOption[]) => {
        if (stale) return
        const built = buildPokemonGroups(sets, 'pokemon-jp')
        setGroupsByGame((g) => ({ ...g, 'pokemon-jp': built }))
        if (!initialSetPicked.current && activeGame === 'pokemon-jp') {
          setActiveSet(built[0]?.sets[0] ?? PLACEHOLDER_SET)
          if (built[0]) setActiveCategoryByGame((c) => ({ ...c, 'pokemon-jp': built[0].label }))
          initialSetPicked.current = true
        }
      })
      .catch(() => {})
      .finally(() => { if (!stale) setJpSetsLoading(false) })
    return () => { stale = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Load One Piece's set list (registry-backed — see /api/sets?game=onepiece via
  // lib/api/onepiece.ts's getOnePieceSets()) once on mount and derive Cardex groups from it
  // client-side — see buildOnePieceGroups() above.
  useEffect(() => {
    // Only the games this person tracks (the Cardex shows tabs for those alone)
    if (!trackedGames.includes('onepiece')) { setOnepieceSetsLoading(false); return }
    let stale = false
    fetch('/api/sets?game=onepiece')
      .then((r) => (r.ok ? r.json() : []))
      .then((sets: OnePieceSetOption[]) => {
        if (stale) return
        const built = buildOnePieceGroups(sets)
        setGroupsByGame((g) => ({ ...g, onepiece: built }))
        if (!initialSetPicked.current && activeGame === 'onepiece') {
          setActiveSet(built[0]?.sets[0] ?? PLACEHOLDER_SET)
          if (built[0]) setActiveCategoryByGame((c) => ({ ...c, onepiece: built[0].label }))
          initialSetPicked.current = true
        }
      })
      .catch(() => {})
      .finally(() => { if (!stale) setOnepieceSetsLoading(false) })
    return () => { stale = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Load MTG's set list (live api.scryfall.com/sets data, same endpoint AddCardDialog uses) once
  // on mount and derive Cardex groups from it client-side — see buildMtgGroups() above for why
  // this doesn't need a registry entry per set the way Lorcana/Riftbound do.
  useEffect(() => {
    // Only the games this person tracks (the Cardex shows tabs for those alone)
    if (!trackedGames.includes('mtg')) { setMtgSetsLoading(false); return }
    let stale = false
    fetch('/api/sets?game=mtg')
      .then((r) => (r.ok ? r.json() : []))
      .then((sets: MtgSetOption[]) => {
        if (stale) return
        const built = buildMtgGroups(sets)
        setGroupsByGame((g) => ({ ...g, mtg: built }))
        if (!initialSetPicked.current && activeGame === 'mtg') {
          setActiveSet(built[0]?.sets[0] ?? PLACEHOLDER_SET)
          if (built[0]) setActiveCategoryByGame((c) => ({ ...c, mtg: built[0].label }))
          initialSetPicked.current = true
        }
      })
      .catch(() => {})
      .finally(() => { if (!stale) setMtgSetsLoading(false) })
    return () => { stale = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Yu-Gi-Oh!'s and the TCGplayer-sourced games' set lists (catalog_meta/{game}, written by their
  // syncs) → their Cardex groups. Only the games this user tracks are fetched.
  useEffect(() => {
    let stale = false
    const done = (g: MetaSetGame) => { if (!stale) setMetaSetsLoading((m) => ({ ...m, [g]: false })) }
    for (const game of META_SET_GAMES) {
      if (!trackedGames.includes(game)) { done(game); continue }
      fetch(`/api/sets?game=${game}`)
        .then((r) => (r.ok ? r.json() : []))
        .then((sets: MtgSetOption[]) => {
          if (stale) return
          const built = buildSetTypeGroups(game, sets)
          setGroupsByGame((g) => ({ ...g, [game]: built }))
          if (!initialSetPicked.current && activeGame === game) {
            setActiveSet(built[0]?.sets[0] ?? PLACEHOLDER_SET)
            if (built[0]) setActiveCategoryByGame((c) => ({ ...c, [game]: built[0].label }))
            initialSetPicked.current = true
          }
        })
        .catch(() => {})
        .finally(() => done(game))
    }
    return () => { stale = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Resolves a deep-linked ?game=&set= once that game's groups have finished loading. Looks for
  // an exact-name match among registered sets first; a card added under a set name the catalog
  // doesn't recognize (not yet synced, or genuinely custom) instead lands in that game's
  // inventory-only Special bucket, same as it does when browsing normally. Also force-opens the
  // containing group if it defaults to collapsed (Promos/Special Sets/etc.), so the picked set's
  // pill is actually visible rather than hidden under a collapsed header.
  useEffect(() => {
    if (!isCatalogGame(urlGame) || urlGame !== activeGame || urlSetApplied.current) return
    const groups = groupsByGame[urlGame]
    if (groups.length === 0) return // this game's groups haven't loaded yet
    urlSetApplied.current = true

    let chosen: SetMeta | null = null
    let chosenGroupLabel: string | null = null
    if (urlSet) {
      for (const g of groups) {
        const found = g.sets.find((s) => !s.fromInventory && s.name === urlSet)
        if (found) { chosen = found; chosenGroupLabel = g.label; break }
      }
      if (!chosen) {
        for (const g of groups) {
          const special = g.sets.find((s) => s.fromInventory)
          if (special) { chosen = special; chosenGroupLabel = g.label; break }
        }
      }
    }
    if (!chosen) { chosen = groups[0]?.sets[0] ?? null; chosenGroupLabel = groups[0]?.label ?? null }

    setActiveSet(chosen ?? PLACEHOLDER_SET)
    if (chosenGroupLabel) {
      setActiveCategoryByGame((c) => ({ ...c, [urlGame]: chosenGroupLabel! }))
    }
  }, [urlGame, urlSet, activeGame, groupsByGame])

  // Mirror the current game + set into the URL (?game=&set=), so a refresh lands back on the same
  // set through the deep-link path above instead of resetting to the game's first set. Waits for
  // a deep link to be resolved first, so it never overwrites one with the placeholder set.
  useEffect(() => {
    if (readOnly) return
    if (activeGame !== 'personal' && !activeSet.name) return
    if (!urlSetApplied.current) return
    const params = new URLSearchParams(window.location.search)
    params.set('game', activeGame)
    params.delete('card')
    if (activeGame === 'personal') params.delete('set')
    else params.set('set', activeSet.name)
    const next = `${window.location.pathname}?${params}`
    if (next !== window.location.pathname + window.location.search) {
      window.history.replaceState(window.history.state, '', next)
    }
  }, [activeGame, activeSet, readOnly])

  const knownSets = useMemo(() => {
    const s = new Set<string>()
    for (const g of groupsByGame[catalogGame]) {
      for (const set of g.sets) if (!set.fromInventory) s.add(set.name)
    }
    return s
  }, [groupsByGame, catalogGame])

  // Cards for the active game from inventory
  // English and Japanese Pokémon are separate Cardexes — each only counts its own language's cards.
  const gameCards = useMemo(
    () => cards.filter((c) => c.game === baseGame && (baseGame !== 'pokemon' || (c.language === 'ja') === japanese)),
    [cards, baseGame, japanese],
  )

  // Special bucket: inventory cards whose set is NOT in the known catalog sets
  const specialCards = useMemo(
    () => gameCards.filter((c) => !knownSets.has(c.set)),
    [gameCards, knownSets],
  )

  // Fetch catalog when set changes (skip for inventory-only buckets, the Personalized
  // Collections tab, or before sets have loaded)
  useEffect(() => {
    if (activeGame === 'personal' || !activeSet.name || activeSet.fromInventory) {
      // Explicit setLoading(false) here matters: switching to a fromInventory set while a
      // previous real-set fetch is still in flight leaves `loading` stuck true forever
      // otherwise — that fetch's own cleanup marks itself `stale` (correctly suppressing its
      // stale setCatalogCards), which also suppresses its `finally`'s setLoading(false), and
      // this branch never sets it itself. Reproduces trivially for any game whose only group is
      // "Special" (e.g. One Piece before its first sync populates the registry) — every set
      // click lands here, so a slow prior request's dangling `loading=true` never gets undone.
      setCatalogCards([])
      setLoading(false)
      setLoadedSetKey(`${activeGame}:${activeSet.name}`)
      return
    }
    const key = `${activeGame}:${activeSet.name}`
    // Seen this session (or prefetched): show it at once, no request
    const cached = cardexCache.get(key)
    if (cached && 'cards' in cached) {
      setCatalogCards(cached.cards)
      setLoading(false)
      setLoadedSetKey(key)
      return
    }
    let stale = false // rapid set switching: ignore responses for a set we've left
    setLoading(true)
    setCatalogCards([])
    fetchCardexSet(activeGame, activeSet.name)
      .then((cards) => { if (!stale) setCatalogCards(cards) })
      .catch(() => {})
      .finally(() => { if (!stale) { setLoading(false); setLoadedSetKey(key) } })
    return () => { stale = true }
  }, [activeGame, activeSet])

  // Once a set has loaded, quietly fetch the other sets in its group (small JSON, cached by the CDN)
  // so switching between them is instant
  useEffect(() => {
    if (loading || activeGame === 'personal' || !activeSet.name) return
    const group = groupsByGame[activeGame]?.find((g) => g.sets.some((x) => x.name === activeSet.name))
    if (!group) return
    const t = setTimeout(() => {
      for (const set of group.sets) if (!set.fromInventory && set.name !== activeSet.name) fetchCardexSet(activeGame, set.name).catch(() => {})
    }, 600)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, activeGame, activeSet])

  // A search left over from a previous set/game is almost never what you want on the next one.
  // A whole-game search stays when you pick a set (you might be browsing from its results), but
  // not when you change game.
  const scopeRef = useRef(searchScope)
  scopeRef.current = searchScope
  useEffect(() => { if (scopeRef.current === 'set') setSearchQuery('') }, [activeSet])
  useEffect(() => { setSearchQuery('') }, [activeGame])

  // Whole-game search: every set's matching cards from the server, a moment after typing stops
  const gameQuery = searchScope === 'game' && activeGame !== 'personal' ? searchQuery.trim() : ''
  const gameSearchKey = gameQuery.length >= 2 ? `${activeGame}:${gameQuery.toLowerCase()}` : ''
  useEffect(() => {
    if (!gameSearchKey || activeGame === 'personal') return
    let stale = false
    const t = setTimeout(() => {
      fetch(`/api/cardex?game=${baseGameOf(activeGame)}&q=${encodeURIComponent(gameQuery)}${activeGame === 'pokemon-jp' ? '&lang=ja' : ''}`)
        .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
        .then((cards: CatalogCard[]) => { if (!stale) setGameResults({ key: gameSearchKey, cards }) })
        .catch(() => { if (!stale) setGameResults({ key: gameSearchKey, cards: null }) })
    }, 250)
    return () => { stale = true; clearTimeout(t) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gameSearchKey])

  // If the active game isn't one this user tracks (tracked games changed after this page first
  // rendered — e.g. the Firestore preference load landed with a different list than the
  // localStorage cache had — or a deep link pointed at an untracked game), move to the first
  // tracked game. Waits for that game's set list to finish loading so switchGame() has real
  // groups to pick from, and claims initialSetPicked first so none of the mount-time fetch
  // effects above (which captured the *original* activeGame) can overwrite the choice afterward.
  useEffect(() => {
    if (activeGame === 'personal' || trackedGames.includes(baseGameOf(activeGame))) return
    const target = trackedGames[0]
    const targetLoading = target === 'pokemon' ? pokemonSetsLoading : target === 'onepiece' ? onepieceSetsLoading : target === 'mtg' ? mtgSetsLoading : isMetaSetGame(target) ? metaSetsLoading[target] : registryLoading
    if (targetLoading) return
    initialSetPicked.current = true
    switchGame(target)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeGame, trackedGames, pokemonSetsLoading, onepieceSetsLoading, mtgSetsLoading, metaSetsLoading, registryLoading])

  function switchGame(game: CatalogGame | 'personal') {
    setActiveGame(game)
    if (game === 'personal') return
    const groups = groupsByGame[game]
    // Restore whichever category was last active for this game, if it still exists; otherwise
    // fall back to the first one. Lets switching Pokemon -> Riftbound -> back to Pokemon land on
    // the same era instead of resetting to the top every time.
    const remembered = activeCategoryByGame[game]
    const group = groups.find((g) => g.label === remembered) ?? groups[0]
    setActiveSet(group?.sets[0] ?? PLACEHOLDER_SET)
    if (group) setActiveCategoryByGame((c) => ({ ...c, [game]: group.label }))
  }

  function selectCategory(label: string) {
    setActiveCategoryByGame((c) => ({ ...c, [catalogGame]: label }))
    const group = groupsByGame[catalogGame].find((g) => g.label === label)
    setActiveSet(group?.sets[0] ?? PLACEHOLDER_SET)
  }

  function toggleRarity(rarity: string) {
    setHiddenRarities((prev) => {
      const next = new Set(prev)
      if (next.has(rarity)) next.delete(rarity)
      else next.add(rarity)
      return next
    })
  }

  // Enrich catalog cards with owned status, and the displayed price from the same rule (and the
  // Inventory and Portfolio use — see lib/pricing.ts.
  const enriched = useMemo(
    () => catalogCards.map((cc) => {
      // Picker: everything shown in full (it's for choosing, not tracking)
      const owned = picker ? { owned: true, quantity: 0, ownedFoil: false } : getOwnedInfo(cc, gameCards, baseGame)
      // A friend's Cardex too: a card's market price is the shared catalog's, never what they paid
      return { ...cc, ...owned, marketPrice: nearMintPrice(baseGame, cc, { isFoil: owned.ownedFoil }) }
    }),
    [catalogCards, gameCards, baseGame, picker],
  )

  // Progress is always against the full set, not the filtered search view.
  const ownedCount = enriched.filter((c) => c.owned).length
  const totalCount = enriched.length
  const pct = totalCount > 0 ? Math.round((ownedCount / totalCount) * 100) : 0

  // Every distinct rarity actually present in the active set, not a fixed list — a hardcoded
  // list silently lets anything outside it become permanently un-hideable (this shipped broken
  // once for Riftbound: Rune cards carry TCGPlayer-sourced "Showcase"/"Promo" rarity values that
  // were never in the original fixed toggle array, so no toggle could ever hide them). Known
  // values sort first by CARDEX_RARITY_ORDER's shared priority map (lib/api/catalog.ts);
  // anything else present sorts after, alphabetically, so a genuinely new/unexpected rarity (a
  // future set's new tier before this app has been updated for it) shows up as a toggle instead
  // of silently bypassing the filter.
  // Whole-game search in progress (results undefined while on the way, null if it failed)
  const gameSearching = !!gameSearchKey
  const gameCardsReady = gameSearching && gameResults?.key === gameSearchKey ? gameResults.cards : undefined

  // A set's own order when staff saved one (Admin Catalog → Rarity groups, lib/rarityOrder.ts) — the whole-game
  // search spans sets, so it keeps the shared order
  const { order: rarityOrder } = useRarityOrder(appDb, catalogGame)
  const rarityFilters = useMemo(() => {
    if (!RARITY_TOGGLE_GAMES.has(baseGame)) return []
    const present = new Set((gameCardsReady ?? enriched).map((c) => c.rarity).filter((r): r is string => !!r))
    return sortRarities(Array.from(present), gameCardsReady ? undefined : rarityOrder[activeSet.name])
  }, [baseGame, enriched, gameCardsReady, rarityOrder, activeSet.name])

  // The set's grid filters a beat behind the typing (useDeferredValue), so the search box never waits
  // on hundreds of tiles redrawing
  const deferredSearch = useDeferredValue(searchQuery)
  const filteredEnriched = useMemo(() => {
    let list = enriched
    if (deferredSearch.trim()) list = list.filter((c) => matchesSearch(deferredSearch, c.name, c.number))
    if (RARITY_TOGGLE_GAMES.has(baseGame) && hiddenRarities.size > 0) list = list.filter((c) => !hiddenRarities.has(c.rarity))
    return list
  }, [enriched, deferredSearch, baseGame, hiddenRarities])

  // The whole-game search's results, owned/priced like the set grid, grouped by set in the order
  // the set picker lists them (sets it doesn't list go last)
  const gameSearchGroups = useMemo(() => {
    if (!gameCardsReady) return []
    const order = new Map<string, number>()
    for (const g of groupsByGame[catalogGame] ?? []) for (const set of g.sets) if (!order.has(set.name)) order.set(set.name, order.size)
    const bySet = new Map<string, (CatalogCard & { owned: boolean; quantity: number; ownedFoil: boolean; slab?: SlabInfo; marketPrice: number })[]>()
    for (const cc of gameCardsReady) {
      if (RARITY_TOGGLE_GAMES.has(baseGame) && hiddenRarities.has(cc.rarity)) continue
      const owned = picker ? { owned: true, quantity: 0, ownedFoil: false } : getOwnedInfo(cc, gameCards, baseGame)
      const card = { ...cc, ...owned, marketPrice: nearMintPrice(baseGame, cc, { isFoil: owned.ownedFoil }) }
      const list = bySet.get(cc.setName)
      if (list) list.push(card)
      else bySet.set(cc.setName, [card])
    }
    return Array.from(bySet.entries())
      .sort(([a], [b]) => (order.get(a) ?? Infinity) - (order.get(b) ?? Infinity))
      .map(([setName, cards]) => ({ setName, set: (groupsByGame[catalogGame] ?? []).flatMap((g) => g.sets).find((x) => x.name === setName), cards }))
  }, [gameCardsReady, groupsByGame, catalogGame, baseGame, hiddenRarities, picker, gameCards])

  const isSpecial = activeSet.fromInventory
  const setKey = `${activeGame}:${activeSet.name}`
  const catalogPending = !isSpecial && (loading || loadedSetKey !== setKey)

  // Only the first screen of tiles counts — the rest are loading="lazy" and only download as
  // they're scrolled into view, so waiting on all of them would never finish.
  const firstScreenArtIds = useMemo(
    () => filteredEnriched.slice(0, FIRST_SCREEN_ART).filter((c) => c.imageUrl).map((c) => c.id),
    [filteredEnriched],
  )
  const artCount = artDone.key === setKey ? firstScreenArtIds.filter((id) => artDone.ids.has(id)).length : 0
  const artPending = !catalogPending && !isSpecial && revealedSetKey !== setKey && artCount < firstScreenArtIds.length
  const setReady = !catalogPending && !artPending

  const markArtDone = useCallback((id: string) => {
    setArtDone((prev) => {
      if (prev.key !== setKey) return { key: setKey, ids: new Set([id]) }
      if (prev.ids.has(id)) return prev
      return { key: setKey, ids: new Set(prev.ids).add(id) }
    })
  }, [setKey])

  useEffect(() => {
    if (!catalogPending && !isSpecial && !artPending && revealedSetKey !== setKey) setRevealedSetKey(setKey)
  }, [catalogPending, isSpecial, artPending, revealedSetKey, setKey])

  // A stalled image request shouldn't trap the set behind the loader forever — after this long,
  // reveal what's there and let any stragglers finish in place.
  useEffect(() => {
    if (!artPending) return
    const t = setTimeout(() => setRevealedSetKey(setKey), ART_WAIT_LIMIT_MS)
    return () => clearTimeout(t)
  }, [artPending, setKey])

  // "View in Cardex": scroll to the linked card and pulse it, once its set is showing. A set the
  // catalog doesn't know lands in the Special bucket, whose tiles are the inventory cards themselves.
  useEffect(() => {
    if (!urlCard.current || !setReady || !urlSetApplied.current) return
    const owned = cards.find((c) => c.id === urlCard.current)
    if (!owned) return
    if (!activeSet.fromInventory && activeSet.name !== owned.set) return // a default set is still showing
    urlCard.current = null
    const tileId = activeSet.fromInventory
      ? owned.id
      : catalogCards.find((cc) => getOwnedInfo(cc, [owned], baseGame).owned)?.id
    if (!tileId) return
    const tile = document.querySelector(`[data-cardex-tile="${CSS.escape(tileId)}"]`)
    if (!tile) return
    tile.scrollIntoView({ block: 'center' })
    tile.animate(
      [
        { transform: 'scale(1)', filter: 'drop-shadow(0 0 0 #7c3aed)' },
        { transform: 'scale(1.08)', filter: 'drop-shadow(0 0 14px #7c3aed)' },
        { transform: 'scale(1)', filter: 'drop-shadow(0 0 0 #7c3aed)' },
      ],
      { duration: 900, iterations: 3 },
    )
  }, [setReady, activeSet, cards, catalogCards, baseGame])

  // The active game's categories (eras/product groups) and which one is currently selected —
  // drives the two-tier tree picker below (category list, then that category's sets).
  const categories = groupsByGame[catalogGame]
  const activeCategoryLabel = activeCategoryByGame[catalogGame] ?? categories[0]?.label
  const activeCategoryGroup = categories.find((g) => g.label === activeCategoryLabel) ?? categories[0]
  const setsLoading = catalogGame === 'pokemon' ? pokemonSetsLoading : catalogGame === 'pokemon-jp' ? jpSetsLoading : catalogGame === 'onepiece' ? onepieceSetsLoading : catalogGame === 'mtg' ? mtgSetsLoading : isMetaSetGame(catalogGame) ? metaSetsLoading[catalogGame] : registryLoading

  // Mac keyboards say ⌘ for the price-lookup click (it takes Ctrl or ⌘)
  // (read after the first render, so the server's HTML and the browser's agree)
  const [isMac, setIsMac] = useState(false)
  useEffect(() => { setIsMac(/Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent)) }, [])
  return (
    <MaybeAuthGuard guard={!picker}>
      <div>
        {!readOnly && (
          <div className="mb-6 flex items-center justify-between gap-4">
            <h1 className="text-2xl font-bold text-ink">Cardex</h1>
            {/* The click shortcuts, top right on one slim line, no taller than the title (computers only — not a sideways phone) */}
            <div className="hidden md:flex phoneland:hidden items-center gap-4 rounded-full border border-slate-800 bg-slate-950/50 pl-1.5 pr-4 py-1 text-xs whitespace-nowrap">
              <span className="flex items-center gap-1.5"><kbd className="cardex-kbd">Shift</kbd><span className="text-slate-500">+ click</span><span className="font-semibold text-ink">Add card</span></span>
              <span className="w-px h-4 bg-slate-700" />
              <span className="flex items-center gap-1.5"><kbd className="cardex-kbd">{isMac ? '⌘ Cmd' : 'Ctrl'}</kbd><span className="text-slate-500">+ click</span><span className="font-semibold text-ink">Look up price</span></span>
            </div>
          </div>
        )}

        {/* Game bubbles — only the games this user tracks (added from Inventory's "+" menu) */}
        <GamePicker<CatalogGame | 'personal'>
          options={[
            ...(['pokemon', 'pokemon-jp', 'onepiece', 'lorcana', 'riftbound', 'mtg', 'yugioh', 'swu', 'gundam', 'fab', 'digimon', 'palworld', 'cyberpunk', 'mlp'] as const)
              .filter((g) => trackedGames.includes(baseGameOf(g)) && !isGameComingSoon(baseGameOf(g)))
              .map((g) => ({ id: g, label: CARDEX_TAB_LABELS[g], shortLabel: g === 'pokemon-jp' ? 'Pokémon JP' : undefined, color: GAME_COLORS[baseGameOf(g)] })),
            ...(readOnly ? [] : [{ id: 'personal' as const, label: 'Personalized Collections', shortLabel: 'Collections', color: '#7a5230', icon: <FolderHeart size={14} /> }]),
          ]}
          active={activeGame}
          onSelect={switchGame}
        />

        {activeGame === 'personal' ? (
          <PersonalCollectionsView onZoom={openZoom} />
        ) : setsLoading ? (
          <LogoLoader label={readOnly ? 'Loading Cardex…' : 'Loading your Cardex…'} />
        ) : (
          <>
            {/* Two-tier set picker: pick a category (era/product group) from a dropdown, then a
                set from just that category as pills below — a plain vertical list of categories
                (Pokemon alone has 14+) was worse than the wall of set pills it replaced, so the
                category level collapses into a single-line select instead of its own list. */}
            {!setsLoading && (
              <div className="mb-6">
                {/* Category picker (SetGroupPicker below) */}
                <SetGroupPicker
                  groups={categories}
                  active={activeCategoryLabel}
                  onPick={selectCategory}
                  color={gameColor}
                />

                {/* Sets within the active category */}
                <div className="flex gap-2 flex-wrap">
                  {(activeCategoryGroup?.sets ?? []).map((set) => {
                    const isActive = activeSet.name === set.name
                    return (
                      <button
                        key={set.name}
                        onClick={() => setActiveSet(set)}
                        className={cn(
                          'px-3 py-1.5 rounded-lg text-xs font-medium transition-all border',
                          isActive
                            ? 'text-ink border-transparent'
                            : 'bg-slate-900/50 text-slate-400 border-slate-800 hover:text-ink hover:bg-slate-800',
                          set.fromInventory && !isActive && 'border-dashed',
                        )}
                        style={isActive ? { backgroundColor: gameColor + '28', borderColor: gameColor + '60', color: gameColor } : {}}
                      >
                        {set.label ?? set.name}
                      </button>
                    )
                  })}
                </div>
              </div>
            )}

            {/* Search within the active set/bucket */}
            {!setsLoading && activeSet.name && (
              <div className="flex items-center gap-2 mb-4">
                <div className="relative flex-1 min-w-0">
                  <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500 pointer-events-none" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder={searchScope === 'game' ? `Search all ${CARDEX_TAB_LABELS[catalogGame]} cards…` : `Search ${activeSet.label ?? activeSet.name}…`}
                    className={cn('input-field pl-9', searchQuery && 'pr-9')}
                  />
                  {searchQuery && (
                    <button onClick={() => setSearchQuery('')} aria-label="Clear search" className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-500 hover:text-ink">
                      <X size={14} />
                    </button>
                  )}
                </div>
                {/* Where the search looks: this set, or every set in the game */}
                <div role="radiogroup" aria-label="Search in" className="flex shrink-0 rounded-lg border border-slate-800 bg-slate-900/50 p-0.5">
                  {([['set', 'This set'], ['game', `All ${CARDEX_TAB_LABELS[catalogGame]}`]] as const).map(([scope, label]) => (
                    <button
                      key={scope}
                      role="radio"
                      aria-checked={searchScope === scope}
                      onClick={() => setSearchScope(scope)}
                      className={cn('px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap transition-colors', searchScope !== scope && 'text-slate-500 hover:text-ink')}
                      style={searchScope === scope ? { backgroundColor: gameColor + '28', color: gameColor } : undefined}
                    >
                      {scope === 'game' ? <><span className="hidden sm:inline">{label}</span><span className="sm:hidden">All sets</span></> : label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Rarity filter — currently wired up for Riftbound and Pokemon, see
                RARITY_TOGGLE_GAMES above */}
            {RARITY_TOGGLE_GAMES.has(baseGame) && activeSet.name && rarityFilters.length > 0 && (
              <div className="flex items-center gap-2 flex-wrap mb-4">
                {rarityFilters.map((r) => {
                  const active = !hiddenRarities.has(r)
                  // One dark brown for every rarity pill (not RARITY_COLORS) — per-rarity colors
                  // read as too loud on the parchment theme.
                  const color = '#4a3520'
                  const label = RARITY_LABELS_BY_GAME[baseGame]?.[r] ?? r.replace('_', ' ')
                  return (
                    <button
                      key={r}
                      onClick={() => toggleRarity(r)}
                      className={cn(
                        'px-2.5 py-1 rounded-full text-[0.6875rem] font-medium border transition-all',
                        !active && 'bg-slate-900/50 text-slate-600 border-slate-800 line-through',
                      )}
                      style={active ? { backgroundColor: color + '22', borderColor: color + '55', color } : {}}
                    >
                      {label}
                    </button>
                  )
                })}
                {hiddenRarities.size > 0 && (
                  <button onClick={() => setHiddenRarities(new Set())} className="text-[0.6875rem] text-slate-500 hover:text-ink px-1">
                    Reset
                  </button>
                )}
              </div>
            )}

            {/* Whole-game search results, in place of the set */}
            {gameSearching && (
              gameCardsReady === undefined ? (
                <LogoLoader label={`Searching all ${CARDEX_TAB_LABELS[catalogGame]} cards…`} />
              ) : gameCardsReady === null ? (
                <div className="card-glass flex flex-col items-center justify-center py-20 text-center">
                  <div className="text-slate-400 font-medium">Couldn’t search right now — try again in a moment</div>
                </div>
              ) : gameSearchGroups.length === 0 ? (
                <div className="card-glass flex flex-col items-center justify-center py-20 text-center">
                  <div className="text-4xl mb-3">🔍</div>
                  <div className="text-slate-400 font-medium">No {CARDEX_TAB_LABELS[catalogGame]} cards match &quot;{searchQuery.trim()}&quot;</div>
                  <MissingCardLink game={baseGameOf(catalogGame)} query={searchQuery} />
                </div>
              ) : (
                <div className="space-y-6">
                  {gameCardsReady.length >= 1000 && (
                    <div className="text-xs text-slate-500">Showing the first 1,000 matches — type more of the name to narrow it down.</div>
                  )}
                  {(() => {
                    // One running list across every set, so a picker's Shift+Click range can span sets
                    const flat = gameSearchGroups.flatMap((g) => g.cards)
                    let i = 0
                    return gameSearchGroups.map((group) => (
                      <section key={group.setName}>
                        <div className="flex items-baseline justify-between gap-3 mb-2">
                          {group.set ? (
                            <button onClick={() => setActiveSet(group.set!)} className="text-sm font-semibold text-ink hover:underline text-left" title="Open this set">
                              {group.set.label ?? group.setName}
                            </button>
                          ) : (
                            <span className="text-sm font-semibold text-ink">{group.setName}</span>
                          )}
                          <span className="text-xs text-slate-500 shrink-0">{group.cards.length} {group.cards.length === 1 ? 'card' : 'cards'}</span>
                        </div>
                        <div className="grid gap-2 md:gap-3 grid-cols-[repeat(auto-fill,minmax(6rem,1fr))] md:grid-cols-[repeat(auto-fill,minmax(7rem,1fr))] min-[1700px]:grid-cols-[repeat(auto-fill,minmax(6.2222rem,1fr))]">
                          {group.cards.map((card) => {
                            const idx = i++
                            return (
                              <CardTile
                                key={card.id}
                                eagerArt={idx < FIRST_SCREEN_ART}
                                card={card}
                                gameColor={gameColor}
                                game={baseGame}
                                language={japanese ? 'ja' : undefined}
                                onZoom={openZoom}
                                onAdd={readOnly ? undefined : setAddPrefill}
                                pick={picker && {
                                  on: picker.selected.has(card.id),
                                  onClick: (shift) => {
                                    const pickGame = (catalogGame === 'pokemon-jp' ? 'pokemon' : catalogGame) as Game
                                    const last = lastPicked.current ? flat.findIndex((c) => c.id === lastPicked.current) : -1
                                    if (shift && last >= 0) {
                                      const [a, b] = last < idx ? [last, idx] : [idx, last]
                                      picker.onSelect(flat.slice(a, b + 1), true, pickGame)
                                    } else {
                                      picker.onSelect([card], !picker.selected.has(card.id), pickGame)
                                    }
                                    lastPicked.current = card.id
                                  },
                                }}
                              />
                            )
                          })}
                        </div>
                      </section>
                    ))
                  })()}
                </div>
              )
            )}

            {!gameSearching && (<>
            {/* Progress bar (catalog-backed sets only; not when picking cards) */}
            {setReady && !isSpecial && totalCount > 0 && !picker && (
              <div className="mb-5 card-glass px-4 py-3">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-sm font-semibold text-ink">{activeSet.label ?? activeSet.name}</span>
                  <span className="text-sm font-bold" style={{ color: gameColor }}>
                    {ownedCount} / {totalCount}
                    <span className="text-slate-500 font-normal text-xs ml-1">({pct}%)</span>
                  </span>
                </div>
                <div className="w-full bg-slate-800 rounded-full h-2 overflow-hidden">
                  <div className="h-full rounded-full transition-all duration-500" style={{ width: `${pct}%`, backgroundColor: gameColor }} />
                </div>
              </div>
            )}

            {/* Loading */}
            {!setReady && (
              <LogoLoader
                label={`Loading ${activeSet.label || activeSet.name || 'cards'}…`}
                // One bar from the moment a set is picked: while its card list is still on the way
                // it sits at 0 of the first screen's images, then counts them in as they arrive
                progress={artPending ? { done: artCount, total: firstScreenArtIds.length, unit: 'card images' } : catalogPending ? { done: 0, total: FIRST_SCREEN_ART, unit: 'card images' } : undefined}
              />
            )}

            {/* Catalog-backed card grid */}
            {!catalogPending && !isSpecial && filteredEnriched.length > 0 && (
              <div className={cn('grid gap-2 md:gap-3 grid-cols-[repeat(auto-fill,minmax(6rem,1fr))] md:grid-cols-[repeat(auto-fill,minmax(7rem,1fr))] min-[1700px]:grid-cols-[repeat(auto-fill,minmax(6.2222rem,1fr))]', artPending && 'hidden')}>
                {filteredEnriched.map((card, i) => (
                  <CardTile
                    key={card.id}
                    eagerArt={i < FIRST_SCREEN_ART}
                    // Only the first screen's pictures hold the loader, and only until the set shows. Every
                    // other tile reporting its picture re-rendered the whole grid per image — a fast flick
                    // on a phone loads dozens at once and froze scrolling for ~2 s (2026-11-24)
                    onArtDone={i < FIRST_SCREEN_ART && revealedSetKey !== setKey ? markArtDone : undefined}
                    card={card}
                    gameColor={gameColor}
                    game={baseGame}
                    language={japanese ? 'ja' : undefined}
                    onZoom={openZoom}
                    onAdd={readOnly ? undefined : setAddPrefill}
                    pick={picker && {
                      on: picker.selected.has(card.id),
                      onClick: (shift) => {
                        // Shift: select everything between the last clicked card and this one
                        const last = lastPicked.current ? filteredEnriched.findIndex((c) => c.id === lastPicked.current) : -1
                        if (shift && last >= 0) {
                          const [a, b] = last < i ? [last, i] : [i, last]
                          picker.onSelect(filteredEnriched.slice(a, b + 1), true, (catalogGame === "pokemon-jp" ? "pokemon" : catalogGame) as Game)
                        } else {
                          picker.onSelect([card], !picker.selected.has(card.id), (catalogGame === "pokemon-jp" ? "pokemon" : catalogGame) as Game)
                        }
                        lastPicked.current = card.id
                      },
                    }}
                  />
                ))}
              </div>
            )}

            {/* Inventory-only "special" bucket */}
            {isSpecial && (
              <SpecialBucket
                cards={specialCards}
                gameColor={gameColor}
                game={baseGame}
                searchQuery={searchQuery}
                hiddenRarities={RARITY_TOGGLE_GAMES.has(baseGame) ? hiddenRarities : EMPTY_SET}
                onZoom={openZoom}
              />
            )}

            {/* Empty states */}
            {setReady && !isSpecial && totalCount === 0 && (
              <div className="card-glass flex flex-col items-center justify-center py-20 text-center">
                <div className="text-4xl mb-3">📖</div>
                <div className="text-slate-400 font-medium">No cards found for this set</div>
              </div>
            )}
            {setReady && !isSpecial && totalCount > 0 && filteredEnriched.length === 0 && (
              <div className="card-glass flex flex-col items-center justify-center py-20 text-center">
                <div className="text-4xl mb-3">🔍</div>
                <div className="text-slate-400 font-medium">No cards match &quot;{searchQuery}&quot;</div>
                {searchQuery.trim() && <MissingCardLink game={baseGameOf(catalogGame)} query={searchQuery} />}
              </div>
            )}
            </>)}
          </>
        )}
      </div>
      <CardZoomOverlay data={zoomCard} onClose={() => setZoomCard(null)} viewOnly={readOnly} />
      {addPrefill && !readOnly && (
        <AddCardDialog
          key={`${addPrefill.game}:${addPrefill.id}`}
          defaultGame={addPrefill.game}
          prefill={addPrefill}
          onClose={() => setAddPrefill(null)}
        />
      )}
    </MaybeAuthGuard>
  )
}

// ── Special / inventory-only bucket ──────────────────────────────────────────

function SpecialBucket({ cards, gameColor, game, searchQuery, hiddenRarities, onZoom }: {
  cards: Card[]; gameColor: string; game: string; searchQuery: string; hiddenRarities: Set<string>
  onZoom: (el: HTMLElement, data: Omit<ZoomCardData, 'originRect'>) => void
}) {

  if (cards.length === 0) {
    return (
      <div className="card-glass flex flex-col items-center justify-center py-20 text-center gap-3">
        <Package size={32} className="text-slate-700" />
        <div className="text-slate-400 font-medium">No special cards yet</div>
        <div className="text-slate-600 text-sm max-w-xs">
          Cards added to your inventory with a set name not from the main catalog will appear here —
          {game === 'pokemon' ? " McDonald's promos, custom sets, etc."
            : game === 'onepiece' ? ' one-off tournament promos, custom sets, etc.'
            : game === 'mtg' ? ' Secret Lairs, oddly-named promos, custom sets, etc.'
            : game === 'riftbound' ? ' one-off promos and custom sets the catalog doesn\'t have yet.'
            : ' D23, Disney Cruise, etc.'}
        </div>
      </div>
    )
  }

  let filteredCards = searchQuery.trim()
    ? cards.filter((c) => matchesSearch(searchQuery, c.name, c.number || ''))
    : cards
  if (hiddenRarities.size > 0) {
    filteredCards = filteredCards.filter((c) => !c.rarity || !hiddenRarities.has(c.rarity))
  }

  if (filteredCards.length === 0) {
    return (
      <div className="card-glass flex flex-col items-center justify-center py-20 text-center">
        <div className="text-4xl mb-3">🔍</div>
        <div className="text-slate-400 font-medium">
          {searchQuery.trim() ? <>No cards match &quot;{searchQuery}&quot;</> : 'No cards match the current rarity filter'}
        </div>
      </div>
    )
  }

  // Group by set name so D23, Cruise, Metal each get their own section
  const bySet = filteredCards.reduce<Record<string, Card[]>>((acc, c) => {
    const key = c.set || 'Unknown Set'
    acc[key] = [...(acc[key] ?? []), c]
    return acc
  }, {})

  return (
    <div className="space-y-6">
      {Object.entries(bySet).map(([setName, setCards]) => (
        <div key={setName}>
          <div className="flex items-center gap-2 mb-3">
            <span className="text-sm font-bold text-ink">{setName}</span>
            <span className="text-xs text-slate-500">{setCards.length} card{setCards.length !== 1 ? 's' : ''}</span>
          </div>
          <div className="grid gap-2 md:gap-3 grid-cols-[repeat(auto-fill,minmax(6rem,1fr))] md:grid-cols-[repeat(auto-fill,minmax(7rem,1fr))] min-[1700px]:grid-cols-[repeat(auto-fill,minmax(6.2222rem,1fr))]">
            {setCards.map((card) => (
              <InventoryCardTile
                key={card.id}
                card={card}
                gameColor={gameColor}
                onZoom={onZoom}
              />
            ))}
          </div>
        </div>
      ))}
    </div>
  )
}

// ── Card tile (catalog-backed) ────────────────────────────────────────────────

interface CardTileProps {
  card: CatalogCard & { owned: boolean; quantity: number; slab?: SlabInfo; copies?: Card[] }
  gameColor: string
  game: BaseGame
  language?: Language   // 'ja' on the Japanese Pokémon Cardex
  onZoom: (el: HTMLElement, data: Omit<ZoomCardData, 'originRect'>) => void
  onAdd?: (card: CardSearchResult) => void // absent = read-only (a friend's Cardex)
  eagerArt?: boolean
  onArtDone?: (id: string) => void
  /** Picker mode: a click selects instead (Shift = a range); `on` = selected */
  pick?: { on: boolean; onClick: (shift: boolean) => void }
}

// A second tap within this long of the one that opened a card's zoom view counts as a double tap
const DOUBLE_TAP_MS = 350
// Swapping between owned versions in the zoom view: the old card out, then the new one in
const SWAP_OUT_MS = 170
const SWAP_IN_MS = 420

function CardTile({ card, gameColor, game, language, onZoom, onAdd, eagerArt, onArtDone, pick }: CardTileProps) {
  // Hover lives in the tile itself: one tile re-renders on hover, not the page and every tile in it
  const [isHovered, setHovered] = useState(false)
  const onHover = () => setHovered(true)
  const onLeave = () => setHovered(false)
  const rarityColor = RARITY_COLORS[card.rarity] ?? '#7a6a55'
  // RARITY_LABELS_BY_GAME is keyed per-game (lib/utils.ts) — the same raw string can mean
  // something different in two games' catalogs (Riftbound's Rune "Promo" vs. Pokemon's real
  // "Promo" tier), so relabeling must only ever use the current game's own map.
  const rarityLabel = RARITY_LABELS_BY_GAME[game]?.[card.rarity] ?? card.rarity
  // An owned graded copy searches eBay for that slab ("… PSA 8"), not the raw card
  const slab = card.owned ? card.slab : undefined
  const ebayCard = { name: card.name, number: card.number, set: card.setName, game, gradingCompany: slab?.company, grade: slab?.grade, language }
  const lastPointerType = useRef('')
  const ownSources = useStore((s) => s.gradedSources)
  const ownOn = useStore((s) => s.gradedOn)
  const viewerGraded = useContext(ViewerGraded)
  const gradedSources = viewerGraded ? viewerGraded.sources : ownSources
  const gradedOn = viewerGraded ? viewerGraded.on : ownOn
  const versions = () => (card.owned && card.copies?.length
    ? ownedVersions(card.copies, gradedSources, gradedOn, card.marketPrice, card.priceSource === 'cardmarket',
      card.priceSource === 'pricecharting' && card.pcUrl ? { label: 'Ungraded', url: card.pcUrl } : undefined)
    : undefined)

  // Shift+Click / double-tap: open Add Card on this exact card. AddCardDialog re-fetches it as a
  // search row; this copy is only its fallback.
  function addToInventory() {
    if (!onAdd) return
    onAdd({
      id: card.id, name: card.name, set: card.setCode, setName: card.setName, number: card.number,
      imageUrl: card.imageUrl, marketPrice: card.marketPrice, marketPriceFoil: card.marketPriceFoil ?? 0,
      isFoil: false, game, rarity: card.rarity || undefined, ...(language && { language }),
    })
  }

  function zoom(el: HTMLElement) {
    onZoom(el, {
      imageUrl: card.imageUrl,
      name: card.name,
      number: card.number,
      rarityLabel: rarityLabel.replace('_', ' '),
      rarityColor,
      marketPrice: card.marketPrice,
      priceEstimated: card.priceSource === 'cardmarket',
      // PriceCharting's ungraded price: always with its citation link (CLAUDE.md rule 39)
      ...(card.priceSource === 'pricecharting' && card.pcUrl && !(card.owned && card.slab) && { priceSource: { label: 'Ungraded', url: card.pcUrl } }),
      owned: card.owned,
      quantity: card.quantity,
      glowColor: zoomGlowColor(game, card.rarity, gameColor),
      landscape: card.cardType === 'Battlefield',
      slab: card.owned ? card.slab : undefined,
      versions: versions(),
      setName: card.setName,
      ebayCard,
      onDoubleTap: onAdd && lastPointerType.current === 'touch' ? addToInventory : undefined,
    })
  }

  return (
    <div
      data-cardex-tile={card.id}
      className="relative group cursor-pointer select-none"
      // No double-tap page zoom on phones — a double tap here means "add this card"
      style={{ touchAction: 'manipulation' }}
      // Mouse only: on a phone, a tap that fires a hover handler which changes the page (this
      // shows a tooltip) makes iOS treat that first tap as a hover and wait for a second tap
      // before clicking — so tapping a card took two taps to open the zoom view.
      onPointerEnter={(e) => { if (e.pointerType === 'mouse') onHover() }}
      onPointerLeave={(e) => { if (e.pointerType === 'mouse') onLeave() }}
      onPointerDown={(e) => { lastPointerType.current = e.pointerType; if (!pick) preloadFullCard(card.imageUrl) }}
      onClick={(e) => {
        if (pick) { pick.onClick(e.shiftKey); return }
        if (!onAdd) { zoom(e.currentTarget); return }
        if (e.ctrlKey || e.metaKey) { openEbaySearch(ebayCard); return }
        if (e.shiftKey) { addToInventory(); return }
        // A tap opens the zoom view straight away (no waiting to see if it's a double tap) — a
        // quick second tap lands on the zoom view, which hands it back here as "add" (onDoubleTap)
        zoom(e.currentTarget)
      }}
      title={pick ? 'Click to select · Shift+Click to select everything up to here' : onAdd ? 'Click to view — Shift+Click to add to inventory — ⌘/Ctrl+Click to search eBay sold listings' : 'Click to view'}
    >
      <div
        className={cn('relative w-full rounded-lg overflow-hidden transition-[box-shadow,opacity,filter] duration-200', card.owned ? 'shadow-lg' : 'opacity-30')}
        style={{
          aspectRatio: '5/7',
          containerType: 'inline-size',
          filter: card.owned ? 'none' : 'grayscale(1)',
          outline: pick?.on ? '3px solid #7c3aed' : card.owned ? (card.slab ? '1px solid #9aa4b1' : `2px solid ${gameColor}40`) : '1px solid #d6c49f',
          boxShadow: pick?.on ? '0 0 0 3px rgba(124,58,237,0.25)' : card.owned && isHovered ? `0 0 12px ${gameColor}60` : undefined,
          opacity: pick && !pick.on ? 0.85 : undefined,
        }}
      >
        {card.imageUrl ? (
          <img
            src={cardImage(card.imageUrl, 'grid')}
            alt={card.name}
            loading={eagerArt ? 'eager' : 'lazy'}
            decoding="async"
            onLoad={() => onArtDone?.(card.id)}
            onError={() => onArtDone?.(card.id)}
            // An image already in the browser cache can finish before onLoad is attached
            ref={(el) => { if (el?.complete) onArtDone?.(card.id) }}
            className="w-full h-full object-cover"
          />
        ) : (
          <img src={NO_CARD_IMAGE} alt={card.name} ref={(el) => { if (el) onArtDone?.(card.id) }} className="w-full h-full object-cover" />
        )}
        {card.owned && card.slab && <SlabTileOverlay slab={card.slab} />}
        {/* Picking: the eye opens the card's own view (a plain click selects it) */}
        {pick && (
          <span role="button" tabIndex={0} aria-label={`Look at ${card.name}`} title="Look at the card"
            onClick={(e) => { e.stopPropagation(); zoom(e.currentTarget.parentElement!) }}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); zoom(e.currentTarget.parentElement!) } }}
            className="absolute top-1 left-1 w-6 h-6 rounded-full bg-black/55 text-white flex items-center justify-center shadow hover:bg-black/80 hover:scale-110 transition-transform before:absolute before:-inset-2 before:content-['']">
            <Eye size={13} />
          </span>
        )}
        {pick?.on && (
          <div className="absolute top-1 right-1 w-5 h-5 rounded-full bg-violet-600 text-white flex items-center justify-center shadow">
            <svg width="10" height="10" viewBox="0 0 8 8" fill="none"><path d="M1 4l2 2 4-4" stroke="white" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>
          </div>
        )}

        {/* A slab's grade banner owns the top edge, so its owned badge drops to the bottom corner */}
        {card.owned && !pick && (
          card.quantity > 1 ? (
            <div className={cn('absolute right-1 rounded-full px-1.5 py-0.5 text-[0.5625rem] font-black text-white leading-none', card.slab ? 'bottom-1' : 'top-1')} style={{ backgroundColor: gameColor }}>
              ×{card.quantity > 99 ? '99+' : card.quantity}
            </div>
          ) : (
            <div className={cn('absolute right-1 w-4 h-4 rounded-full flex items-center justify-center', card.slab ? 'bottom-1' : 'top-1')} style={{ backgroundColor: gameColor + 'cc' }}>
              <svg width="8" height="8" viewBox="0 0 8 8" fill="none">
                <path d="M1 4l2 2 4-4" stroke="white" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </div>
          )
        )}

        <div className="absolute bottom-1 left-1 bg-black/70 rounded px-1 py-0.5 text-[0.5rem] font-bold text-white/80 leading-none">
          #{card.number}
        </div>
      </div>
      {/* Added in the last week (lib/newCards.ts) — hangs off the corner, outside the clipped card */}
      {card.owned && !pick && anyNewCard(card.copies) && <NewCardTag />}

      {isHovered && (
        // Web-only: on a phone (no real hover) the card's info lives in the tap-to-zoom view
        // instead, so this never renders there — even if a touch somehow sets the hover state.
        <div className="absolute bottom-full left-1/2 -translate-x-1/2 mb-2 z-20 pointer-events-none [@media(hover:none)]:hidden">
          <div className="bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-2 text-center shadow-xl whitespace-nowrap">
            <div className="text-xs font-semibold text-ink leading-tight max-w-[8.75rem] mx-auto truncate"><CardName name={card.name} /></div>
            {/* Pokemon catalog cards carry no rarity field — omit the chip rather than show it empty */}
            {card.rarity && <div className="text-[0.625rem] mt-0.5 font-medium" style={{ color: rarityColor }}>{rarityLabel.replace('_', ' ')}</div>}
            {/* Always the card's raw (ungraded) price — a slab's own price is in the zoom view */}
            {card.marketPrice > 0 && (
              <div className="text-[0.625rem] text-slate-400 mt-0.5">
                {formatCurrency(card.marketPrice)}{card.priceSource === 'cardmarket' && <span className="ml-1 font-semibold">Est.</span>}
                {/* The credit; its link is in the zoom view (this tooltip can't be clicked) */}
                {card.priceSource === 'pricecharting' && <span className="ml-1 text-slate-500">· PriceCharting</span>}
                {card.owned && card.slab && <span className="ml-1 text-slate-500">raw</span>}
              </div>
            )}
            {pick ? null : card.owned
              ? <div className="text-[0.625rem] text-emerald-600 mt-0.5">✓ {card.quantity > 1 ? `×${card.quantity} owned` : 'owned'}</div>
              : <div className="text-[0.625rem] text-slate-500 mt-0.5">not collected</div>}
            {!pick && card.owned && card.slab && (
              <div className="text-[0.625rem] text-amber-600 mt-0.5 font-semibold">{versions()?.map((v) => v.label).join(' · ')}</div>
            )}
          </div>
          <div className="w-2 h-2 bg-slate-900 border-r border-b border-slate-700 rotate-45 mx-auto -mt-1" />
        </div>
      )}
    </div>
  )
}

// ── Inventory card tile (special bucket — always owned) ───────────────────────

function InventoryCardTile({ card, gameColor, onZoom }: {
  card: Card; gameColor: string
  onZoom: (el: HTMLElement, data: Omit<ZoomCardData, 'originRect'>) => void
}) {
  // Hover lives in the tile itself: one tile re-renders on hover, not the page and every tile in it
  const [isHovered, setHovered] = useState(false)
  const onHover = () => setHovered(true)
  const onLeave = () => setHovered(false)
  // A slab here is worth its grade's PriceCharting price — the zoom shows the credit (or Raw est.)
  const ownSources = useStore((s) => s.gradedSources)
  const ownOn = useStore((s) => s.gradedOn)
  const viewerGraded = useContext(ViewerGraded)
  const gradedSources = viewerGraded ? viewerGraded.sources : ownSources
  const gradedOn = viewerGraded ? viewerGraded.on : ownOn
  // Its raw price may be PriceCharting's ungraded one (a stagnant card) — then cited like a graded one
  const ungradedUrl = useUngradedUrl(card)
  const rarityColor = card.rarity ? (RARITY_COLORS[card.rarity] ?? '#7a6a55') : '#7a6a55'
  const slab: SlabInfo | undefined = card.gradingCompany ? { company: card.gradingCompany, grade: card.grade ?? '', cert: card.certNumber, tier: card.gradeTier ?? null, subgrades: card.subgrades, printing: printingText(card) || undefined } : undefined

  return (
    <div
      data-cardex-tile={card.id}
      className="relative group cursor-pointer"
      // Mouse only: on a phone, a tap that fires a hover handler which changes the page (this
      // shows a tooltip) makes iOS treat that first tap as a hover and wait for a second tap
      // before clicking — so tapping a card took two taps to open the zoom view.
      onPointerEnter={(e) => { if (e.pointerType === 'mouse') onHover() }}
      onPointerLeave={(e) => { if (e.pointerType === 'mouse') onLeave() }}
      onClick={(e) => {
        if (e.ctrlKey || e.metaKey) { openEbaySearch(card); return }
        onZoom(e.currentTarget, {
          imageUrl: card.imageUrl ?? '',
          name: card.name,
          number: card.number,
          rarityLabel: card.rarity ?? '',
          rarityColor,
          marketPrice: card.currentPrice ?? 0,
          ...(slab && gradedOn && card.apiId && gradedSources[card.id]
            ? { priceSource: { label: gradedLabel(gradedSources[card.id].key), url: gradedSources[card.id].url } }
            : {
                ...(slab && gradedOn && card.apiId && { rawEstimate: true }),
                ...(ungradedUrl && { priceSource: { label: 'Ungraded', url: ungradedUrl } }),
              }),
          owned: true,
          inventoryId: card.id,
          quantity: card.quantity,
          isFoil: card.isFoil,
          printing: printingText(card) || undefined,
          glowColor: zoomGlowColor(card.game, card.rarity ?? '', gameColor),
          slab: slab,
          setName: card.set,
          ebayCard: card,
        })
      }}
      title="Click to view — ⌘/Ctrl+Click to search eBay sold listings"
    >
      <div
        className="relative w-full rounded-lg overflow-hidden shadow-lg transition-[box-shadow,opacity,filter] duration-200"
        style={{
          aspectRatio: '5/7',
          containerType: 'inline-size',
          outline: slab ? '1px solid #9aa4b1' : `2px solid ${gameColor}40`,
          boxShadow: isHovered ? `0 0 12px ${gameColor}60` : undefined,
        }}
      >
        {card.imageUrl ? (
          <img src={cardImage(card.imageUrl, 'grid')} alt={card.name} loading="lazy" className="w-full h-full object-cover" />
        ) : (
          <img src={NO_CARD_IMAGE} alt={card.name} className="w-full h-full object-cover" />
        )}
        {slab && <SlabTileOverlay slab={slab} />}

        {card.quantity > 1 ? (
          <div className={cn('absolute right-1 rounded-full px-1.5 py-0.5 text-[0.5625rem] font-black text-white leading-none', slab ? 'bottom-1' : 'top-1')} style={{ backgroundColor: gameColor }}>
            ×{card.quantity > 99 ? '99+' : card.quantity}
          </div>
        ) : (
          <div className={cn('absolute right-1 w-4 h-4 rounded-full flex items-center justify-center', slab ? 'bottom-1' : 'top-1')} style={{ backgroundColor: gameColor + 'cc' }}>
            <svg width="8" height="8" viewBox="0 0 8 8" fill="none">
              <path d="M1 4l2 2 4-4" stroke="white" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </div>
        )}

        {card.number && (
          <div className="absolute bottom-1 left-1 bg-black/70 rounded px-1 py-0.5 text-[0.5rem] font-bold text-white/80 leading-none">
            #{card.number}
          </div>
        )}
      </div>

      {/* Added in the last week (lib/newCards.ts) — hangs off the corner, outside the clipped card */}
      {isNewCard(card.createdAt) && <NewCardTag />}
      {isHovered && (
        // Web-only: on a phone (no real hover) the card's info lives in the tap-to-zoom view
        // instead, so this never renders there — even if a touch somehow sets the hover state.
        <div className="absolute bottom-full left-1/2 -translate-x-1/2 mb-2 z-20 pointer-events-none [@media(hover:none)]:hidden">
          <div className="bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-2 text-center shadow-xl whitespace-nowrap">
            <div className="text-xs font-semibold text-ink leading-tight max-w-[8.75rem] mx-auto truncate"><CardName name={card.name} /></div>
            {card.gradingCompany && <div className="text-[0.625rem] text-amber-600 mt-0.5 font-semibold">{card.gradingCompany}{card.grade ? ` ${card.grade}` : ''}</div>}
            {showPrinting(printingText(card), card.rarity) && <div className="text-[0.625rem] text-amber-600 mt-0.5">{printingText(card)}</div>}
            <div className="text-[0.625rem] text-emerald-600 mt-0.5">
              ✓ {card.quantity > 1 ? `×${card.quantity} owned` : 'owned'}
            </div>
          </div>
          <div className="w-2 h-2 bg-slate-900 border-r border-b border-slate-700 rotate-45 mx-auto -mt-1" />
        </div>
      )}
    </div>
  )
}

// iOS Safari decides what a swipe scrolls at the moment the finger touches down, using its
// compositor's picture of the page — and while the zoom overlay is fading out, that picture still
// has a full-screen fixed layer on top (pointer-events: none or not). A swipe started then gets
// latched to the overlay, so instead of scrolling the Cardex it just rubber-bands the whole page
// until the finger lifts. The browser never re-targets a gesture mid-way, so the only fix is to
// drive it ourselves: any touch that STARTS during the close animation scrolls the page's real
// scroll container (<main>, see ClientWrapper.tsx) by hand for the rest of that gesture, with a
// short momentum glide on release so it feels like a native flick.
// A slab's width in the zoom view (its height = width / 0.64); --zoom-cap shrinks it a little on phones
const SLAB_ZOOM_WIDTH = 'min(86vw, var(--zoom-cap, 9999px), calc(68vh * 0.64), max(370px, calc(56vh * 0.64)))'
const CLOSE_ANIMATION_MS = 200 // matches card-zoom-backdrop-out / card-zoom-shrink-out's duration

function scrollThroughClose() {
  const scroller = document.querySelector('main')
  if (!scroller) return
  const closeEndsAt = performance.now() + CLOSE_ANIMATION_MS

  let lastY = 0
  let lastT = 0
  let velocity = 0 // px per ms, positive = scrolling down the page

  function onStart(e: TouchEvent) {
    if (performance.now() > closeEndsAt) { stopListening(); return }
    lastY = e.touches[0].clientY
    lastT = performance.now()
    velocity = 0
    window.removeEventListener('touchstart', onStart)
    window.addEventListener('touchmove', onMove, { passive: false })
    window.addEventListener('touchend', onEnd)
    window.addEventListener('touchcancel', onEnd)
  }

  function onMove(e: TouchEvent) {
    e.preventDefault() // stop the page rubber-banding; we're doing the scroll instead
    const y = e.touches[0].clientY
    const now = performance.now()
    const dy = lastY - y
    scroller!.scrollTop += dy
    if (now > lastT) velocity = 0.8 * (dy / (now - lastT)) + 0.2 * velocity
    lastY = y
    lastT = now
  }

  function onEnd() {
    window.removeEventListener('touchmove', onMove)
    window.removeEventListener('touchend', onEnd)
    window.removeEventListener('touchcancel', onEnd)
    // A finger that paused before lifting shouldn't fling.
    if (performance.now() - lastT > 80) return
    let v = velocity
    let prev = performance.now()
    // The next touch takes over at once, like a native flick: before, the glide kept moving the page
    // under the finger until it ran out, so a swipe made during it did nothing (2026-12-07)
    let stopped = false
    const stop = () => { stopped = true; window.removeEventListener('touchstart', stop) }
    window.addEventListener('touchstart', stop, { passive: true })
    function glide(now: number) {
      if (stopped) return
      const dt = now - prev
      prev = now
      scroller!.scrollTop += v * dt
      v *= Math.pow(0.995, dt) // decays like a native flick
      if (Math.abs(v) > 0.02) requestAnimationFrame(glide)
      else stop()
    }
    requestAnimationFrame(glide)
  }

  function stopListening() { window.removeEventListener('touchstart', onStart) }

  window.addEventListener('touchstart', onStart, { passive: true })
  // No touch during the close → nothing to take over.
  setTimeout(stopListening, CLOSE_ANIMATION_MS + 50)
}

// ── Zoom-view 3D inspect ──────────────────────────────────────────────────────

// Depth of the zoomed card in px — a slab is a thick clear block, a raw card a sliver.
const SLAB_DEPTH = 16
const SLAB_EDGE_LAYERS = 10
const CARD_DEPTH = 3
const CARD_EDGE_LAYERS = 3

const FLIP_MS = 650             // card-zoom-flip's duration in globals.css
const INSPECT_DEG_PER_PX = 0.45
const INSPECT_MAX_TILT_X = 55   // up/down is limited; left/right spins all the way round
const SPRING_STIFFNESS = 120    // with this damping: settles fast with one small overshoot
const SPRING_DAMPING = 14

// Drag-to-rotate for the zoomed card, like inspecting a skin in Counter-Strike: press and move to
// turn it around its center, let go and it springs back to face the camera (to the nearest full
// turn, so a card spun past halfway keeps going round rather than unwinding). The release carries
// the drag's speed into the spring, which is what makes it feel thrown rather than reset.
// Everything runs on refs + direct style writes (no React renders per frame). The glint position
// is handed to CSS via --glint-x/--glint-y/--glint-o (see .card-zoom-glint in globals.css).
function useCardInspect() {
  const ref = useRef<HTMLDivElement>(null)
  const [ready, setReady] = useState(false)
  const rot = useRef({ x: 0, y: 0 })
  const vel = useRef({ x: 0, y: 0 })   // deg/s
  const drag = useRef<{ id: number; x: number; y: number; t: number } | null>(null)
  const raf = useRef(0)

  const apply = useCallback(() => {
    const el = ref.current
    if (!el) return
    const { x, y } = rot.current
    el.style.transform = x || y ? `rotateX(${x}deg) rotateY(${y}deg)` : ''
    // Facing angle, -180..180, for where the light catches the surface
    const yn = ((((y + 180) % 360) + 360) % 360) - 180
    const face = Math.abs(yn) > 90 ? Math.sign(yn) * 180 - yn : yn
    el.style.setProperty('--glint-x', `${50 - face * 1.6}%`)
    el.style.setProperty('--glint-y', `${50 + x * 1.6}%`)
    el.style.setProperty('--glint-o', String(Math.min(1, (Math.abs(face) + Math.abs(x)) / 35)))
  }, [])

  const stop = useCallback(() => { cancelAnimationFrame(raf.current); raf.current = 0 }, [])

  const springHome = useCallback(() => {
    stop()
    const target = { x: 0, y: Math.round(rot.current.y / 360) * 360 }
    let last = performance.now()
    const step = (now: number) => {
      const dt = Math.min((now - last) / 1000, 1 / 30)
      last = now
      for (const k of ['x', 'y'] as const) {
        const a = -SPRING_STIFFNESS * (rot.current[k] - target[k]) - SPRING_DAMPING * vel.current[k]
        vel.current[k] += a * dt
        rot.current[k] += vel.current[k] * dt
      }
      const settled = (['x', 'y'] as const).every(k => Math.abs(rot.current[k] - target[k]) < 0.05 && Math.abs(vel.current[k]) < 0.5)
      if (settled) {
        rot.current = { x: 0, y: 0 }
        vel.current = { x: 0, y: 0 }
        raf.current = 0
      } else {
        raf.current = requestAnimationFrame(step)
      }
      apply()
    }
    raf.current = requestAnimationFrame(step)
  }, [apply, stop])

  const reset = useCallback(() => {
    stop()
    drag.current = null
    rot.current = { x: 0, y: 0 }
    vel.current = { x: 0, y: 0 }
    setReady(false)
    apply()
  }, [apply, stop])

  useEffect(() => stop, [stop])

  const handlers = {
    onPointerDown(e: React.PointerEvent<HTMLDivElement>) {
      if (!ready || drag.current || e.button !== 0) return
      e.preventDefault()
      try { e.currentTarget.setPointerCapture(e.pointerId) } catch { /* pointer already gone */ }
      stop()
      vel.current = { x: 0, y: 0 }
      drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, t: performance.now() }
      e.currentTarget.classList.add('dragging')
    },
    onPointerMove(e: React.PointerEvent<HTMLDivElement>) {
      const g = drag.current
      if (!g || g.id !== e.pointerId) return
      const now = performance.now()
      const dx = e.clientX - g.x
      const dy = e.clientY - g.y
      const dt = Math.max((now - g.t) / 1000, 1 / 240)
      const prevX = rot.current.x
      rot.current.y += dx * INSPECT_DEG_PER_PX
      rot.current.x = Math.max(-INSPECT_MAX_TILT_X, Math.min(INSPECT_MAX_TILT_X, prevX - dy * INSPECT_DEG_PER_PX))
      // Smoothed so the last few moves (not one jittery sample) decide the throw on release
      vel.current.y = vel.current.y * 0.6 + ((dx * INSPECT_DEG_PER_PX) / dt) * 0.4
      vel.current.x = vel.current.x * 0.6 + ((rot.current.x - prevX) / dt) * 0.4
      g.x = e.clientX; g.y = e.clientY; g.t = now
      apply()
    },
    onPointerUp(e: React.PointerEvent<HTMLDivElement>) {
      const g = drag.current
      if (!g || g.id !== e.pointerId) return
      drag.current = null
      e.currentTarget.classList.remove('dragging')
      // Held still before letting go → no throw
      if (performance.now() - g.t > 80) vel.current = { x: 0, y: 0 }
      springHome()
    },
    onPointerCancel(e: React.PointerEvent<HTMLDivElement>) { handlers.onPointerUp(e) },
  }

  return { ref, ready, setReady, reset, handlers }
}

// The zoomed card's picture: the tile's copy (already downloaded) straight away, and the clear
// full-size copy laid exactly over it, fading in once it has loaded — same box, same fit, so the
// swap never moves or snaps.
// The sharp copy is decoded first (img.decode(), off the main thread) and only fades in once the
// opening flip has played (FLIP_MS after the zoom opened) — 2026-11-27: swapping it in mid-spin made
// the iPhone decode a full-size picture during the animation, and the flip stuttered.
function ZoomImage({ url, alt, filter }: { url: string; alt: string; filter?: string }) {
  const [sharp, setSharp] = useState(false)
  const openedAt = useRef(performance.now()) // a version swap later (same zoom) needn't wait again
  const sharpRef = useRef<HTMLImageElement | null>(null)
  useEffect(() => { setSharp(false) }, [url])
  const reveal = useCallback((el: HTMLImageElement | null) => {
    if (!el || !el.naturalWidth) return
    const shownUrl = url
    Promise.resolve(el.decode?.()).catch(() => {}).then(() => {
      const wait = Math.max(0, openedAt.current + FLIP_MS + 40 - performance.now())
      setTimeout(() => { if (sharpRef.current === el && el.src && shownUrl === url) setSharp(true) }, wait)
    })
  }, [url])
  return (
    // Rounded like its frame (rounded-[inherit]) on the pictures themselves: while the sharp copy
    // fades in, iPhone Safari draws it on its own layer and skips the frame's rounded clip — the
    // card showed as a square cut-out until it landed (2026-11-20)
    <span className="relative block w-full h-full rounded-[inherit]" style={{ filter }}>
      <img src={cardImage(url, 'grid')} alt="" aria-hidden draggable={false} className="absolute inset-0 w-full h-full object-cover rounded-[inherit]" />
      <img
        src={cardImage(url, 'full')}
        alt={alt}
        draggable={false}
        decoding="async"
        ref={(el) => { sharpRef.current = el; if (el?.complete) reveal(el) }}
        onLoad={(e) => reveal(e.currentTarget)}
        className="absolute inset-0 w-full h-full object-cover rounded-[inherit] transition-opacity duration-300"
        style={{ opacity: sharp ? 1 : 0 }}
      />
    </span>
  )
}

/** Start downloading a card's full-size copy (on the press that opens it), so it's often ready
 *  by the time the zoom animation lands */
export function preloadFullCard(url?: string) {
  const full = cardImage(url, 'full')
  if (!full || typeof window === 'undefined') return
  const img = new Image()
  img.decoding = 'async'
  img.src = full
}

// ── Card zoom overlay ──────────────────────────────────────────────────────────
// Clicking a Cardex tile (without ⌘/Ctrl, which is the eBay shortcut instead) pops the card open
// here for an isolated look: it flies from wherever it actually was in the grid to center screen
// while flipping over twice (a real 3D rotateY, not just a scale-up), landing with the same
// bounce-settle feel the rest of the app's "special moment" animations already use (sold-pop,
// card-unlock-toast — see the card-zoom-* keyframes in globals.css, deliberately reusing that
// established motion language rather than inventing a new one).
//
// The flight is a classic FLIP transform play: the mover div is rendered at its real FINAL
// on-screen position/size (centered by the backdrop's own flex layout — no percentage-anchor
// math needed), then measured via a ref. Its bounding rect is compared against the clicked tile's
// own rect (captured at click time, before this component even mounts) to compute the inverse
// translate+scale, which is applied INLINE with no transition so nothing visibly jumps. One frame
// later that inline override is cleared, and the CSS class's own transition animates smoothly from
// "sitting where the tile was" to "centered and full size." This all happens in useLayoutEffect via
// direct ref mutation (not React state) specifically to avoid an extra render and guarantee zero
// flash at the wrong position — see globals.css's own comment on the card-zoom-* rules for the
// timing this is tuned to match.
// Also used by a profile's Cardex showcase (ProfilePage.tsx).
// `viewOnly` (a profile's showcase): just the card and its details — no owned count or eBay link.
/** "{n} sets" — the count chip on the set-group picker and its menu. Always the soft, parchment-toned
 *  chip — never filled: the picked group's solid, glowing chip pulled the eye straight to it
 *  (2026-11-20) */
function SetCount({ n, color }: { n: number; color: string }) {
  return (
    <span
      className="inline-flex items-baseline gap-1 rounded-full px-2 py-0.5 text-[0.6875rem] font-bold tabular-nums whitespace-nowrap"
      style={{ backgroundColor: color + '1a', color }}
    >
      {n}<span className="font-semibold opacity-85">{n === 1 ? 'set' : 'sets'}</span>
    </span>
  )
}

/** The Cardex's set-group picker ("Main Sets · 5 sets") — its own button and menu in the game's colour
 *  (the browser's plain <select> list looked out of place, 2026-11-19). Closes on a pick, a click
 *  outside or Escape; the arrow keys move through the groups. */
function SetGroupPicker({ groups, active, onPick, color }: {
  groups: { label: string; sets: unknown[] }[]
  active: string
  onPick: (label: string) => void
  color: string
}) {
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const current = groups.find((g) => g.label === active)
  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent | TouchEvent) => { if (!rootRef.current?.contains(e.target as Node)) setOpen(false) }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('touchstart', onDown)
    document.addEventListener('keydown', onKey)
    // Focus the picked group so the arrow keys start from it
    requestAnimationFrame(() => listRef.current?.querySelector<HTMLButtonElement>('[aria-selected="true"]')?.focus())
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('touchstart', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])
  const onListKey = (e: React.KeyboardEvent) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
    e.preventDefault()
    const items = Array.from(listRef.current?.querySelectorAll<HTMLButtonElement>('[role="option"]') ?? [])
    const i = items.indexOf(document.activeElement as HTMLButtonElement)
    items[(i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length]?.focus()
  }
  return (
    <div ref={rootRef} className="relative inline-block mb-3">
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="group inline-flex items-center gap-2.5 bg-slate-900 border rounded-xl pl-3.5 pr-3 py-2 shadow-sm transition-shadow hover:shadow-md outline-none focus-visible:ring-2"
        style={{ borderColor: color + '55', ['--tw-ring-color' as string]: color + '55' }}
      >
        <span className="text-sm font-semibold" style={{ color }}>{active}</span>
        <SetCount n={current?.sets.length ?? 0} color={color} />
        <ChevronRight size={14} className={cn('opacity-70 transition-transform duration-200', open ? '-rotate-90' : 'rotate-90')} style={{ color }} />
      </button>
      {open && (
        <div
          ref={listRef}
          role="listbox"
          aria-label="Set group"
          onKeyDown={onListKey}
          className="set-group-menu absolute left-0 top-full mt-2 z-40 min-w-full w-max max-w-[min(22rem,calc(100vw-2rem))] max-h-[min(26rem,60vh)] overflow-y-auto overscroll-contain bg-slate-900 border rounded-xl p-1.5 shadow-xl flex flex-col gap-0.5"
          style={{ borderColor: color + '44', boxShadow: `0 18px 40px -12px rgba(40,22,8,0.45), 0 0 0 1px ${color}14` }}
        >
          {groups.map((g) => {
            const on = g.label === active
            return (
              <button
                key={g.label}
                type="button"
                role="option"
                aria-selected={on}
                onClick={() => { setOpen(false); if (!on) onPick(g.label) }}
                className="flex items-center justify-between gap-4 rounded-lg px-3 py-2 text-left text-sm font-semibold outline-none transition-colors hover:bg-[var(--hover)] focus-visible:bg-[var(--hover)]"
                style={{ color: on ? color : undefined, backgroundColor: on ? color + '14' : undefined, ['--hover' as string]: color + '1f' }}
              >
                <span className="flex items-center gap-2 text-ink" style={on ? { color } : undefined}>
                  <span className="w-3.5 flex justify-center">{on && <Check size={14} strokeWidth={2.75} />}</span>
                  {g.label}
                </span>
                <SetCount n={g.sets.length} color={color} />
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}

// soldLink: keep "Search Recently Sold Listings" even when viewOnly (a badge's cards — someone hunting
// a card may want to buy it; BadgeCards.tsx). Other view-only uses leave it out, as before.
export function CardZoomOverlay({ data, onClose, viewOnly = false, soldLink = false }: { data: ZoomCardData | null; onClose: () => void; viewOnly?: boolean; soldLink?: boolean }) {
  const [visible, setVisible] = useState(false)
  const [closing, setClosing] = useState(false)
  const moverRef = useRef<HTMLDivElement>(null)
  // Keeps rendering the last real card while the close animation plays — `data` itself goes null
  // immediately on close, but the fade/shrink-out still needs something to fade out.
  const lastData = useRef<ZoomCardData | null>(null)
  if (data) lastData.current = data
  // Which owned version is picked (ZoomCardData.versions) — back to the first on every opening.
  // `vi` is the bubble just tapped; `shown` the version on screen, which follows it after the swap
  // animation: the old card shuffles out, the new one in (swapStyle below).
  const [vi, setVi] = useState(0)
  const [shown, setShown] = useState(0)
  const [swap, setSwap] = useState<'idle' | 'out' | 'pre'>('idle')
  const swapDir = useRef(1)
  useEffect(() => {
    if (vi === shown) return
    swapDir.current = vi > shown ? 1 : -1
    setSwap('out')
    const t = setTimeout(() => {
      setShown(vi)
      setSwap('pre') // parked on the far side, invisible, no transition…
      requestAnimationFrame(() => requestAnimationFrame(() => setSwap('idle'))) // …then glides in
    }, SWAP_OUT_MS)
    return () => clearTimeout(t)
  }, [vi, shown])
  const inspect = useCardInspect()
  const openedAt = useRef(0)
  // Touch double tap: the second tap of a quick pair lands here — close at once and add the card
  const quickSecondTap = () => {
    const d = lastData.current
    if (!d?.onDoubleTap || performance.now() - openedAt.current > DOUBLE_TAP_MS) return false
    d.onDoubleTap()
    onClose()
    return true
  }
  const resetInspect = inspect.reset
  const setInspectReady = inspect.setReady
  // How it pops open (Settings → Cardex Settings → Card animation): two turns, one, or a fade in
  const cardSpin = useStore((s) => s.cardSpin)
  // Grabbable once the fly-in flip (card-zoom-flip, 0.65s) has played out
  useEffect(() => {
    if (!visible) return
    const t = setTimeout(() => setInspectReady(true), FLIP_MS)
    return () => clearTimeout(t)
  }, [visible, setInspectReady])

  // The fly-in plays once per opening. A change to the open card's details (a friend's card's
  // price arriving a moment after the tap — ProfilePage) keeps the same originRect and must not
  // replay it: it flipped open twice.
  const playedFor = useRef<DOMRect | null>(null)
  useLayoutEffect(() => {
    if (!data) { playedFor.current = null; return }
    if (!moverRef.current || data.originRect === playedFor.current) return
    playedFor.current = data.originRect
    setVi(0)
    setShown(0)
    setSwap('idle')
    openedAt.current = performance.now()
    const el = moverRef.current
    setVisible(false)
    setClosing(false)
    resetInspect()
    const finalRect = el.getBoundingClientRect()
    const origin = data.originRect
    // It starts with its CARD PICTURE lined up on the tapped thumbnail — same size, same spot, one
    // scale for both sides — and grows from there. For a slab that means the case starts around the
    // thumbnail rather than a whole mini slab squeezed inside it (the card looked crushed into the
    // tile, 2026-11-20); for a plain card, the picture is the whole card, as before.
    const pic = el.querySelector('.card-zoom-face:not(.card-zoom-face-back) img')?.getBoundingClientRect()
    const target = pic && pic.width > 0 ? pic : finalRect
    const scale = Math.min(origin.width / target.width, origin.height / target.height)
    // The transform scales about the mover's centre: move the picture's centre onto the tile's
    const cx = finalRect.left + finalRect.width / 2, cy = finalRect.top + finalRect.height / 2
    const dx = (origin.left + origin.width / 2) - (cx + scale * (target.left + target.width / 2 - cx))
    const dy = (origin.top + origin.height / 2) - (cy + scale * (target.top + target.height / 2 - cy))
    el.style.transition = 'none'
    el.style.transform = `translate(${dx}px, ${dy}px) scale(${scale})`
    el.offsetHeight // force layout so the line above is committed before it's cleared next frame
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        if (!moverRef.current) return
        moverRef.current.style.transition = ''
        moverRef.current.style.transform = ''
        setVisible(true)
      })
    })
  }, [data, resetInspect])

  function handleClose() {
    setClosing(true)
    scrollThroughClose()
    // `closing` must be reset back to false once the exit animation finishes, in the same beat as
    // telling the parent to clear `data` — otherwise `!data && !closing` never becomes true again
    // after the very first close (parent's `data` goes null, but this component's own `closing`
    // state has nothing else that ever un-sets it), so the component keeps rendering forever: an
    // invisible (opacity-0, but still `fixed inset-0 z-50`) backdrop left sitting over the whole
    // page, silently swallowing every click underneath it. Reproduces on literally the second zoom
    // open/close of a session, not some rare edge case — caught by testing exactly that.
    setTimeout(() => {
      setClosing(false)
      onClose()
    }, CLOSE_ANIMATION_MS)
  }

  useEffect(() => {
    if (!data) return
    const n = data.versions?.length ?? 0
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') handleClose()
      // The arrow keys step through the owned versions, like tapping the next bubble
      else if (n > 1 && ['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp'].includes(e.key)) {
        e.preventDefault()
        const dir = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : -1
        setVi((i) => (Math.min(i, n - 1) + dir + n) % n)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data])

  if (!data && !closing) return null
  const d = lastData.current
  if (!d) return null

  // The version on show: its slab (or none = the raw card), price, credit, printing and count
  const versions = d.versions?.length ? d.versions : null
  const vIndex = versions ? Math.min(shown, versions.length - 1) : 0
  const picked = versions ? Math.min(vi, versions.length - 1) : 0
  const v = versions?.[vIndex]
  const many = (versions?.length ?? 0) > 1
  const hasSlabCopy = !!d.slab || !!versions?.some((x) => x.slab)
  const slab = v ? v.slab : d.slab
  const price = v ? v.marketPrice : d.marketPrice
  const priceEstimated = v ? v.priceEstimated : d.priceEstimated
  const priceSource = v ? v.priceSource : d.priceSource
  const rawEstimate = v ? v.rawEstimate : d.rawEstimate
  const slabLabel = v?.label ?? (slab ? `${slab.company}${slab.grade ? ` ${slab.grade}` : ''}` : '')
  const printing = v ? v.printing : d.printing
  const quantity = v ? v.quantity : d.quantity
  // The card on show: the picked version's own card when it's a different card (ZoomVersion.card)
  const dc = v?.card ? { ...d, ...v.card } : d
  const ebayCard = v?.card
    ? { ...d.ebayCard, name: v.card.name, number: v.card.number, set: v.card.setName ?? d.ebayCard?.set ?? '' }
    : v ? { ...d.ebayCard, gradingCompany: v.slab?.company, grade: v.slab?.grade } : d.ebayCard
  // The copy on show, in your Inventory — where it's edited or deleted (the Cardex never deletes)
  const editId = viewOnly ? undefined : (v?.cardId ?? d.inventoryId)
  // The swap between versions: the card tips away and fades out with a flash of light, and the next
  // one rises in from the other side, settling with a slight overshoot — like flipping through a
  // stack. Down the list = the card leaves upward.
  const dir = swapDir.current
  // Only transforms on the swap layer: opacity or a filter on an ancestor of the 3D card makes the
  // browser flatten it while they run — the raw card lost its rounded corners mid-swap and a slab's
  // edges / shine showed as a glare on its left, then both snapped back when the effect ended
  // (2026-11-19). So the fade is on each face (faceFade) and the flash is a light inside the face.
  const swapStyle: React.CSSProperties = swap === 'out'
    ? { transform: `translateY(${-dir * 22}px) rotateX(${dir * 32}deg) scale(0.84)`, transition: `transform ${SWAP_OUT_MS}ms cubic-bezier(.55,0,1,.45)` }
    : swap === 'pre'
    ? { transform: `translateY(${dir * 30}px) rotateX(${-dir * 32}deg) scale(0.84)`, transition: 'none' }
    : { transform: 'none', transition: `transform ${SWAP_IN_MS}ms cubic-bezier(.34,1.56,.64,1)` }
  const faceFade: React.CSSProperties = swap === 'out'
    ? { opacity: 0, transition: `opacity ${SWAP_OUT_MS}ms ease-in` }
    : swap === 'pre'
    ? { opacity: 0, transition: 'none' }
    : { opacity: 1, transition: `opacity ${SWAP_IN_MS * 0.6}ms ease-out, box-shadow 280ms ease-out` } // the shadow eases in as it lands
  // The flash of light as the card leaves and arrives (was brightness(1.7) on the whole layer)
  const swapFlash = (
    <div
      aria-hidden
      className="absolute inset-0 pointer-events-none rounded-[inherit]"
      style={{
        background: 'radial-gradient(circle at 50% 45%, rgba(255,255,255,0.75), rgba(255,255,255,0.25) 60%, rgba(255,255,255,0) 85%)',
        opacity: swap === 'idle' ? 0 : 0.7,
        transition: swap === 'out' ? `opacity ${SWAP_OUT_MS}ms ease-in` : swap === 'pre' ? 'none' : `opacity ${SWAP_IN_MS}ms ease-out`,
      }}
    />
  )
  const fadeStyle: React.CSSProperties = { opacity: swap === 'idle' ? 1 : 0.25, transition: 'opacity 180ms ease' }
  const ownedNote = (
    <span className="text-xs" style={{ color: dc.owned ? '#4f6a2a' : '#7a654a' }}>
      {dc.owned ? `✓ ${quantity > 1 ? `×${quantity} owned` : 'owned'}` : 'not collected'}
    </span>
  )

  // The owned-version bubbles (tap to swap) — a column beside the card on a computer; on a phone ONE
  // centred row above the info panel that scrolls sideways when they don't fit (never a second row;
  // the panel always stays centred — never pushed aside)
  const versionBubbles = (place: string, row = false) => (
    <div role="tablist" aria-label="Your copies of this card" aria-orientation={row ? 'horizontal' : 'vertical'} className={cn('card-zoom-versions gap-1.5', row ? 'flex-row flex-nowrap w-max mx-auto px-2 py-1.5' : 'flex-col', place)}>
            {versions!.map((ver, i) => {
              const on = i === picked
              return (
                <button
                  key={i}
                  role="tab"
                  aria-selected={on}
                  onClick={(e) => { setVi(i); e.currentTarget.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' }) }}
                  title={ver.card ? `${ver.card.name} · ${ver.label}` : ver.slab ? `Your ${ver.label} slab` : `Your ${ver.label.toLowerCase()} cop${ver.quantity > 1 ? 'ies' : 'y'}`}
                  className={cn(
                    'whitespace-nowrap text-[0.6875rem] font-bold leading-none px-2.5 py-1.5 rounded-full border shadow-lg backdrop-blur-md transition-all duration-200',
                    on ? 'scale-105' : 'hover:scale-105 hover:brightness-125',
                  )}
                  style={{
                    animationDelay: `${120 + i * 60}ms`,
                    ...(on
                      ? { background: 'linear-gradient(135deg, #f3cf72, #d39b2c)', color: '#2a1a05', borderColor: '#fbe7a8', boxShadow: '0 4px 16px -2px rgba(211,155,44,0.6)' }
                      : { background: 'rgba(18,14,10,0.72)', color: '#f1e6d2', borderColor: 'rgba(255,255,255,0.16)' }),
                  }}
                >
                  {ver.label}{ver.quantity > 1 ? ` ×${ver.quantity}` : ''}
                </button>
              )
            })}
    </div>
  )

  return (
    <div
      // Phone: everything hangs from a fixed spot near the top (the card never moves when the copy
      // bubbles or a taller panel appear — 2026-11-20); a computer keeps it centred. Not scrollable.
      className={cn('fixed inset-0 z-50 flex flex-col items-center justify-start sm:justify-center gap-4 px-4 pb-4 pt-[calc(env(safe-area-inset-top,0px)+3.75rem)] sm:p-4', closing && 'pointer-events-none')}
      onClickCapture={(e) => { if (quickSecondTap()) e.stopPropagation() }}
      onClick={(e) => { if (e.target === e.currentTarget) handleClose() }}
    >
      {/* The dimmed, blurred backdrop on its own layer behind everything (-z-10), with its own fade.
          On the container itself, iPhone Safari redrew the blur solid black whenever the 3D card
          inside changed — turned by a drag, or swapped to another copy (2026-11-20). A tap on it
          closes the view, as a tap on empty space always has. */}
      <div
        aria-hidden
        // No blur on a phone: re-blurring the whole page every frame while the card spins in was the
        // costliest part of the fly-in there (its stutter, 2026-11-20) — a touch darker instead
        className={cn('fixed inset-0 -z-10 card-zoom-backdrop bg-black/[0.86] sm:bg-black/80 sm:backdrop-blur-[4px]', closing && 'closing')}
        onClick={handleClose}
      />
      <button
        onClick={handleClose}
        className="absolute top-[calc(env(safe-area-inset-top,0px)+12px)] right-4 sm:top-6 sm:right-6 p-2 rounded-full bg-slate-900/80 border border-slate-700 text-slate-300 hover:text-ink hover:bg-slate-800 z-10"
      >
        <X size={18} />
      </button>

      {/* Click-through: only the card and the info panel themselves catch clicks, so a click on any
          empty space around or between them reaches the backdrop and closes the view */}
      {/* A sideways phone (phoneland) splits the screen: the card on the left, its info on the right
          (stacked, it ran off the top and bottom — 2026-11-20) */}
      <div className={cn('flex flex-col items-center gap-4 phoneland:flex-row phoneland:items-center phoneland:gap-8 pointer-events-none [&>*]:pointer-events-auto', closing && 'card-zoom-content closing')}>
        {/* The card's spot: as tall as the tallest of this card's copies (a slab, if any), with the
            card centred in it — so swapping slab ↔ raw never moves the bubbles or the panel below.
            --zoom-cap: a little smaller slab on a phone, so the panel fits under it. */}
        <div
          // Sideways phone: sized by the screen's height (--zoom-*-w), the card filling most of it
          className="!pointer-events-none flex items-center justify-center [--zoom-cap:calc(56dvh*0.64)] sm:[--zoom-cap:9999px] phoneland:[--zoom-slab-w:calc(88dvh*0.64)] phoneland:[--zoom-raw-w:calc(86dvh*5/7)] phoneland:[--zoom-land-w:min(52vw,calc(80dvh*7/5))]"
          style={hasSlabCopy ? { height: `calc(var(--zoom-slab-w, ${SLAB_ZOOM_WIDTH}) / 0.64)` } : undefined}
        >
        <div
          ref={moverRef}
          className="relative card-zoom-mover pointer-events-auto"
          style={slab
            // A real slab is the card plus a case: sized so the card inside comes out about as big
            // as a raw card's own zoom (300px), with the label and acrylic border on top of that
            ? { width: `var(--zoom-slab-w, ${SLAB_ZOOM_WIDTH})`, aspectRatio: '0.64', perspective: '1200px' }
            : d.landscape
            ? { width: 'var(--zoom-land-w, min(90vw, max(460px, 64vh)))', aspectRatio: '7 / 5', perspective: '1200px' }
            // The 300px floor gives way on short screens (an iPhone SE: card + bubbles + info ran off the
            // bottom, 2026-12-07); every taller phone comes out the same as before
            : { width: 'var(--zoom-raw-w, min(80vw, calc(70dvh * 5 / 7), max(min(300px, calc(46dvh * 5 / 7)), calc(54dvh * 5 / 7))))', aspectRatio: '5 / 7', perspective: '1200px' }}
        >
          {/* Version swap layer (swapStyle) — its own element, so the swap never fights the fly-in
              (the mover), the drag-to-turn (the tilter) or the flip (the flipper) for a transform.
              Carries the perspective on to the tilter below. */}
          <div className="relative w-full h-full" style={{ ...swapStyle, perspective: '1200px' }}>
          {/* Inspect layer — drag to turn the card in 3D (useCardInspect). Its own element because
              the flip animation below owns the flipper's transform. */}
          <div
            ref={inspect.ref}
            className={cn('card-zoom-tilter relative w-full h-full select-none', inspect.ready && 'ready')}
            {...inspect.handlers}
          >
          <div className={cn('relative w-full h-full card-zoom-flipper', visible && (cardSpin === 'off' ? 'fade-pop' : cardSpin === 'one' ? 'spin-one' : 'spin'))}>
            {/* Edge thickness: thin outlines stacked through the card's depth, so it has real sides
                when turned. A slab is a thick clear block; a raw card is a sliver. */}
            {Array.from({ length: slab ? SLAB_EDGE_LAYERS : CARD_EDGE_LAYERS }, (_, i) => {
              const depth = slab ? SLAB_DEPTH : CARD_DEPTH
              const layers = slab ? SLAB_EDGE_LAYERS : CARD_EDGE_LAYERS
              const z = -depth / 2 + (depth * (i + 1)) / (layers + 1)
              return (
                <div
                  key={i}
                  className={cn('absolute inset-0 pointer-events-none', slab ? 'rounded-[1.125rem]' : 'rounded-2xl')}
                  style={slab
                    ? { transform: `translateZ(${z}px)`, border: '1.5px solid rgba(220,232,246,0.3)', ...faceFade }
                    : { transform: `translateZ(${z}px)`, backgroundColor: '#1b1b22', ...faceFade }}
                />
              )
            })}
            {/* Front face — the real card. Not-owned cards stay dimmed/grayscale here too, same
                treatment as their grid tile (grayscale(1) + darkened, not just desaturated —
                matches card-unlock-reveal's own "before reveal" brightness elsewhere in this
                file), rather than "revealing" full color/brightness on zoom. */}
            {slab ? (
              <div
                className="card-zoom-face absolute inset-0 rounded-[1.125rem]"
                style={{ transform: `translateZ(${SLAB_DEPTH / 2}px)`, boxShadow: inspect.ready ? `0 0 0 1px rgba(255,255,255,0.45), 0 0 28px -4px ${d.glowColor}aa, 0 24px 70px -12px rgba(0,0,0,0.8)` : '0 0 0 1px rgba(255,255,255,0.45)', ...faceFade }}
              >
                <FullSlab slab={slab} name={dc.name} number={dc.number} setName={dc.setName}>
                  {dc.imageUrl
                    ? <ZoomImage url={dc.imageUrl} alt={dc.name} />
                    : <div className="w-full h-full flex items-center justify-center text-lg font-bold" style={{ backgroundColor: dc.rarityColor + '18', color: dc.rarityColor }}>#{dc.number}</div>}
                </FullSlab>
                <div className="card-zoom-glint absolute inset-0 rounded-[1.125rem] pointer-events-none" />
                <div className="absolute inset-0 rounded-[1.125rem] overflow-hidden pointer-events-none">{swapFlash}</div>
              </div>
            ) : (
            <div
              className="card-zoom-face absolute inset-0 rounded-2xl overflow-hidden"
              // the big soft shadow only once it has landed (inspect.ready): a blurred shadow on a turning
              // 3D face is repainted every frame on an iPhone — the flip stuttered (2026-11-27)
              style={{ transform: `translateZ(${CARD_DEPTH / 2}px)`, boxShadow: inspect.ready ? `0 0 0 2px ${d.glowColor}55, 0 20px 60px -12px rgba(0,0,0,0.7)` : `0 0 0 2px ${d.glowColor}55`, ...faceFade }}
            >
              {dc.imageUrl ? (
                <ZoomImage url={dc.imageUrl} alt={dc.name} filter={dc.owned ? 'none' : 'grayscale(1) brightness(0.55)'} />
              ) : (
                <img src={NO_CARD_IMAGE} alt={dc.name} className="w-full h-full object-cover rounded-[inherit]" style={{ filter: dc.owned ? 'none' : 'grayscale(1) brightness(0.55)' }} />
              )}
              <div className="card-zoom-glint absolute inset-0 pointer-events-none rounded-[inherit]" />
              {swapFlash}
            </div>
            )}
            {/* Back face — a generic card back (no real per-game back art exists), briefly visible
                twice mid-flip since it never actually shows for more than an instant */}
            <div
              className={cn('card-zoom-face card-zoom-face-back absolute inset-0 overflow-hidden flex items-center justify-center', slab ? 'rounded-[1.125rem]' : 'rounded-2xl')}
              style={{
                transform: `rotateY(180deg) translateZ(${(slab ? SLAB_DEPTH : CARD_DEPTH) / 2}px)`,
                background: `radial-gradient(circle at 50% 40%, ${d.glowColor}33, #0a0a0f 70%)`,
                boxShadow: `0 0 0 2px ${d.glowColor}55, 0 20px 60px -12px rgba(0,0,0,0.7)`,
              }}
            >
              {/* The back's emblem: the TCGHaven doorway in grey (no circle), about a third of the card, faint — a watermark — public/logo-card-back.webp,
                  the animation's last frame at 720px, greyed ahead of time (sharp on a 3× screen) */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/logo-card-back.webp" alt="" draggable={false} className="w-[38%] aspect-square object-contain" style={{ opacity: 0.17 }} />
            </div>
          </div>
          </div>
          </div>

          {/* Your versions of this card — a small column of bubbles off the card's bottom-right
              corner on a computer. On a phone there's no room beside the card, so they sit in a
              centred row above the info panel instead (below) — never over the card, never
              pushing the panel off centre. Tap one to swap. */}
          {visible && many && versionBubbles('hidden sm:flex phoneland:hidden absolute z-20 left-full ml-4 bottom-2 items-start')}

          {visible && (
            <div className={cn('card-zoom-glow-ring absolute inset-0 pointer-events-none', slab ? 'rounded-[1.125rem]' : 'rounded-2xl')} style={{ boxShadow: `0 0 60px 20px ${d.glowColor}` }} />
          )}
        </div>
        </div>

        {/* Two things had to be fixed for the expanding glow-ring above to stop showing over this
            panel, not just one: (1) `relative z-10` — card-zoom-glow-ring is `position: absolute`
            (plus its own scale animation, which alone also creates a stacking context), and per
            CSS stacking rules positioned/stacking-context elements paint above plain in-flow ones
            regardless of DOM order, so the panel needed to be positioned too, putting it in the
            same paint step where DOM order (it's after the glow) correctly wins. That alone wasn't
            enough, though — (2) this panel used to reuse `.card-glass`, whose background is only
            60% opaque (`bg-slate-900/60`) — so even with correct paint order, the glow (which can
            grow to 1.6x the card's own size, well into this panel's own space) still visibly
            bled THROUGH the translucent background from behind. Using a fully opaque background
            here instead (not `.card-glass`) blocks that regardless of how large the glow grows. */}
        {/* A sideways phone: the panel's slot is there (fixed width) from the first frame, so the card's
            final spot — measured to start the fly-in from the tapped tile — is where it really ends
            up. Without it the card was measured alone in the middle, then shoved left when the
            panel appeared (and again when a friend's price arrived): the flip started from the
            wrong place (2026-12-07). Elsewhere `contents` = no box, the layout as before. */}
        <div className="contents phoneland:flex phoneland:justify-center phoneland:w-[min(20rem,38vw)] phoneland:shrink-0">
        {visible && (
          // On a phone the version bubbles sit in a centred row above this panel (sm and up: beside
          // the card). The panel itself is always centred.
          <div className="flex flex-col items-center gap-2.5 max-w-full">
          {many && (
            // w-max + mx-auto inside an overflow box: centred while it fits, scrolls from the first
            // bubble (not clipped on the left) once it doesn't
            // It comes in like the info panel (card-zoom-versions-row, globals.css), just before it
            <div className="card-zoom-versions-row sm:hidden phoneland:block relative z-10 max-w-[calc(100vw-1.5rem)] phoneland:max-w-[40vw] overflow-x-auto no-scrollbar">
              {versionBubbles('flex', true)}
            </div>
          )}
          <div className={cn('card-zoom-panel relative z-10 bg-slate-900 border border-slate-800 rounded-2xl py-3 sm:py-3.5 flex flex-col items-center gap-1 sm:gap-1.5 text-center max-w-xs min-w-0', editId ? 'px-8' : 'px-5')}>
            {editId && (
              <Link
                href={`/inventory?card=${encodeURIComponent(editId)}`}
                title="Edit in Inventory"
                aria-label="Edit this card in your Inventory"
                className="absolute top-2 right-2 p-1.5 rounded-lg text-slate-500 hover:text-ink hover:bg-slate-800/70 transition-colors"
              >
                <Edit2 size={13} />
              </Link>
            )}
            <div className="text-base font-bold text-ink leading-tight"><CardName name={dc.name} /></div>
            {dc.setName && <div className="text-xs font-medium text-slate-400">{dc.setName}</div>}
            <div className="flex items-center gap-2 flex-wrap justify-center">
              <span className="text-xs text-slate-500">#{dc.number}</span>
              {dc.rarityLabel && (
                <span className="text-[0.6875rem] font-medium px-2 py-0.5 rounded-full" style={{ backgroundColor: dc.rarityColor + '22', color: dc.rarityColor }}>
                  {dc.rarityLabel}
                </span>
              )}
              {showPrinting(printing, dc.rarityLabel) && (
                <span className="text-[0.6875rem] font-medium px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-700">{printing}</span>
              )}
              {slab && (
                <span className="text-[0.6875rem] font-bold px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-600 border border-amber-500/30">
                  {slab.company}{slab.grade ? ` ${slab.grade}` : ''}
                </span>
              )}
            </div>
            {/* The version's price lines, rebuilt for each version (key): iPhone Safari left the old
                price and PriceCharting credit painted under the new ones when the same elements just
                changed their text mid-fade ("$9926.00" showing through "$1025.01", 2026-11-19) */}
            <div key={vIndex} className="flex flex-col items-center gap-1.5" style={fadeStyle}>
            {/* The price with "✓ owned" beside it — one line, not two (a smaller panel leaves the
                card room on a phone, 2026-11-20) */}
            {price > 0 && (
              <div className="flex items-baseline justify-center gap-2 flex-wrap">
                <span className="text-sm font-semibold text-ink">
                  {formatCurrency(price)}
                  {priceEstimated && (
                    <span className="ml-1.5 text-[0.6875rem] font-medium text-slate-500" title="No TCGplayer price yet — estimated from Cardmarket (EU), converted to USD">
                      Est.
                    </span>
                  )}
                </span>
                {!viewOnly && ownedNote}
              </div>
            )}
            {price > 0 && priceSource && <span><PriceChartingCredit label={priceSource.label} url={priceSource.url} /></span>}
            {price > 0 && v?.conditionNote && (
              <div className="text-[0.6875rem] text-slate-500">{v.conditionNote}</div>
            )}
            {price > 0 && slab && rawEstimate && (
              <div className="text-[0.6875rem] text-slate-500">Raw est. — no {slabLabel} sales on PriceCharting yet</div>
            )}
            </div>
            {!viewOnly && !(price > 0) && ownedNote}
            {/* A copy priced by PriceCharting links to its sales there instead (the credit above) */}
            {(!viewOnly || soldLink) && !(price > 0 && priceSource) && (
              <button
                onClick={() => openEbaySearch(ebayCard)}
                className="mt-0.5 sm:mt-1 text-[0.6875rem] text-slate-500 hover:text-ink underline underline-offset-2"
              >
                Search Recently Sold Listings
              </button>
            )}
          </div>
          </div>
        )}
        </div>
      </div>
    </div>
  )
}
