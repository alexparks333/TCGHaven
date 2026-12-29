'use client'

import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Loader2, Search, Plus, Eye, EyeOff, Pencil, Check, Wand2, AlertCircle, CheckCircle2, LocateFixed, FolderPlus, FolderTree, ScanSearch, Trash2, X, ChevronRight, ChevronDown, StickyNote, RefreshCw, ImagePlus, ZoomIn, ZoomOut, Hand, Layers, Merge } from 'lucide-react'
import {
  doc, setDoc, updateDoc, getDoc, deleteDoc, serverTimestamp, collection, query, where, getDocs, writeBatch, deleteField,
} from 'firebase/firestore'
import { rarityPatch, setPatch } from '@/scripts/lib/rarity-override.mjs'
import { RarityGroups } from '@/components/admin/RarityGroups'
import { useRarityOrder, saveSetRarityOrder, sortRarities } from '@/lib/rarityOrder'
import { ref, uploadBytes, getDownloadURL } from 'firebase/storage'
import { useStaff } from '@/components/admin/StaffAuthProvider'
import { staffDb as db, staffStorage as storage } from '@/lib/firebase/staff'
import { PriceChartingLink } from '@/components/admin/PriceChartingLink'
import { adminFetch } from '@/lib/firebase/authFetch'
import { regenerateSnapshot, refreshCatalogCaches, normNum, CARDEX_RARITY_ORDER } from '@/lib/api/catalog'
import { getAllSyncStatuses, getSyncStatus, type SyncStatus, type PokemonSourceReport } from '@/lib/api/syncStatus'
import { cn, RARITY_LABELS_BY_GAME, formatUSD } from '@/lib/utils'
import { GAME_COLORS, type Game, type CatalogKey } from '@/lib/types'
import { useScrollLock } from '@/lib/useScrollLock'
import { StaffModal } from '@/components/admin/StaffModal'
import { LorcanaPromoSort } from '@/components/admin/LorcanaPromoSort'
import { RiftboundBundleRepair } from '@/components/admin/RiftboundBundleRepair'
import { mergeCatalogCard, remapBadges } from '@/lib/cardMerges'
import type { MergedCardRef } from '@/lib/api/mergedCard'
import { saveBadgeCatalog } from '@/lib/badgeCatalog'
import type { BadgeCatalog } from '@/lib/badges'
import { CardName } from '@/components/CardName'
import { CategoriesPanel, groupSets, hasCategories, useCategories } from '@/components/admin/CatalogCategories'
import { cardImage } from '@/lib/cardImage'
import { ALL_GAMES } from '@/lib/types'
import { timeAgo } from '@/lib/timeAgo'

interface SetOption {
  code: string
  name: string
  releaseDate: string
  cardCount?: number
  isCustom?: boolean
  series?: string // Pokémon's era — the set picker's sections for Pokémon
}

// A card whose set and name live in its Needs Review record (every sync rebuilds it from that), so
// edits go through POST /api/set-registry/placements: Riftbound's and Lorcana's TCGplayer promo
// cards are all `tcg-` cards; Pokémon's and One Piece's `tcg-` cards also include whole sets and
// versions built from TCGplayer (synced like any other card), so only the review's carry `fromReview`.
// Games whose sets live on registry/main and can be tidied in Admin Catalog: Merge into… and the
// empty-sets notice (lib/api/emptySets.ts EMPTY_SET_GAMES)
const MERGE_SET_GAMES: Game[] = ['onepiece', 'lorcana', 'riftbound']

/** The fields a move to another set writes — one rule for Edit card, Merge into… and tick-and-move.
 *  One Piece: the set name only (a card's own `set` is its printed code prefix, kept as it is). */
function setFieldsFor(game: string, target: { name: string; code?: string }): Record<string, string> {
  if (game === 'riftbound') return { setName: target.name, setCode: target.code ?? '' }
  if (game === 'onepiece') return { setName: target.name }
  return { setName: target.name, ...(target.code ? { set: target.code } : {}) }
}

function isReviewCard(game: string, card: Pick<CatalogCard, 'id' | 'fromReview'>): boolean {
  if (!card.id.startsWith('tcg-')) return false
  if (game === 'riftbound' || game === 'lorcana') return true
  return (game === 'pokemon' || game === 'onepiece') && !!card.fromReview
}

interface CatalogCard {
  id: string
  name: string
  number: string
  set?: string
  setCode?: string
  setName: string
  rarity?: string
  publicCode?: string
  imageUrl: string
  marketPrice?: number
  marketPriceFoil?: number
  isCustom?: boolean
  isHidden?: boolean
  mergedCard?: MergedCardRef // merged away: the card kept in its place (lib/cardMerges.ts)
  priceSource?: string // Pokémon backup prices: 'tcgplayer-backup' | 'cardmarket'; 'manual' / 'pricecharting' — scripts/lib/stagnant.mjs
  tcgProductId?: number // a hand-added card linked to its TCGplayer product (hand-added-tcgplayer.mjs)
  rarityOverride?: string // a rarity staff set by hand (Rarity dropdown / Rarity groups) — syncs keep it
  rarityAuto?: string     // …and the rarity the sync reports, to go back to (scripts/lib/rarity-override.mjs)
  setOverride?: { setName: string; setCode?: string; set?: string } // a set staff moved it to (Edit card → Set) — syncs keep it
  setAuto?: { setName?: string; setCode?: string; set?: string }    // …and the set the sync files it under
  // Pokémon: a TCGplayer promo product from Needs Review (its set lives in the review record).
  // Riftbound's and Lorcana's are every `tcg-` card — see isReviewCard().
  fromReview?: boolean
  // Set-level fact, not stored per card — populated client-side from the active set (browse
  // mode) or passed through by the whole-catalog search route (search mode, where rows span
  // multiple sets so it can't just be read off one shared "active set").
  releaseDate?: string
  // Present at runtime on the underlying Firestore doc (spread straight through by the admin
  // catalog routes) but not previously typed on the frontend — surfaced in the per-card expand
  // panel below. lowPriceNM/lowPriceNMFoil: Pokemon/Riftbound only. cardType/tags: Riftbound only.
  lowPriceNM?: number
  lowPriceNMFoil?: number
  cardType?: string
  tags?: string[]
  // Free-text field an admin can attach to any card — never sourced from a scraper, purely a
  // curation aid (e.g. "error card", "reprint of X", "watch for reprint"). Persists on the
  // Firestore doc like any other field.
  notes?: string
}

interface LookupCandidate {
  name?: string
  imageUrl?: string
  marketPrice?: number
  marketPriceFoil?: number
  rarity?: string
  source: string
  note?: string
}

const GAMES: Game[] = [...ALL_GAMES]

// ── Sync Card Data ──────────────────────────────────────────────────────────
// Runs directly against Firestore via app/api/sync/{game}/route.ts — one plain, synchronous
// request per game, no build/restart step (see CLAUDE.md §14). Works identically against
// localhost and the deployed Vercel app, since neither writes to the local filesystem anymore.

interface GameSyncResult {
  setCount: number
  newSets?: string[]
  newRarities?: string[]
  rarities?: string[]
  totalBrokenImages?: number
  newlyBrokenImages?: number
  newlyFixedImages?: number
  newPlacements?: number
  sourceReport?: PokemonSourceReport
  unplaced?: number
  groupMatches?: Array<{ setName: string; matched: boolean; confidence: number | null }>
}

interface GameSyncState {
  status: 'idle' | 'running' | 'done' | 'error'
  error?: string
  result?: GameSyncResult
}

// 'pokemon-jp' is the Japanese Pokémon catalog (its own sync — app/api/sync/pokemon-jp).
type SyncJob = Game | 'pokemon-jp'

const SYNC_GAMES: { game: SyncJob; label: string }[] = [
  { game: 'pokemon', label: 'Pokémon' },
  { game: 'pokemon-jp', label: 'Pokémon (Japanese)' },
  { game: 'lorcana', label: 'Lorcana' },
  { game: 'riftbound', label: 'Riftbound' },
  { game: 'onepiece', label: 'One Piece' },
  { game: 'mtg', label: 'Magic: The Gathering' },
  { game: 'yugioh', label: 'Yu-Gi-Oh!' },
  { game: 'swu', label: 'Star Wars: Unlimited' },
  { game: 'gundam', label: 'Gundam' },
  { game: 'fab', label: 'Flesh and Blood' },
  { game: 'digimon', label: 'Digimon' },
  { game: 'palworld', label: 'Palworld' },
  { game: 'cyberpunk', label: 'Cyberpunk' },
  { game: 'mlp', label: 'My Little Pony' },
]

// "Sync all" (top right of the Sync page): every game but Magic — Magic already syncs daily on its
// own (.github/workflows/sync-mtg.yml) and is by far the heaviest run (~4.5 min, its own button).
// A few at a time, Pokémon first (the longest), so the syncs don't all hit TCGplayer and Firestore at once.
const SYNC_ALL_GAMES = SYNC_GAMES.filter((g) => g.game !== 'mtg').map((g) => g.game)
const SYNC_ALL_AT_ONCE = 3


export function SyncPanel({ heading }: { heading?: React.ReactNode }) {
  // The staff portal only renders for staff, so this is always true here; kept as a guard.
  const isAdmin = !!useStaff().member
  const [state, setState] = useState<Record<SyncJob, GameSyncState>>({
    pokemon: { status: 'idle' }, 'pokemon-jp': { status: 'idle' }, lorcana: { status: 'idle' }, riftbound: { status: 'idle' }, onepiece: { status: 'idle' }, mtg: { status: 'idle' }, yugioh: { status: 'idle' },
    swu: { status: 'idle' }, gundam: { status: 'idle' }, fab: { status: 'idle' }, digimon: { status: 'idle' }, palworld: { status: 'idle' }, cyberpunk: { status: 'idle' }, mlp: { status: 'idle' },
  })
  // Last-known status per game, including from runs this session never triggered — the
  // automatic twice-daily cron, or an admin syncing from a different browser/device. Without this, a
  // failed cron run at 3am stays invisible until someone notices the catalog looks stale days
  // later; sync_status/{game} is what makes that visible here instead.
  const [lastStatus, setLastStatus] = useState<Partial<Record<SyncJob, SyncStatus>>>({})
  const [mtgCheck, setMtgCheck] = useState<SyncStatus | null>(null)

  useEffect(() => {
    if (!isAdmin) return
    getAllSyncStatuses().then(setLastStatus).catch(() => {})
    getSyncStatus('mtg-new-set-check').then(setMtgCheck).catch(() => {})
  }, [isAdmin])

  const [allProgress, setAllProgress] = useState<{ done: number; total: number } | null>(null)

  if (!isAdmin) return null

  async function syncAll() {
    if (allProgress) return
    const queue = SYNC_ALL_GAMES.filter((g) => state[g].status !== 'running')
    let done = 0
    setAllProgress({ done, total: queue.length })
    const worker = async () => {
      for (let g = queue.shift(); g; g = queue.shift()) {
        await runSync(g)
        setAllProgress((p) => (p ? { ...p, done: ++done } : p))
      }
    }
    await Promise.all(Array.from({ length: SYNC_ALL_AT_ONCE }, worker))
    setAllProgress(null)
  }

  async function runSync(game: SyncJob) {
    setState((s) => ({ ...s, [game]: { status: 'running' } }))
    try {
      const res = await adminFetch(`/api/sync/${game}`, { method: 'POST' })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        setState((s) => ({ ...s, [game]: { status: 'error', error: data.error ?? `Request failed (${res.status})` } }))
        return
      }
      setState((s) => ({ ...s, [game]: { status: 'done', result: data } }))
      getSyncStatus(game).then((st) => st && setLastStatus((prev) => ({ ...prev, [game]: st }))).catch(() => {})
    } catch {
      setState((s) => ({ ...s, [game]: { status: 'error', error: 'Could not reach the server.' } }))
    }
  }

  return (
    <>
    <div className="mb-6 flex items-start justify-between gap-4 flex-wrap">
      <div>{heading}</div>
      <button
        onClick={syncAll}
        disabled={!!allProgress}
        title="Sync every game except Magic (it syncs daily on its own — use its button below), a few at a time"
        className={cn(
          'shrink-0 flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold transition-all',
          allProgress ? 'bg-slate-800 text-slate-500 cursor-not-allowed' : 'bg-violet-600 text-white hover:bg-violet-500',
        )}
      >
        {allProgress ? <Loader2 size={15} className="animate-spin" /> : <RefreshCw size={15} />}
        {allProgress ? `Syncing… ${allProgress.done}/${allProgress.total}` : 'Sync all'}
      </button>
    </div>
    <div className="card-glass p-5 mb-6">
      <h2 className="text-ink font-semibold mb-1">Sync Card Data</h2>
      <p className="text-slate-400 text-sm mb-4">
        Re-downloads a game&apos;s catalog and registers any newly-found sets. Each game syncs
        independently — Pokémon has by far the most sets/cards, so it can take a while.
      </p>
      <div className="space-y-3">
        {SYNC_GAMES.map(({ game, label }) => {
          const s = state[game]
          const running = s.status === 'running'
          const last = lastStatus[game]
          return (
            <div key={game} className="border-t border-slate-800 pt-3 first:border-t-0 first:pt-0">
              <div className="flex items-center justify-between gap-4">
                <span className="text-sm text-ink font-medium">{label}</span>
                <button
                  onClick={() => runSync(game)}
                  disabled={running}
                  className={cn(
                    'shrink-0 flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-medium transition-all',
                    running
                      ? 'bg-slate-800 text-slate-500 cursor-not-allowed'
                      : 'bg-violet-600 text-white hover:bg-violet-500',
                  )}
                >
                  {running ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}
                  Sync
                </button>
              </div>

              {/* Last-known status — from this session's own click, the automatic cron, or a
                  sync from another device, whichever is more recent. Shown whenever this
                  session hasn't already displayed a fresher result of its own below. Only
                  rendered when last.ok — recordSyncStatus() merges rather than replaces, so a
                  failed run's write leaves an earlier successful run's newRarities/broken-image
                  counts sitting in the doc; showing them next to a failure would look like this
                  run found them, when it never got far enough to check anything. */}
              {s.status === 'idle' && last && (
                <div className={cn('flex items-center gap-1.5 text-xs mt-2', last.ok ? 'text-slate-500' : 'text-red-600')}>
                  {last.ok ? <CheckCircle2 size={12} /> : <AlertCircle size={12} />}
                  <span>
                    Last sync {timeAgo(last.at)}{last.ok ? (last.setCount != null ? ` — ${last.setCount} sets` : '') : ` — failed: ${last.error}`}
                  </span>
                </div>
              )}
              {s.status === 'idle' && last?.ok && (() => {
                // A daily CLI run saves every rarity it saw; a button run, just the new ones
                const fresh = last.newRarities ?? (last.rarities ?? []).filter((r) => !(r in CARDEX_RARITY_ORDER))
                return fresh.length ? (
                  <div className="text-xs text-amber-600 mt-1">
                    New rarity value{fresh.length > 1 ? 's' : ''} from last sync: {fresh.join(', ')} — needs a color/label in CardexPage.tsx.
                  </div>
                ) : null
              })()}
              {s.status === 'idle' && last?.ok && !!last.totalBrokenImages && (
                <div className="text-xs text-amber-600 mt-1">
                  {last.totalBrokenImages} card image{last.totalBrokenImages > 1 ? 's' : ''} still unavailable upstream (rechecked every sync).
                </div>
              )}
              {game === 'mtg' && s.status === 'idle' && mtgCheck?.ok && !!mtgCheck.newSets?.length && (
                <div className="text-xs text-amber-600 mt-1">
                  New Scryfall set{mtgCheck.newSets.length > 1 ? 's' : ''} not yet synced: {mtgCheck.newSets.join(', ')}
                </div>
              )}

              {s.status === 'error' && (
                <div className="flex items-start gap-2 text-red-600 text-xs bg-red-100/30 border border-red-200/50 rounded-lg px-3 py-2 mt-2">
                  <AlertCircle size={14} className="shrink-0 mt-0.5" />
                  <span>{s.error}</span>
                </div>
              )}

              {s.status === 'done' && s.result && (
                <div className="text-xs text-slate-400 mt-2 space-y-1">
                  <div className="flex items-center gap-1.5 text-emerald-600">
                    <CheckCircle2 size={13} />
                    <span>{s.result.setCount} sets synced</span>
                  </div>
                  {!!s.result.newSets?.length && (
                    <div>
                      New set{s.result.newSets.length > 1 ? 's' : ''} found: {s.result.newSets.join(', ')}
                      {game === 'pokemon' || game === 'pokemon-jp' || game === 'mtg' ? ' — already visible in the set picker automatically.' : ' — flagged for review below.'}
                    </div>
                  )}
                  {!!s.result.newPlacements && (
                    <div>
                      {s.result.newPlacements} new TCGplayer card{s.result.newPlacements > 1 ? 's' : ''} added to sets
                      {s.result.unplaced ? ` (${s.result.unplaced} couldn't be placed)` : ''} — check them on{' '}
                      <a href="/admin/review" className="underline">Needs Review</a>.
                    </div>
                  )}
                  {game === 'pokemon' && s.result.sourceReport && (
                    <div>
                      TCGplayer (main source): {s.result.sourceReport.linked.toLocaleString()} cards matched to GitHub,{' '}
                      {s.result.sourceReport.variants.toLocaleString()} TCGplayer-only versions
                      {s.result.sourceReport.newSets.length > 0 && <>, sets GitHub doesn&apos;t have yet: {s.result.sourceReport.newSets.map((x) => `${x.name} (${x.cards})`).join(', ')}</>}
                      . GitHub (check) disagrees on {s.result.sourceReport.differences} card{s.result.sourceReport.differences === 1 ? '' : 's'}
                      {s.result.sourceReport.skippedGroups.length > 0 && <span className="text-amber-600"> · {s.result.sourceReport.skippedGroups.length} group(s) skipped this sync</span>}
                      {s.result.sourceReport.stalePriceSets.length > 0 && <span className="text-amber-600"> · prices kept from last sync for {s.result.sourceReport.stalePriceSets.length} set(s)</span>}
                      .
                    </div>
                  )}
                  {!!s.result.newRarities?.length && (
                    <div className="text-amber-600">
                      New rarity value{s.result.newRarities.length > 1 ? 's' : ''} found: {s.result.newRarities.join(', ')} — the rarity toggle
                      already works for {s.result.newRarities.length > 1 ? 'them' : 'it'}, but needs a color/label added in CardexPage.tsx&apos;s
                      RARITY_COLORS/RARITY_LABELS_BY_GAME for full polish.
                    </div>
                  )}
                  {!!s.result.newlyFixedImages && (
                    <div className="text-emerald-600">
                      {s.result.newlyFixedImages} previously-broken card image{s.result.newlyFixedImages > 1 ? 's' : ''} now resolve upstream.
                    </div>
                  )}
                  {!!s.result.newlyBrokenImages && (
                    <div className="text-amber-600">
                      {s.result.newlyBrokenImages} new card image{s.result.newlyBrokenImages > 1 ? 's' : ''} unavailable upstream (will recheck next sync).
                    </div>
                  )}
                  {!!s.result.totalBrokenImages && (
                    <div>{s.result.totalBrokenImages} card image{s.result.totalBrokenImages > 1 ? 's' : ''} total still unavailable.</div>
                  )}
                  {!!s.result.groupMatches?.length && (
                    <div>
                      TCGPlayer matches:{' '}
                      {s.result.groupMatches.map((m) => (
                        <span key={m.setName} className="inline-block mr-2">
                          {m.setName}: {m.matched ? `matched (${Math.round((m.confidence ?? 0) * 100)}%)` : 'no confident match — needs manual group ID'}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )
        })}
      </div>
    </div>
    </>
  )
}

export function CatalogBrowser() {
  // The staff portal only renders for staff, so this is always true here; kept as a guard.
  const isAdmin = !!useStaff().member
  const [activeGame, setActiveGame] = useState<Game>('riftbound')
  const [sets, setSets] = useState<SetOption[]>([])
  const [activeSet, setActiveSet] = useState<SetOption | null>(null)
  const [cards, setCards] = useState<CatalogCard[]>([])
  // The category clean-up tools (2026-12-29): registry sets with no cards (lib/api/emptySets.ts), and
  // Merge into… — every card of the open set moved to another one, as hand overrides the syncs keep
  const [emptySets, setEmptySets] = useState<string[]>([])
  const [mergeOpen, setMergeOpen] = useState(false)
  const [promoSortOpen, setPromoSortOpen] = useState(false) // Lorcana: Sort promos (lib/api/lorcanaPromoSort.ts)
  const [bundleFixOpen, setBundleFixOpen] = useState(false) // Riftbound: Fix Bundles (lib/api/riftboundBundleRepair.ts)
  const [keepId, setKeepId] = useState<string | null>(null) // two ticked cards: the one that stays (Merge)
  const [mergeTarget, setMergeTarget] = useState('')
  const [merging, setMerging] = useState(false)
  // Rarity bubbles above the table (2026-11-24): pick any number to narrow the list; none = every card
  const [rarityPick, setRarityPick] = useState<Set<string>>(new Set())
  // Rarity groups (scripts/lib/rarity-override.mjs): the window, groups added there that no card is in
  // yet (per set, while the page is open), and a move being saved
  const [rarityGroupsOpen, setRarityGroupsOpen] = useState(false)
  const [addedRarities, setAddedRarities] = useState<Record<string, string[]>>({})
  const [rarityBusy, setRarityBusy] = useState(false)
  // Each set's bubble order (lib/rarityOrder.ts) — the Cardex follows it too
  const { order: rarityOrders, reload: reloadRarityOrders } = useRarityOrder(db, activeGame)
  async function saveRarityOrder(list: string[]) {
    if (!activeSet) return
    try {
      await saveSetRarityOrder(db, activeGame, activeSet.name, list)
      reloadRarityOrders()
    } catch (err) {
      setActionError(`Couldn't save the order — ${(err as Error).message}`)
    }
  }
  const [loadingSets, setLoadingSets] = useState(false)
  const [loadingCards, setLoadingCards] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)
  const [actionSuccess, setActionSuccess] = useState<string | null>(null)
  const [showAddForm, setShowAddForm] = useState(false)
  const [addFormPrefill, setAddFormPrefill] = useState<Partial<CatalogCard> | null>(null)
  const [showNewSetForm, setShowNewSetForm] = useState(false)
  const [deletingSet, setDeletingSet] = useState(false)
  const [showRawSourceCheck, setShowRawSourceCheck] = useState(false)
  const [showCategories, setShowCategories] = useState(false)
  const { categories, reload: reloadCategories, act: categoryAction } = useCategories(activeGame)
  const setSections = groupSets(activeGame, sets, categories)
  const [editingCard, setEditingCard] = useState<CatalogCard | null>(null)
  const [jumpName, setJumpName] = useState('')
  const [jumpNumber, setJumpNumber] = useState('')
  const [jumpNameMissed, setJumpNameMissed] = useState(false)
  const [jumpNumberMissed, setJumpNumberMissed] = useState(false)
  const [highlightedId, setHighlightedId] = useState<string | null>(null)
  const [pendingJumpId, setPendingJumpId] = useState<string | null>(null)
  const [globalQuery, setGlobalQuery] = useState('')
  const [globalResults, setGlobalResults] = useState<CatalogCard[]>([])
  const [globalSearching, setGlobalSearching] = useState(false)
  const isSearchMode = globalQuery.trim().length >= 2
  const rowRefs = useRef(new Map<string, HTMLTableRowElement>())
  const highlightTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  // Cards whose price nothing updates on its own (scripts/lib/stagnant.mjs) — the "stagnant" tag,
  // and the only synced cards whose price can be typed here. Staff only.
  const [stagnantIds, setStagnantIds] = useState<Set<string>>(new Set())
  useEffect(() => {
    let live = true
    setStagnantIds(new Set())
    adminFetch(`/api/admin/catalog/stagnant?game=${activeGame}`)
      .then((r) => (r.ok ? r.json() : { cards: [] }))
      .then((d: { cards: Array<{ id: string }> }) => { if (live) setStagnantIds(new Set(d.cards.map((c) => c.id))) })
      .catch(() => {})
    return () => { live = false }
  }, [activeGame])

  useEffect(() => {
    let stale = false
    setLoadingSets(true)
    fetch(`/api/sets?game=${activeGame}`)
      .then((r) => (r.ok ? r.json() : []))
      .then((data: SetOption[]) => {
        if (stale) return
        setSets(data)
        setActiveSet(data[0] ?? null)
      })
      .catch(() => {})
      .finally(() => { if (!stale) setLoadingSets(false) })
    return () => { stale = true }
  }, [activeGame])

  // Sets and categories change in other tabs too (Needs Review makes sets) — re-read them when
  // you come back to this tab, keeping whichever set is open.
  useEffect(() => {
    const onFocus = () => {
      fetch(`/api/sets?game=${activeGame}&fresh=${Date.now()}`, { cache: 'no-store' })
        .then((r) => (r.ok ? r.json() : null))
        .then((data: SetOption[] | null) => {
          if (!data?.length) return
          setSets(data)
          setActiveSet((cur) => {
            const same = cur && data.find((s) => s.name === cur.name)
            if (!same) return data[0] // the open set was deleted elsewhere
            // Same set, unchanged: keep the object so the card table doesn't reload on every focus
            return JSON.stringify(same) === JSON.stringify(cur) ? cur : same
          })
        })
        .catch(() => {})
      reloadCategories()
    }
    window.addEventListener('focus', onFocus)
    return () => window.removeEventListener('focus', onFocus)
  }, [activeGame, reloadCategories])

  // Whole-catalog search results are game-scoped and would otherwise show stale matches from
  // whatever game was active before switching tabs.
  // Anything open belongs to the old game — an edit form left open would write into the new
  // game's collection.
  useEffect(() => {
    setGlobalQuery(''); setGlobalResults([])
    setEditingCard(null); setShowAddForm(false); setAddFormPrefill(null); setShowRawSourceCheck(false); setShowNewSetForm(false)
  }, [activeGame])

  // Bumped after a merge or move, so open search results are fetched again (they were left showing
  // the card as it was — 2026-12-29)
  const [searchNonce, setSearchNonce] = useState(0)
  useEffect(() => {
    const q = globalQuery.trim()
    if (q.length < 2) { setGlobalResults([]); setGlobalSearching(false); return }
    let stale = false
    setGlobalSearching(true)
    const timer = setTimeout(() => {
      adminFetch(`/api/admin/catalog/search?game=${activeGame}&q=${encodeURIComponent(q)}`)
        .then((r) => (r.ok ? r.json() : []))
        .then((data: CatalogCard[]) => { if (!stale) setGlobalResults(data) })
        .catch(() => { if (!stale) setGlobalResults([]) })
        .finally(() => { if (!stale) setGlobalSearching(false) })
    }, 300)
    return () => { stale = true; clearTimeout(timer) }
  }, [globalQuery, activeGame, searchNonce])

  // Re-fetches the set picker and jumps to a specific set by name (used after creating a new
  // one) — /api/sets is server-cached indefinitely (see invalidateSetsCache in lib/api/search.ts,
  // called by the set-registry POST route before this runs), so this refetch actually reflects it.
  function reloadSets(jumpToSetName?: string) {
    setLoadingSets(true)
    // ?fresh: right after a write — not the CDN's (or the server's) cached list
    fetch(`/api/sets?game=${activeGame}&fresh=${Date.now()}`, { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : []))
      .then((data: SetOption[]) => {
        setSets(data)
        setActiveSet((jumpToSetName ? data.find((s) => s.name === jumpToSetName) : undefined) ?? data[0] ?? null)
      })
      .catch(() => {})
      .finally(() => setLoadingSets(false))
  }

  // useCallback (not a plain function) so the effect below can safely list it as a dependency —
  // a plain function is a fresh reference every render, which would either need omitting from
  // the deps array (the exhaustive-deps lint warning this used to have) or, if added naively,
  // re-run the effect on every render since a new function reference never equals the last one.
  // Only the latest request may fill the table — switching sets quickly used to let an earlier
  // set's slower response land last and show its cards under the new set's name.
  const loadSeq = useRef(0)
  const loadCards = useCallback(() => {
    if (!activeSet) return
    const seq = ++loadSeq.current
    setLoadingCards(true)
    setCards([])
    const setReleaseDate = activeSet.releaseDate
    adminFetch(`/api/admin/catalog?game=${activeGame}&set=${encodeURIComponent(activeSet.name)}`)
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`)
        return r.json()
      })
      .then((data: CatalogCard[]) => { if (seq === loadSeq.current) setCards(data.map((c) => ({ ...c, releaseDate: setReleaseDate }))) })
      // A failed load used to leave the PREVIOUS set's cards on screen with no warning
      .catch((err) => { if (seq === loadSeq.current) setActionError(`Couldn't load ${activeSet.name}'s cards (${(err as Error).message}) — is the server running?`) })
      .finally(() => { if (seq === loadSeq.current) setLoadingCards(false) })
  }, [activeGame, activeSet])

  useEffect(() => {
    loadCards()
    setJumpName(''); setJumpNumber(''); setJumpNameMissed(false); setJumpNumberMissed(false)
  }, [loadCards])

  // The card being acted on might currently be displayed via the per-set `cards` list or via
  // whole-catalog `globalResults` (search mode) — check both rather than assuming one.
  function findDisplayedCard(id: string): CatalogCard | undefined {
    return cards.find((c) => c.id === id) ?? globalResults.find((c) => c.id === id)
  }

  /** Move cards to another rarity — each a hand override the syncs keep (rarityPatch: back to the sync's own = cleared) */
  async function moveRarity(list: { id: string; rarity?: string; rarityOverride?: string; rarityAuto?: string }[], to: string) {
    setActionError(null)
    setActionSuccess(null)
    const patches = new Map(list.map((c) => [c.id, rarityPatch(c, to)]))
    const apply = (c: CatalogCard): CatalogCard => {
      const p = patches.get(c.id)
      return p ? { ...c, rarity: p.rarity, rarityOverride: p.rarityOverride ?? undefined, rarityAuto: p.rarityAuto ?? undefined } : c
    }
    setCards((prev) => prev.map(apply))
    setGlobalResults((prev) => prev.map(apply))
    setRarityBusy(true)
    try {
      const ids = Array.from(patches.keys())
      for (let i = 0; i < ids.length; i += 400) {
        const batch = writeBatch(db)
        for (const id of ids.slice(i, i + 400)) {
          const p = patches.get(id)!
          batch.update(doc(db, 'catalog', activeGame, 'cards', id), {
            rarity: p.rarity,
            rarityOverride: p.rarityOverride ?? deleteField(),
            rarityAuto: p.rarityAuto ?? deleteField(),
            updatedAt: serverTimestamp(),
          })
        }
        await batch.commit()
      }
      await refreshCatalogCaches(activeGame)
      if (list.length > 1) setActionSuccess(`Moved ${list.length} cards to ${rarityLabel(activeGame, to)}.`)
    } catch (err) {
      console.error(err)
      setActionError(`Couldn't change the rarity — ${(err as Error).message}`)
      loadCards()
    } finally {
      setRarityBusy(false)
    }
  }

  async function toggleHideCard(id: string) {
    setActionError(null)
    setActionSuccess(null)
    const current = findDisplayedCard(id)
    if (!current) return
    const nextHidden = !current.isHidden
    // Optimistic: flip it in local state immediately so the row updates instantly and another
    // card can be hidden right away, instead of waiting on a full table reload every click.
    // Applied to both lists — whichever one isn't currently rendered just stays in sync for
    // when the admin switches back to it.
    setCards((prev) => prev.map((c) => (c.id === id ? { ...c, isHidden: nextHidden } : c)))
    setGlobalResults((prev) => prev.map((c) => (c.id === id ? { ...c, isHidden: nextHidden } : c)))
    try {
      await updateDoc(doc(db, 'catalog', activeGame, 'cards', id), { hidden: nextHidden, updatedAt: serverTimestamp() })
      await refreshCatalogCaches(activeGame)
    } catch (err) {
      setCards((prev) => prev.map((c) => (c.id === id ? { ...c, isHidden: !nextHidden } : c)))
      setGlobalResults((prev) => prev.map((c) => (c.id === id ? { ...c, isHidden: !nextHidden } : c)))
      setActionError(`Hide/unhide failed: ${(err as Error).message}`)
    }
  }

  // Permanently removes a card doc — restricted to isCustom cards (see CardTable's Delete
  // button gating) since those are the only ones with no other source of truth to regenerate
  // them. Unlike hide, this can't be undone, so it's confirmed here rather than optimistic.
  // Saves an edit to a catalog card. The Admin Catalog is the source of truth: it auto-applies
  // for everyone, no confirm gate. (Edits used to also patch the editing account's OWN inventory
  // copies of the card; the staff portal has no inventory, so that's gone.)
  async function saveCardEdit(id: string, patch: Record<string, unknown>) {
    setActionError(null)
    setActionSuccess(null)
    const movedTo = typeof patch.setName === 'string' ? sets.find((s) => s.name === patch.setName) ?? null : null
    const local: Record<string, unknown> = {}
    try {
      const reviewCard = isReviewCard(activeGame, findDisplayedCard(id) ?? { id })
      if (movedTo && reviewCard) {
        // A Needs Review card's set is its review record's — the sync rebuilds it from that. The
        // route moves the catalog card too (and gives a Riftbound one its new set's code).
        const res = await adminFetch('/api/set-registry/placements', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ game: activeGame, changes: [{ productId: Number(id.slice(4)), setName: movedTo.name, reviewed: true }] }),
        })
        if (!res.ok) throw new Error((await res.json().catch(() => null))?.error ?? `Move failed (${res.status})`)
        delete patch.setName
      }
      // `write` goes to Firestore (a cleared field = deleteField(), never undefined — rule 2);
      // `local` is the same change for this page's state
      const write: Record<string, unknown> = { ...patch }
      const add = (fields: Record<string, unknown>) => {
        for (const [k, v] of Object.entries(fields)) {
          write[k] = v ?? deleteField()
          local[k] = v ?? undefined
        }
      }
      // A move to another set is a hand override every sync keeps (scripts/lib/rarity-override.mjs setPatch)
      // — without it the sync put the card back in the set its source files it under
      if (movedTo && !reviewCard) add(setPatch(findDisplayedCard(id) ?? {}, setFieldsFor(activeGame, movedTo)))
      // A rarity changed here is a hand override too, like the Rarity dropdown — without it the
      // second sync after the edit put the sync's rarity back
      if (typeof patch.rarity === 'string') add(rarityPatch(findDisplayedCard(id) ?? {}, patch.rarity))
      if (Object.keys(write).length) await updateDoc(doc(db, 'catalog', activeGame, 'cards', id), { ...write, updatedAt: serverTimestamp() })
      // A card from Needs Review (`tcg-…`) is rebuilt by every sync from its review record, so a
      // rename has to be saved there too, or the next sync puts the old name back.
      if (reviewCard && typeof patch.name === 'string') {
        const res = await adminFetch('/api/set-registry/placements', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ game: activeGame, changes: [{ productId: Number(id.slice(4)), displayName: patch.name }] }),
        })
        // 404 = a promo the review doesn't track: the catalog edit above is all there is
        if (!res.ok && res.status !== 404) throw new Error(`the catalog card was renamed, but its Needs Review record wasn't (${(await res.json().catch(() => null))?.error ?? res.status}) — the next sync would put the old name back; try again`)
      }
      await refreshCatalogCaches(activeGame)
    } catch (err) {
      setActionError(`Edit failed: ${(err as Error).message}`)
      return
    }
    setEditingCard(null)
    Object.assign(patch, local)
    if (movedTo) Object.assign(patch, { setName: movedTo.name })
    // Moved to another set: it leaves this set's list (search results just show the new set)
    setCards((prev) => (movedTo && movedTo.name !== activeSet?.name
      ? prev.filter((c) => c.id !== id)
      : prev.map((c) => (c.id === id ? { ...c, ...patch } as CatalogCard : c))))
    setGlobalResults((prev) => prev.map((c) => (c.id === id ? { ...c, ...patch } as CatalogCard : c)))

    setActionSuccess(movedTo ? `Moved to ${movedTo.name}.` : 'Catalog updated.')
  }

  // Deletes a custom (source: "manual") set entirely: every card doc under its setName, then
  // the registry entry itself. Restricted to custom sets — an official/auto-detected set would
  // just come back on the next sync anyway, and deleting one out from under real card data (that
  // might be referenced by other users' inventory via apiId) would only cause harm for no benefit.
  // Cascades to cards rather than requiring the set to be emptied first: once a set's registry
  // entry is gone, the set picker (registry-driven) can no longer reach any cards left under its
  // name, so leaving them behind would just silently orphan them with no way to manage them.
  // Removes a custom set from the set lists. Its cards are hidden, never deleted (2026-12-29): anyone
  // who logged one keeps it and its price. The registry goes first — if the server refuses, nothing
  // has changed.
  async function deleteSet() {
    if (!activeSet) return
    setActionError(null)
    setActionSuccess(null)
    const cardCount = cards.length
    if (!window.confirm(`Remove the set "${activeSet.name}"?\n\nIt leaves the set lists, and its ${cardCount} card${cardCount === 1 ? ' is' : 's are'} hidden — not deleted: anyone who logged one keeps it and its price.`)) return
    setDeletingSet(true)
    try {
      const res = await adminFetch('/api/set-registry', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ game: activeGame, setName: activeSet.name }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) { setActionError(data.error ?? 'Failed to remove the set.'); return }

      // Fresh rather than the loaded `cards`, in case they're stale
      const snap = await getDocs(query(collection(db, 'catalog', activeGame, 'cards'), where('setName', '==', activeSet.name)))
      const refs = snap.docs.filter((d) => !d.data().hidden).map((d) => d.ref)
      for (let i = 0; i < refs.length; i += 450) {
        const batch = writeBatch(db)
        for (const ref of refs.slice(i, i + 450)) batch.update(ref, { hidden: true, updatedAt: serverTimestamp() })
        await batch.commit()
      }
      await refreshCatalogCaches(activeGame)

      setActionSuccess(`Removed "${activeSet.name}"; its ${snap.size} card${snap.size === 1 ? ' is' : 's are'} hidden.${data.returnedToReview ? ` ${data.returnedToReview} of them came from Needs Review and are back there to place again.` : ''}`)
      reloadSets()
      reloadCategories()
    } catch (err) {
      setActionError(`Removing the set failed: ${(err as Error).message}`)
    } finally {
      setDeletingSet(false)
    }
  }

  const canMergeSets = isAdmin && MERGE_SET_GAMES.includes(activeGame)
  const loadEmptySets = useCallback(() => {
    if (!canMergeSets) { setEmptySets([]); return }
    adminFetch(`/api/set-registry/empty?game=${activeGame}`)
      .then((r) => (r.ok ? r.json() : { sets: [] }))
      .then((d: { sets?: string[] }) => setEmptySets(d.sets ?? []))
      .catch(() => setEmptySets([]))
  }, [canMergeSets, activeGame])
  useEffect(() => { loadEmptySets() }, [loadEmptySets])

  async function removeEmptySets() {
    setActionError(null)
    setActionSuccess(null)
    if (!window.confirm(`Remove ${emptySets.length} empty set${emptySets.length === 1 ? '' : 's'} from the ${activeGame} set list? None of them holds a card:\n\n${emptySets.join('\n')}`)) return
    try {
      const res = await adminFetch('/api/set-registry/empty', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ game: activeGame, setNames: emptySets }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`)
      setActionSuccess(`Removed ${data.removed.length} empty set${data.removed.length === 1 ? '' : 's'}.`)
      loadEmptySets()
      reloadSets(activeSet?.name)
    } catch (err) {
      setActionError(`Couldn't remove the empty sets: ${(err as Error).message}`)
    }
  }

  // Every card of the open set into another set — each a hand override the syncs keep (setPatch, as
  // Edit card → Set does); a Needs Review card through its review record. The emptied set then leaves
  // the list (a custom one stays, for Remove Set). The cards keep their id, name, number and photo.
  // Moves cards into another set: a Needs Review card through its review record, every other card as
  // a hand override the syncs keep (setPatch, as Edit card → Set does). Id, name, number, photo stay.
  async function moveCardsInto(list: CatalogCard[], target: SetOption) {
    const review = list.filter((c) => isReviewCard(activeGame, c))
    const plain = list.filter((c) => !isReviewCard(activeGame, c))
    if (review.length) {
      const res = await adminFetch('/api/set-registry/placements', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        // A staff move is a decision, as Edit card → Set (reviewed)
        body: JSON.stringify({ game: activeGame, changes: review.map((c) => ({ productId: Number(c.id.slice(4)), setName: target.name, reviewed: true })) }),
      })
      if (!res.ok) throw new Error((await res.json().catch(() => null))?.error ?? `Moving the Needs Review cards failed (${res.status})`)
    }
    const to = setFieldsFor(activeGame, target)
    for (let i = 0; i < plain.length; i += 450) {
      const batch = writeBatch(db)
      for (const c of plain.slice(i, i + 450)) {
        const fix = setPatch(c, to)
        batch.update(doc(db, 'catalog', activeGame, 'cards', c.id), { ...fix, setOverride: fix.setOverride ?? deleteField(), setAuto: fix.setAuto ?? deleteField(), updatedAt: serverTimestamp() })
      }
      await batch.commit()
    }
    await refreshCatalogCaches(activeGame)
  }

  // Every card of the open set into another set; the emptied set then leaves the list (a custom one
  // stays, for Remove Set).
  async function mergeSetInto(targetName: string) {
    const from = activeSet
    const target = sets.find((s) => s.name === targetName)
    if (!from || !target || target.name === from.name) return
    setActionError(null)
    setActionSuccess(null)
    setMerging(true)
    try {
      const snap = await getDocs(query(collection(db, 'catalog', activeGame, 'cards'), where('setName', '==', from.name)))
      // Visible cards only: moving a hidden one (denied, ignored or merged away) through its review
      // record would bring it back
      const all = snap.docs.filter((d) => !d.data().hidden).map((d) => ({ ...(d.data() as Omit<CatalogCard, 'id'>), id: d.id })) as CatalogCard[]
      const hiddenLeft = snap.size - all.length
      if (!window.confirm(`Move all ${all.length} card${all.length === 1 ? '' : 's'} of "${from.name}" into "${target.name}"?\n\nCollectors who logged them will see "${target.name}" as their set. Each card keeps its name, number and photo, and syncs keep the move.${hiddenLeft ? `\n\n${hiddenLeft} hidden card${hiddenLeft === 1 ? '' : 's'} stay where they are.` : ''}`)) return
      await moveCardsInto(all, target)
      let removed = false
      if (!from.isCustom) {
        const res = await adminFetch('/api/set-registry/empty', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ game: activeGame, setNames: [from.name] }),
        })
        removed = res.ok && ((await res.json().catch(() => ({}))).removed ?? []).includes(from.name)
      }
      setMergeOpen(false)
      setActionSuccess(`Moved ${all.length} card${all.length === 1 ? '' : 's'} from "${from.name}" into "${target.name}".${removed ? ` "${from.name}" is gone from the set list.` : from.isCustom ? ` "${from.name}" is empty now — Remove Set takes it off the list.` : ''}`)
      reloadSets(target.name)
      loadEmptySets()
    } catch (err) {
      setActionError(`Merge failed: ${(err as Error).message}`)
    } finally {
      setMerging(false)
    }
  }

  // Ticked cards (2026-12-29) — pick a few across sets or searches, then move them together. Keyed
  // by id with the card itself, so a pick survives a new search or another set being opened.
  const [picked, setPicked] = useState<Map<string, CatalogCard>>(new Map())
  const [pickTarget, setPickTarget] = useState('')
  useEffect(() => { setPicked(new Map()); setPickTarget('') }, [activeGame])
  useEffect(() => { setKeepId((k) => (k && picked.has(k) ? k : null)) }, [picked])
  const togglePick = (c: CatalogCard) => setPicked((m) => {
    const next = new Map(m)
    if (next.has(c.id)) next.delete(c.id); else next.set(c.id, c)
    return next
  })
  // Two ticked cards that are one card: the other merges into the one kept (lib/cardMerges.ts) —
  // hidden, never deleted; anyone who logged it is moved to the kept card by their own app
  async function mergePicked() {
    const [a, b] = Array.from(picked.values())
    if (!a || !b || !keepId || !picked.has(keepId)) return
    const keep = keepId === a.id ? a : b
    const gone = keep === a ? b : a
    if (!window.confirm(`Merge "${gone.name}" (${gone.setName}) into "${keep.name}" (${keep.setName})?\n\n"${keep.name}" stays as the one card. "${gone.name}" is hidden (not deleted), and anyone who logged it is moved onto "${keep.name}" the next time they open the app — keeping their condition, grade and what they paid. Their price becomes the kept card's.`)) return
    setActionError(null)
    setActionSuccess(null)
    setMerging(true)
    try {
      const { linkedProduct } = await mergeCatalogCard(db, activeGame as CatalogKey, gone.id, keep.id)
      // A Needs Review card merged away is also denied there — or an "Ignore" would bring it back next sync
      if (isReviewCard(activeGame, gone)) {
        await adminFetch('/api/set-registry/placements', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ game: activeGame, changes: [{ productId: Number(gone.id.slice(4)), denied: true }] }),
        }).catch(() => null)
      }
      // Staff badges that ask for the merged card ask for the kept one now (a change on the latest
      // copy — saveBadgeCatalog — so a badge edit saved meanwhile is kept). Creators' own books and
      // collectors' lists follow in each person's app (CardMergeMigrator).
      let badgeNote = ''
      try {
        const bsnap = await getDoc(doc(db, 'badge_catalog', 'main'))
        const base = bsnap.data() as BadgeCatalog | undefined
        if (base?.sets && base.badges) {
          const { badges, slots } = remapBadges(base.badges, (id) => (id === gone.id ? keep as unknown as Record<string, unknown> & { id: string } : null))
          if (slots) {
            await saveBadgeCatalog(db, base, { ...base, badges })
            badgeNote = ` ${slots} badge slot${slots === 1 ? '' : 's'} now ask${slots === 1 ? 's' : ''} for "${keep.name}".`
          }
        }
      } catch (err) {
        badgeNote = ` ⚠️ The badges that use "${gone.name}" couldn't be updated (${(err as Error).message}) — merge again to retry.`
      }
      await refreshCatalogCaches(activeGame)
      setPicked(new Map())
      setKeepId(null)
      // Shown hidden at once, then everything fetched again
      const markGone = (list: CatalogCard[]) => list.map((c) => (c.id === gone.id ? { ...c, isHidden: true, mergedCard: { id: keep.id, name: keep.name, setName: keep.setName, number: keep.number } } : c))
      setCards(markGone)
      setGlobalResults(markGone)
      setActionSuccess(`Merged "${gone.name}" into "${keep.name}" — "${gone.name}" is hidden now.${linkedProduct ? ' The kept card takes its price live from TCGplayer.' : ''}${badgeNote}`)
      loadCards()
      setSearchNonce((n) => n + 1)
    } catch (err) {
      setActionError(`Merge failed: ${(err as Error).message}`)
    } finally {
      setMerging(false)
    }
  }

  async function movePickedInto(targetName: string) {
    const target = sets.find((s) => s.name === targetName)
    const list = Array.from(picked.values()).filter((c) => c.setName !== targetName && !c.isHidden)
    if (!target || !list.length) return
    if (!window.confirm(`Move ${list.length} card${list.length === 1 ? '' : 's'} into "${target.name}"?\n\n${list.map((c) => `#${c.number ?? '—'} ${c.name} (now: ${c.setName})`).join('\n')}\n\nCollectors who logged them will see "${target.name}" as their set. Each card keeps its name, number and photo, and syncs keep the move.`)) return
    setActionError(null)
    setActionSuccess(null)
    setMerging(true)
    try {
      await moveCardsInto(list, target)
      setPicked(new Map())
      setActionSuccess(`Moved ${list.length} card${list.length === 1 ? '' : 's'} into "${target.name}".`)
      reloadSets(activeSet?.name)
      loadEmptySets()
      setSearchNonce((n) => n + 1)
    } catch (err) {
      setActionError(`Move failed: ${(err as Error).message}`)
    } finally {
      setMerging(false)
    }
  }

  function jumpToRow(id: string | undefined) {
    if (!id) return false
    const row = rowRefs.current.get(id)
    if (!row) return false
    row.scrollIntoView({ behavior: 'smooth', block: 'center' })
    setHighlightedId(id)
    if (highlightTimer.current) clearTimeout(highlightTimer.current)
    highlightTimer.current = setTimeout(() => setHighlightedId(null), 1800)
    return true
  }

  // Resolves an "Open this card in its own set" jump (see handleJumpToSet below) once the
  // target set's cards have actually loaded (switching activeSet re-triggers loadCards()
  // asynchronously — the row doesn't exist to scroll to until that fetch resolves and this
  // table re-renders).
  useEffect(() => {
    if (pendingJumpId && cards.some((c) => c.id === pendingJumpId)) {
      jumpToRow(pendingJumpId)
      setPendingJumpId(null)
    }
  }, [cards, pendingJumpId])

  // "Open set" on a search-result row: exit search mode and switch to that card's set so it can
  // be seen in context (surrounding cards, etc.) — the effect above finishes the jump once that
  // set's cards finish loading.
  function handleJumpToSet(setName: string, cardId: string) {
    setGlobalQuery('')
    const targetSet = sets.find((s) => s.name === setName)
    if (!targetSet) return
    setPendingJumpId(cardId)
    setActiveSet(targetSet)
  }

  // A set-level fix (e.g. release date) from SetInfoBar — update it everywhere it's cached
  // locally so the UI reflects it immediately without a full sets/cards reload.
  function handleSetInfoUpdated(patch: { releaseDate?: string }) {
    if (!activeSet) return
    const updated = { ...activeSet, ...patch }
    setActiveSet(updated)
    setSets((prev) => prev.map((s) => (s.name === updated.name ? updated : s)))
    setCards((prev) => prev.map((c) => ({ ...c, releaseDate: updated.releaseDate })))
  }

  function handleJumpName(query: string) {
    setJumpName(query)
    if (!query.trim()) { setJumpNameMissed(false); return }
    const q = query.toLowerCase()
    const match = cards.find((c) => c.name.toLowerCase().includes(q))
    setJumpNameMissed(!jumpToRow(match?.id))
  }

  // Matches the literal number string first (handles non-numeric collector numbers like "R01"
  // or a typed suffix like "21b"), then falls back to a leading-zero-normalized numeric match —
  // catalog numbers are frequently zero-padded ("031") while an admin naturally types the bare
  // number ("31"), which a plain startsWith() would never match.
  function findNumberMatch(query: string): CatalogCard | undefined {
    const q = query.trim().toLowerCase()
    if (!q) return undefined
    const exact = cards.find((c) => c.number.toLowerCase() === q)
    if (exact) return exact
    if (/^\d+$/.test(q)) {
      const qNorm = normNum(q)
      const numMatch = cards.find((c) => /^\d+$/.test(c.number) && normNum(c.number) === qNorm)
      if (numMatch) return numMatch
    }
    return cards.find((c) => c.number.toLowerCase().startsWith(q))
  }

  function handleJumpNumber(query: string) {
    setJumpNumber(query)
    if (!query.trim()) { setJumpNumberMissed(false); return }
    setJumpNumberMissed(!jumpToRow(findNumberMatch(query)?.id))
  }

  const gameColor = GAME_COLORS[activeGame]

  return (
    <div>
      <div className="relative mb-4 max-w-md">
        <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
        <input
          value={globalQuery}
          onChange={(e) => setGlobalQuery(e.target.value)}
          placeholder={`Search the entire ${activeGame} catalog (e.g. "Pikachu")…`}
          className="w-full bg-slate-900 border border-slate-800 rounded-lg pl-9 pr-8 py-2.5 text-sm text-ink"
        />
        {globalQuery && (
          <button
            type="button"
            onClick={() => setGlobalQuery('')}
            title="Clear search"
            className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500 hover:text-ink"
          >
            <X size={14} />
          </button>
        )}
      </div>

      <div className={cn('flex items-center gap-2 mb-4 flex-wrap', isSearchMode && 'opacity-40 pointer-events-none')}>
        <div className="relative">
          <button
            type="button"
            onClick={() => handleJumpName(jumpName)}
            title="Jump to this name"
            className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-500 hover:text-ink"
          >
            <LocateFixed size={14} />
          </button>
          <input
            value={jumpName}
            onChange={(e) => handleJumpName(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') handleJumpName(jumpName) }}
            placeholder="Jump to name…"
            className={cn(
              'bg-slate-900 border rounded-lg pl-8 pr-3 py-2 text-sm text-ink w-48',
              jumpNameMissed ? 'border-red-300' : 'border-slate-800',
            )}
          />
        </div>
        <div className="relative">
          <button
            type="button"
            onClick={() => handleJumpNumber(jumpNumber)}
            title="Jump to this number"
            className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-500 hover:text-ink"
          >
            <LocateFixed size={14} />
          </button>
          <input
            value={jumpNumber}
            onChange={(e) => handleJumpNumber(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') handleJumpNumber(jumpNumber) }}
            placeholder="Jump to number…"
            className={cn(
              'bg-slate-900 border rounded-lg pl-8 pr-3 py-2 text-sm text-ink w-40',
              jumpNumberMissed ? 'border-red-300' : 'border-slate-800',
            )}
          />
        </div>
        {(jumpNameMissed || jumpNumberMissed) && <span className="text-xs text-red-600">No match</span>}
      </div>

      <div className="flex gap-2 mb-4">
        {GAMES.map((g) => (
          <button
            key={g}
            onClick={() => setActiveGame(g)}
            className={cn(
              'px-4 py-2 rounded-xl text-sm font-medium transition-all capitalize',
              activeGame === g ? 'text-ink' : 'bg-slate-900 text-slate-400 hover:text-ink hover:bg-slate-800',
            )}
            style={activeGame === g ? { backgroundColor: GAME_COLORS[g] + '33', color: GAME_COLORS[g], border: `1px solid ${GAME_COLORS[g]}55` } : {}}
          >
            {g}
          </button>
        ))}
      </div>

      <div className="flex items-center gap-2 mb-4 flex-wrap">
        {loadingSets ? (
          <span className="text-slate-500 text-sm flex items-center gap-2"><Loader2 size={14} className="animate-spin" /> Loading sets…</span>
        ) : (
          <>
            {/* Two pickers when the game has categories (2026-11-24): the category, then its sets —
                one list of every set was too long to find anything in. Choosing a category opens its first set. */}
            {setSections && (() => {
              const current = setSections.find(([, list]) => list.some((x) => x.name === activeSet?.name))?.[0] ?? ''
              return (
                <select
                  value={current}
                  onChange={(e) => {
                    const list = setSections.find(([label]) => label === e.target.value)?.[1] ?? []
                    if (list[0]) setActiveSet(list[0])
                  }}
                  aria-label="Category"
                  className="bg-slate-900 border border-slate-800 rounded-lg px-3 py-2 text-sm text-ink"
                >
                  {setSections.map(([label, list]) => <option key={label} value={label}>{label} ({list.length})</option>)}
                </select>
              )
            })()}
            <select
              // By name, not code: One Piece has dozens of sets with no code and some sharing one
              // (ST22, ST29…), so picking by code opened the wrong set
              value={activeSet?.name ?? ''}
              onChange={(e) => setActiveSet(sets.find((s) => s.name === e.target.value) ?? null)}
              aria-label="Set"
              className="bg-slate-900 border border-slate-800 rounded-lg px-3 py-2 text-sm text-ink"
            >
              {setSections
                ? (setSections.find(([, list]) => list.some((x) => x.name === activeSet?.name))?.[1] ?? sets)
                    .map((s) => <option key={s.name} value={s.name}>{s.name}</option>)
                : sets.map((s) => <option key={s.name} value={s.name}>{s.name}</option>)}
            </select>
          </>
        )}
        {isAdmin && hasCategories(activeGame) && (
          <button
            onClick={() => setShowCategories((v) => !v)}
            className={cn('flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm font-medium', showCategories ? 'bg-slate-700 text-ink' : 'bg-slate-800 text-slate-300 hover:bg-slate-700')}
            title="Add, rename, reorder and delete the Cardex categories, and move sets between them"
          >
            <FolderTree size={14} /> Categories
          </button>
        )}
        {isAdmin && (
          <button
            onClick={() => setShowNewSetForm((v) => !v)}
            className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm font-medium bg-slate-800 text-slate-300 hover:bg-slate-700"
            title="Register a brand new set — official (not yet auto-synced) or fully custom"
          >
            <FolderPlus size={14} /> New Set
          </button>
        )}
        {isAdmin && activeGame === 'riftbound' && activeSet && (
          <button
            onClick={() => setShowRawSourceCheck((v) => !v)}
            className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm font-medium bg-slate-800 text-slate-300 hover:bg-slate-700"
            title="Compare this set against the raw TCGCSV feed and the official Riftbound gallery, independent of the app's own matching logic"
          >
            <ScanSearch size={14} /> Check Raw Source
          </button>
        )}
        {isAdmin && activeSet?.isCustom && (
          <button
            onClick={deleteSet}
            disabled={deletingSet}
            className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm font-medium bg-red-100/40 text-red-600 hover:bg-red-100/70 disabled:opacity-50"
            title="Remove this custom set from the set lists — its cards are hidden, never deleted"
          >
            {deletingSet ? <Loader2 size={14} className="animate-spin" /> : <Trash2 size={14} />}
            Remove Set
          </button>
        )}
        {canMergeSets && activeSet && (
          <button
            onClick={() => { setMergeTarget(''); setMergeOpen((v) => !v) }}
            disabled={merging}
            className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm font-medium bg-slate-800 text-slate-300 hover:bg-slate-700 disabled:opacity-50"
            title="Move every card of this set into another set (a duplicate spelling, a junk set) — syncs keep the move"
          >
            <Layers size={14} /> Merge into…
          </button>
        )}
        {isAdmin && activeGame === 'riftbound' && sets.some((x) => x.code === 'RFTB') && (
          <button
            onClick={() => setBundleFixOpen(true)}
            className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm font-medium bg-amber-600/90 text-white hover:bg-amber-600"
            title="TCGplayer moved the bundle cards into one new group — merge the Bundles duplicates into your original cards and price those live again"
          >
            <Wand2 size={14} /> Fix Bundles
          </button>
        )}
        {isAdmin && activeGame === 'lorcana' && (
          <button
            onClick={() => setPromoSortOpen(true)}
            className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm font-medium bg-slate-800 text-slate-300 hover:bg-slate-700"
            title="File every promo card in its real series (Promo Set 1–4, the Challenge seasons…) and tidy the Cardex categories — shows the plan first"
          >
            <Wand2 size={14} /> Sort promos
          </button>
        )}
      </div>

      {canMergeSets && mergeOpen && activeSet && (
        <div className="flex flex-wrap items-center gap-2 text-xs bg-slate-900/50 border border-slate-800 rounded-lg px-3 py-2 mb-4">
          <span className="text-slate-400">Move every card of <span className="text-ink font-semibold">{activeSet.name}</span> into</span>
          <select
            value={mergeTarget}
            onChange={(e) => setMergeTarget(e.target.value)}
            className="bg-slate-950 border border-slate-800 rounded px-1.5 py-1 text-slate-300 max-w-[22rem]"
          >
            <option value="">Pick a set…</option>
            {sets.filter((s) => s.name !== activeSet.name).map((s) => (
              <option key={s.name} value={s.name}>{s.name}{s.code ? ` [${s.code}]` : ''}{s.cardCount != null ? ` · ${s.cardCount}` : ''}</option>
            ))}
          </select>
          <button
            disabled={!mergeTarget || merging}
            onClick={() => mergeSetInto(mergeTarget)}
            className="px-3 py-1.5 rounded-lg font-semibold bg-violet-600 text-white disabled:opacity-50 flex items-center gap-1.5"
          >
            {merging && <Loader2 size={12} className="animate-spin" />} Merge
          </button>
          <button onClick={() => setMergeOpen(false)} className="px-2 py-1.5 rounded-lg text-slate-400 hover:text-ink">Cancel</button>
        </div>
      )}

      {bundleFixOpen && (
        <RiftboundBundleRepair
          onClose={() => setBundleFixOpen(false)}
          onDone={() => { reloadSets(); reloadCategories(); loadEmptySets() }}
        />
      )}
      {promoSortOpen && (
        <LorcanaPromoSort
          onClose={() => setPromoSortOpen(false)}
          onDone={() => { reloadSets(activeSet?.name); reloadCategories(); loadEmptySets() }}
        />
      )}

      {/* Merge two cards: every game. Move to a set: the games whose sets staff arrange */}
      {isAdmin && picked.size > 0 && (
        <div className="sticky top-2 z-20 flex flex-wrap items-center gap-2 text-xs bg-violet-50 border border-violet-300 rounded-lg px-3 py-2 mb-4 shadow-sm">
          <span className="text-violet-900 font-semibold" title={Array.from(picked.values()).map((c) => `#${c.number ?? '—'} ${c.name} · ${c.setName}`).join('\n')}>
            {picked.size} card{picked.size === 1 ? '' : 's'} ticked
          </span>
          {canMergeSets && (<>
          <span className="text-slate-500">→ move to</span>
          <select
            value={pickTarget}
            onChange={(e) => setPickTarget(e.target.value)}
            className="bg-white border border-slate-300 rounded px-1.5 py-1 text-slate-700 max-w-[22rem]"
          >
            <option value="">Pick a set…</option>
            {sets.map((s) => (
              <option key={s.name} value={s.name}>{s.name}{s.code ? ` [${s.code}]` : ''}{s.cardCount != null ? ` · ${s.cardCount}` : ''}</option>
            ))}
          </select>
          <button
            disabled={!pickTarget || merging}
            onClick={() => movePickedInto(pickTarget)}
            className="px-3 py-1.5 rounded-lg font-semibold bg-violet-600 text-white disabled:opacity-50 flex items-center gap-1.5"
          >
            {merging && <Loader2 size={12} className="animate-spin" />} Move
          </button>
          </>)}
          {!canMergeSets && picked.size !== 2 && <span className="text-slate-500">— tick two copies of the same card to merge them</span>}
          <button onClick={() => { setPicked(new Map()); setKeepId(null) }} className="px-2 py-1.5 rounded-lg text-slate-500 hover:text-ink">Clear</button>
          {picked.size === 2 && (
            <div className="basis-full flex flex-wrap items-center gap-2 pt-2 mt-1 border-t border-violet-200">
              <span className="text-violet-900 font-semibold">Or merge them — they&apos;re the same card. Keep:</span>
              {Array.from(picked.values()).map((c) => (
                <label key={c.id} className="flex items-center gap-1 text-slate-700">
                  <input type="radio" name="keep-card" checked={keepId === c.id} onChange={() => setKeepId(c.id)} className="accent-violet-600" />
                  {c.name} <span className="text-slate-400">({c.setName}{c.marketPrice ? ` · $${c.marketPrice}` : ''})</span>
                </label>
              ))}
              <button
                disabled={!keepId || !picked.has(keepId) || merging}
                onClick={mergePicked}
                className="px-3 py-1.5 rounded-lg font-semibold bg-violet-600 text-white disabled:opacity-50"
              >
                Merge
              </button>
            </div>
          )}
        </div>
      )}

      {canMergeSets && emptySets.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 text-xs bg-amber-100/30 border border-amber-200/60 rounded-lg px-3 py-2 mb-4 text-amber-800">
          <AlertCircle size={14} className="shrink-0" />
          <span title={emptySets.join('\n')}>
            {emptySets.length} set{emptySets.length === 1 ? '' : 's'} in the list hold{emptySets.length === 1 ? 's' : ''} no cards (not shown in the set picker): {emptySets.slice(0, 3).join(' · ')}{emptySets.length > 3 ? ` · +${emptySets.length - 3} more` : ''}
          </span>
          <button onClick={removeEmptySets} className="ml-auto px-2.5 py-1 rounded-lg font-semibold bg-amber-600/90 text-white hover:bg-amber-600">Remove</button>
        </div>
      )}

      {actionError && (
        <div className="flex items-start gap-2 text-red-600 text-xs bg-red-100/30 border border-red-200/50 rounded-lg px-3 py-2 mb-4">
          <AlertCircle size={14} className="shrink-0 mt-0.5" />
          <span>{actionError}</span>
        </div>
      )}

      {actionSuccess && (
        <div className="flex items-start gap-2 text-emerald-600 text-xs bg-emerald-100/30 border border-emerald-200/50 rounded-lg px-3 py-2 mb-4">
          <CheckCircle2 size={14} className="shrink-0 mt-0.5" />
          <span>{actionSuccess}</span>
        </div>
      )}

      {isAdmin && showCategories && hasCategories(activeGame) && categories && (
        <CategoriesPanel
          game={activeGame}
          setNames={sets.map((s) => s.name)}
          categories={categories}
          act={categoryAction}
          onClose={() => setShowCategories(false)}
          onOpenSet={(name) => setActiveSet(sets.find((s) => s.name === name) ?? null)}
        />
      )}

      {isAdmin && showNewSetForm && (
        <NewSetForm
          key={activeGame}
          game={activeGame}
          categories={hasCategories(activeGame) ? categories?.order ?? null : []}
          onSaved={(setName) => { setShowNewSetForm(false); reloadSets(setName); reloadCategories() }}
          onCancel={() => setShowNewSetForm(false)}
          onError={setActionError}
        />
      )}

      {isAdmin && showRawSourceCheck && activeGame === 'riftbound' && activeSet && (
        <RawSourceCheckPanel
          setCode={activeSet.code}
          onClose={() => setShowRawSourceCheck(false)}
          onAddCandidate={(prefill) => {
            setShowRawSourceCheck(false)
            setAddFormPrefill(prefill)
            setShowAddForm(true)
          }}
        />
      )}


      {isAdmin && editingCard && (
        // A popup over the page — it used to open at the top of the page, off-screen when editing
        // a card further down the table, so Edit looked like it did nothing.
        <StaffModal onClose={() => setEditingCard(null)}>
          <EditCardForm
            // Fresh form per card: without it, Edit on another card kept the first card's values
            key={editingCard.id}
            game={activeGame}
            card={editingCard}
            stagnant={stagnantIds.has(editingCard.id)}
            sets={sets}
            setSections={setSections}
            onSave={(patch) => saveCardEdit(editingCard.id, patch)}
            onCancel={() => setEditingCard(null)}
          />
        </StaffModal>
      )}

      {isSearchMode ? (
        <>
          <div className="text-xs text-slate-500 mb-2">
            {globalSearching
              ? 'Searching the entire catalog…'
              : `${globalResults.length} result${globalResults.length === 1 ? '' : 's'} across every ${activeGame} set, oldest release first.`}
          </div>
          {globalSearching ? (
            <div className="flex items-center justify-center py-16 gap-3 text-slate-500">
              <Loader2 size={20} className="animate-spin" style={{ color: gameColor }} />
              <span className="text-sm">Searching…</span>
            </div>
          ) : (
            <>
            <RarityBubbles game={activeGame} cards={globalResults} picked={rarityPick} onChange={setRarityPick} color={gameColor} />
            <CardTable
              game={activeGame}
              cards={rarityPick.size ? globalResults.filter((c) => rarityPick.has(c.rarity || '—')) : globalResults}
              rarityChoices={globalResults.map((c) => c.rarity ?? '').filter(Boolean)}
              onRarity={isAdmin ? (card, to) => void moveRarity([card], to) : undefined}
              picked={picked}
              onPick={isAdmin ? togglePick : undefined}
              isAdmin={isAdmin}
              onToggleHide={toggleHideCard}
              onEdit={setEditingCard}
              stagnantIds={stagnantIds}
              rowRefs={rowRefs.current}
              highlightedId={highlightedId}
              showSetColumn
              onJumpToSet={handleJumpToSet}
              emptyMessage={`No matches for "${globalQuery.trim()}" across the entire ${activeGame} catalog.`}
            />
            </>
          )}
        </>
      ) : (
        <>
          {activeSet && (
            <SetInfoBar
              game={activeGame}
              activeSet={activeSet}
              isAdmin={isAdmin}
              // Lorcana/Riftbound sets always have a registry entry (it's the
              // source of truth for their whole set list, not just custom ones — see
              // CLAUDE.md's set-registry section), so editing always works. Pokemon's and MTG's
              // official sets come live from an external API (api.pokemontcg.io / Scryfall) with
              // no registry entry to patch — only their own custom ("New Set") sets are
              // registry-backed and thus editable.
              editable={(activeGame !== 'pokemon' && activeGame !== 'mtg') || !!activeSet.isCustom}
              onSaved={handleSetInfoUpdated}
              onError={setActionError}
              addCardOpen={showAddForm}
              onAddCard={isAdmin ? () => { setAddFormPrefill(null); setShowAddForm((v) => !v) } : undefined}
              onRarityGroups={isAdmin && cards.length > 0 ? () => setRarityGroupsOpen(true) : undefined}
            />
          )}
          {isAdmin && showAddForm && activeSet && (
            <AddCardForm
              // Fresh form per set: a form left open across a set switch carried the old set's release
              // date (and fields) and saved them onto the new one
              key={`${activeGame}:${activeSet.name}`}
              game={activeGame}
              activeSet={activeSet}
              prefill={addFormPrefill}
              onSaved={() => { setShowAddForm(false); setAddFormPrefill(null); loadCards() }}
              onError={setActionError}
              onSetInfoUpdated={handleSetInfoUpdated}
            />
          )}
          {!loadingCards && <RarityBubbles game={activeGame} cards={cards} picked={rarityPick} onChange={setRarityPick} color={gameColor} order={activeSet ? rarityOrders[activeSet.name] : undefined} />}
          {rarityGroupsOpen && activeSet && (
            <StaffModal onClose={() => setRarityGroupsOpen(false)} className="max-w-xl">
              <RarityGroups
                setName={activeSet.name}
                cards={cards}
                added={addedRarities[`${activeGame}:${activeSet.name}`] ?? []}
                label={(r) => rarityLabel(activeGame, r)}
                busy={rarityBusy}
                onAdd={(name) => setAddedRarities((m) => ({ ...m, [`${activeGame}:${activeSet.name}`]: [...(m[`${activeGame}:${activeSet.name}`] ?? []), name] }))}
                onForget={(name) => setAddedRarities((m) => ({ ...m, [`${activeGame}:${activeSet.name}`]: (m[`${activeGame}:${activeSet.name}`] ?? []).filter((n) => n !== name) }))}
                onMove={moveRarity}
                order={rarityOrders[activeSet.name]}
                onReorder={saveRarityOrder}
                onClose={() => setRarityGroupsOpen(false)}
              />
            </StaffModal>
          )}
          {loadingCards ? (
            <div className="flex items-center justify-center py-16 gap-3 text-slate-500">
              <Loader2 size={20} className="animate-spin" style={{ color: gameColor }} />
              <span className="text-sm">Loading cards…</span>
            </div>
          ) : (
            <CardTable
              game={activeGame}
              cards={rarityPick.size ? cards.filter((c) => rarityPick.has(c.rarity || '—')) : cards}
              // every group in the set (not just the rows a rarity bubble leaves showing) + newly added ones
              rarityChoices={[...cards.map((c) => c.rarity ?? ''), ...(activeSet ? addedRarities[`${activeGame}:${activeSet.name}`] ?? [] : [])].filter(Boolean)}
              onRarity={isAdmin ? (card, to) => void moveRarity([card], to) : undefined}
              picked={picked}
              onPick={isAdmin ? togglePick : undefined}
              isAdmin={isAdmin}
              onToggleHide={toggleHideCard}
              onEdit={setEditingCard}
              stagnantIds={stagnantIds}
              rowRefs={rowRefs.current}
              highlightedId={highlightedId}
              onJumpToSet={handleJumpToSet}
            />
          )}
        </>
      )}
    </div>
  )
}

// One-line set metadata bar above the per-set browse table: name, release date, card count,
// code. Release date is the one field worth fixing in place (upstream sources are occasionally
// wrong or a custom set was created without one) — patches the registry's entry for
// this set via PUT /api/set-registry, which every Lorcana/Riftbound set always has (it's the
// registry-driven source of truth for their entire set list) but only custom Pokemon sets do
// (official Pokemon sets come live from api.pokemontcg.io with nothing local to patch).
function SetInfoBar({
  game, activeSet, isAdmin, editable, onSaved, onError, onAddCard, addCardOpen, onRarityGroups,
}: {
  game: Game
  activeSet: SetOption
  isAdmin: boolean
  editable: boolean
  onSaved: (patch: { releaseDate?: string }) => void
  onError: (msg: string | null) => void
  // Adds a card to THIS set — the button lives here, on the set it adds to
  onAddCard?: () => void
  onRarityGroups?: () => void // the set's rarity groups window (RarityGroups)
  addCardOpen?: boolean
}) {
  const [editing, setEditing] = useState(false)
  const [releaseDate, setReleaseDate] = useState(activeSet.releaseDate || '')
  const [saving, setSaving] = useState(false)

  useEffect(() => { setReleaseDate(activeSet.releaseDate || ''); setEditing(false) }, [activeSet.name, activeSet.releaseDate])

  async function save() {
    setSaving(true)
    onError(null)
    try {
      const res = await adminFetch('/api/set-registry', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ game, setName: activeSet.name, patch: { releaseDate: releaseDate.trim() || null } }),
      })
      const data = await res.json()
      if (!res.ok) { onError(data.error ?? 'Failed to update set.'); return }
      onSaved({ releaseDate: releaseDate.trim() })
      setEditing(false)
    } catch (err) {
      onError(`Failed to update set: ${(err as Error).message}`)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="card-glass px-4 py-2.5 mb-3 flex items-center gap-2.5 flex-wrap text-xs">
      <span className="text-ink font-medium">{activeSet.name}</span>
      <span className="text-slate-700">·</span>

      {editing ? (
        <>
          <input
            value={releaseDate}
            onChange={(e) => setReleaseDate(e.target.value)}
            placeholder="YYYY-MM-DD"
            autoFocus
            className="bg-slate-950 border border-slate-800 rounded px-2 py-1 text-slate-200 w-32"
          />
          <button onClick={save} disabled={saving} className="text-cyan-600 hover:text-cyan-700 font-medium disabled:opacity-50 flex items-center gap-1">
            {saving && <Loader2 size={11} className="animate-spin" />} Save
          </button>
          <button onClick={() => { setEditing(false); setReleaseDate(activeSet.releaseDate || '') }} className="text-slate-500 hover:text-ink">
            Cancel
          </button>
        </>
      ) : (
        <>
          <span className="text-slate-400">Released {activeSet.releaseDate || 'unknown'}</span>
          {isAdmin && editable && (
            <button onClick={() => setEditing(true)} className="flex items-center gap-1 text-slate-500 hover:text-ink" title="Fix this set's release date">
              <Pencil size={11} /> Edit
            </button>
          )}
          {isAdmin && !editable && (
            <span className="text-slate-600 text-[0.6875rem]">(sourced live from {game === 'mtg' ? 'Scryfall' : 'the official Pokémon TCG API'}, not editable here)</span>
          )}
        </>
      )}

      <span className="text-slate-700">·</span>
      <span className="text-slate-500">{activeSet.cardCount ?? '?'} cards</span>
      <span className="text-slate-700">·</span>
      <span className="text-slate-500">Code: {activeSet.code}</span>
      {activeSet.isCustom && (
        <span className="text-[0.625rem] font-bold uppercase text-violet-600 border border-violet-300 rounded px-1 py-0.5">custom</span>
      )}
      {onRarityGroups && (
        <button
          onClick={onRarityGroups}
          className="ml-auto flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-slate-800 text-slate-300 hover:bg-slate-700"
          title="Rename, add or delete this set's rarity groups — moves are kept through every sync"
        >
          <Layers size={13} /> Rarity groups
        </button>
      )}
      {onAddCard && (
        <button
          onClick={onAddCard}
          className={cn(
            onRarityGroups ? '' : 'ml-auto',
            'flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold',
            addCardOpen ? 'bg-slate-700 text-ink' : 'bg-violet-600 text-white hover:bg-violet-500',
          )}
          title={`Add a card the sync missed to ${activeSet.name}`}
        >
          {addCardOpen ? <X size={13} /> : <Plus size={13} />} {addCardOpen ? 'Close' : `Add card to ${activeSet.name}`}
        </button>
      )}
    </div>
  )
}

// Whether a card's price updates itself. Every card a sync writes gets a fresh price each sync
// (twice a day); a card added by hand (Add card → source: 'manual') is never touched by a sync, so its
// price is whatever was typed in.
const PRICE_SOURCE: Record<Game, string> = {
  pokemon: 'TCGplayer', lorcana: 'lorcast', riftbound: 'TCGplayer', onepiece: 'TCGplayer', mtg: 'Scryfall', yugioh: 'TCGplayer',
  swu: 'TCGplayer', gundam: 'TCGplayer', fab: 'TCGplayer', digimon: 'TCGplayer', palworld: 'TCGplayer', cyberpunk: 'TCGplayer', mlp: 'PriceCharting (ungraded) / staff',
}

function PriceLink({ game, card }: { game: Game; card: CatalogCard }) {
  if (card.priceSource === 'manual') {
    return (
      <div className="mt-0.5 flex items-center gap-1 text-[0.625rem] leading-none text-amber-700" title="Priced by hand — its sync has no price for it; kept until a sync finds one (Stagnant prices)">
        <span className="w-3 h-3 rounded-full flex items-center justify-center text-white bg-amber-500"><Pencil size={7} strokeWidth={3.5} /></span>
        By hand
      </div>
    )
  }
  // A hand-added card is live once linked to a TCGplayer product or priced from PriceCharting (stagnant.mjs)
  const linked = !card.isCustom || Number(card.tcgProductId) > 0 || card.priceSource === 'pricecharting'
  const source = card.priceSource === 'pricecharting' ? 'PriceCharting (ungraded)'
    : card.priceSource === 'cardmarket' ? 'Cardmarket (estimate)'
    : card.priceSource === 'tcgplayer-backup' ? 'TCGplayer (backup lookup)'
    : PRICE_SOURCE[game]
  const title = linked
    ? `Live price — updated from ${source} on every sync${card.marketPrice ? '' : ' (no price there yet)'}`
    : 'Static price — added by hand, so no sync ever updates it'
  return (
    <div className={cn('mt-0.5 flex items-center gap-1 text-[0.625rem] leading-none', linked ? 'text-emerald-700' : 'text-red-600')} title={title}>
      <span className={cn('w-3 h-3 rounded-full flex items-center justify-center text-white', linked ? 'bg-emerald-600' : 'bg-red-500')}>
        {linked ? <Check size={8} strokeWidth={3.5} /> : <X size={8} strokeWidth={3.5} />}
      </span>
      {linked ? source : 'Static'}
    </div>
  )
}

function DetailField({ label, value, mono, truncate }: { label: string; value: string; mono?: boolean; truncate?: boolean }) {
  return (
    <div className="min-w-0">
      <div className="text-slate-600 uppercase tracking-wide text-[0.625rem]">{label}</div>
      <div className={cn('text-slate-300', mono && 'font-mono', truncate && 'truncate')} title={truncate ? value : undefined}>
        {value}
      </div>
    </div>
  )
}

/** A rarity as collectors see it (the Cardex's labels): Riftbound's stored 'Star' is "Overnumbered Signature" */
const rarityLabel = (game: Game, r: string) => RARITY_LABELS_BY_GAME[game]?.[r] ?? r

/** Rarity bubbles: one per rarity in the list, with its count, in the Cardex's rarity order; tap to
 *  show only those (several at once), "All" clears. Their own picks are dropped when a rarity isn't in
 *  the list any more (another set). */
function RarityBubbles({ game, cards, picked, onChange, color, order }: { game: Game; cards: CatalogCard[]; picked: Set<string>; onChange: (s: Set<string>) => void; color: string; order?: string[] }) {
  const counts = useMemo(() => {
    const m = new Map<string, number>()
    for (const c of cards) m.set(c.rarity || '—', (m.get(c.rarity || '—') ?? 0) + 1)
    const sorted = sortRarities(Array.from(m.keys()), order)
    return sorted.map((r) => [r, m.get(r)!] as [string, number])
  }, [cards, order])
  useEffect(() => {
    const next = new Set(Array.from(picked).filter((r) => counts.some(([k]) => k === r)))
    if (next.size !== picked.size) onChange(next)
  }, [counts]) // eslint-disable-line react-hooks/exhaustive-deps
  if (counts.length < 2) return null
  const bubble = (on: boolean) => cn('shrink-0 inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold transition-colors',
    on ? 'text-ink' : 'border-slate-800 bg-slate-900 text-slate-400 hover:text-ink hover:border-slate-700')
  const onStyle = { backgroundColor: color + '22', borderColor: color + '66' }
  return (
    <div className="flex flex-wrap gap-1.5 mb-3">
      <button type="button" onClick={() => onChange(new Set())} className={bubble(picked.size === 0)} style={picked.size === 0 ? onStyle : undefined}>
        All <span className="text-slate-500 font-normal">{cards.length}</span>
      </button>
      {counts.map(([r, n]) => {
        const on = picked.has(r)
        return (
          <button key={r} type="button" aria-pressed={on} className={bubble(on)} style={on ? onStyle : undefined}
            onClick={() => { const next = new Set(picked); if (on) next.delete(r); else next.add(r); onChange(next) }}>
            {rarityLabel(game, r)} <span className="text-slate-500 font-normal">{n}</span>
          </button>
        )
      })}
    </div>
  )
}

function CardTable({
  game, cards, isAdmin, onToggleHide, onEdit, rowRefs, highlightedId,
  showSetColumn, onJumpToSet, emptyMessage, stagnantIds, rarityChoices, onRarity, picked, onPick,
}: {
  game: Game
  cards: CatalogCard[]
  stagnantIds?: Set<string>
  isAdmin: boolean
  onToggleHide: (id: string) => void
  onEdit: (card: CatalogCard) => void
  rowRefs: Map<string, HTMLTableRowElement>
  highlightedId: string | null
  showSetColumn?: boolean
  onJumpToSet?: (setName: string, cardId: string) => void
  emptyMessage?: string
  /** Every rarity to offer in the dropdowns: the whole set's (the table may be narrowed by a rarity bubble) and groups added in the Rarity groups window */
  rarityChoices?: string[]
  /** Staff: move a card to another rarity (a hand override the syncs keep) */
  onRarity?: (card: CatalogCard, to: string) => void
  /** Staff: tick cards to move several into another set at once */
  picked?: Map<string, CatalogCard>
  onPick?: (card: CatalogCard) => void
}) {
  // Every rarity in this list (plus newly added groups) — each card's Rarity dropdown offers them all
  const rarityOptions = useMemo(() => {
    const all = new Set<string>()
    for (const c of cards) if (c.rarity) all.add(c.rarity)
    for (const r of rarityChoices ?? []) all.add(r)
    return Array.from(all).sort((a, b) => (CARDEX_RARITY_ORDER[a] ?? 50) - (CARDEX_RARITY_ORDER[b] ?? 50) || a.localeCompare(b))
  }, [cards, rarityChoices])
  const [hoverPreviewUrl, setHoverPreviewUrl] = useState<string | null>(null)
  const [hoverLandscape, setHoverLandscape] = useState(false) // a sideways card (its picture is wider than tall)
  useEffect(() => { setHoverLandscape(false) }, [hoverPreviewUrl])
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set())

  function toggleExpanded(id: string) {
    setExpandedIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id); else next.add(id)
      return next
    })
  }

  if (cards.length === 0) {
    return <div className="card-glass py-12 text-center text-slate-500 text-sm">{emptyMessage ?? 'No cards found for this set.'}</div>
  }

  const colSpan = showSetColumn ? 8 : 7

  return (
    <div className="card-glass overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="text-left text-slate-500 text-xs uppercase tracking-wide border-b border-slate-800">
            <th className="px-2 py-2 font-medium"></th>
            <th className="px-3 py-2 font-medium">#</th>
            <th className="px-3 py-2 font-medium">Image</th>
            <th className="px-3 py-2 font-medium">Name</th>
            {showSetColumn && <th className="px-3 py-2 font-medium">Set / Released</th>}
            <th className="px-3 py-2 font-medium">Rarity</th>
            <th className="px-3 py-2 font-medium">Price</th>
            <th className="px-3 py-2 font-medium"></th>
          </tr>
        </thead>
        <tbody>
          {cards.map((c, i) => {
            // In whole-catalog search mode, rows span multiple sets sorted oldest->newest, so
            // group dividers make more sense on a set change than a number change.
            const groupChanged = showSetColumn
              ? (i === 0 || cards[i - 1].setName !== c.setName)
              : (i === 0 || cards[i - 1].number !== c.number)
            return (
              <Fragment key={c.id}>
              <tr
                ref={(el) => { if (el) rowRefs.set(c.id, el); else rowRefs.delete(c.id) }}
                className={cn(
                  'border-b border-slate-900 transition-colors duration-500',
                  groupChanged && i > 0 && 'border-t border-slate-700',
                  highlightedId === c.id && 'bg-violet-500/20',
                  // a merged card's "Merged into" line (in the name cell) stays readable
                  c.isHidden && (c.mergedCard ? '[&>td:not([data-name-cell])]:opacity-40' : 'opacity-40'),
                )}
              >
                <td className="pl-3 py-2 whitespace-nowrap">
                  {onPick && (
                    <input
                      type="checkbox"
                      checked={!!picked?.has(c.id)}
                      onChange={() => onPick(c)}
                      className="mr-2 align-middle accent-violet-600"
                      title="Tick to move it to another set together with other ticked cards"
                    />
                  )}
                  <button
                    onClick={() => toggleExpanded(c.id)}
                    className="text-slate-600 hover:text-ink"
                    title={expandedIds.has(c.id) ? 'Hide details' : 'Show details (release date, IDs, and more)'}
                  >
                    {expandedIds.has(c.id) ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                  </button>
                </td>
                <td className="px-3 py-2 text-slate-400 font-mono text-xs">
                  {c.number}
                  {/* Raw publicCode surfaces the "a" (alt-art)/"*" (signature) markers the bare
                      number field never carries — curators need to see these to tell visually
                      similar variants apart, unlike the simplified end-user display elsewhere. */}
                  {game === 'riftbound' && c.publicCode && (
                    <div className="text-[0.625rem] text-slate-600 font-mono">{c.publicCode}</div>
                  )}
                </td>
                <td className="px-3 py-2">
                  {c.imageUrl ? (
                    <img
                      src={cardImage(c.imageUrl, 'thumb')}
                      loading="lazy"
                      decoding="async"
                      alt=""
                      className="w-8 h-11 object-cover rounded cursor-zoom-in"
                      onMouseEnter={() => setHoverPreviewUrl(c.imageUrl)}
                      onMouseLeave={() => setHoverPreviewUrl(null)}
                    />
                  ) : <div className="w-8 h-11 bg-slate-800 rounded" />}
                </td>
                <td data-name-cell className="px-3 py-2 text-ink" title={c.name}>
                  <div className={cn(c.isHidden && c.mergedCard && 'opacity-40')}>
                  <CardName name={c.name} />
                  {c.isCustom && <span className="ml-2 text-[0.625rem] font-bold uppercase text-violet-600 border border-violet-300 rounded px-1 py-0.5">custom</span>}
                  {c.isHidden && <span className="ml-2 text-[0.625rem] font-bold uppercase text-slate-500 border border-slate-700 rounded px-1 py-0.5">hidden</span>}
                  {stagnantIds?.has(c.id) && <span className="ml-2 text-[0.625rem] font-bold uppercase text-amber-700 border border-amber-300 rounded px-1 py-0.5" title="Stagnant price — nothing updates it on its own (no sync price, TCGplayer product or PriceCharting link). Staff only; see Stagnant prices.">stagnant</span>}
                  {c.notes && <StickyNote size={11} className="inline ml-2 text-amber-500 align-text-top" aria-label="Has notes" />}
                  </div>
                  {c.mergedCard && (
                    <div className="mt-0.5 flex items-center gap-1 text-xs text-slate-400">
                      <Merge size={12} className="shrink-0" />
                      <span>
                        Merged into{' '}
                        {c.mergedCard.setName && onJumpToSet ? (
                          <button
                            onClick={() => onJumpToSet(c.mergedCard!.setName, c.mergedCard!.id)}
                            className="font-medium text-ink underline underline-offset-2 text-left"
                            title={`Open the card that was kept (${c.mergedCard.id})`}
                          >
                            {c.mergedCard.name}
                          </button>
                        ) : <span className="font-medium text-ink">{c.mergedCard.name}</span>}
                        {c.mergedCard.setName && <> · {c.mergedCard.setName}{c.mergedCard.number && ` #${c.mergedCard.number}`}</>}
                      </span>
                    </div>
                  )}
                </td>
                {showSetColumn && (
                  <td className="px-3 py-2">
                    <button
                      onClick={() => onJumpToSet?.(c.setName, c.id)}
                      className="block text-slate-400 hover:text-ink hover:underline text-left"
                      title="Open this card in its own set"
                    >
                      {c.setName}
                    </button>
                    <span className="text-[0.625rem] text-slate-600">{c.releaseDate || 'release date unknown'}</span>
                  </td>
                )}
                <td className="px-3 py-2 text-slate-400">
                  {onRarity ? (
                    <span className="flex items-center gap-1.5">
                      <select
                        value={c.rarity ?? ''}
                        onChange={(e) => e.target.value && e.target.value !== c.rarity && onRarity(c, e.target.value)}
                        aria-label={`Rarity of ${c.name}`}
                        className={cn('max-w-[13rem] bg-transparent border rounded-lg px-1.5 py-1 text-sm hover:border-slate-700 focus:border-violet-600 outline-none cursor-pointer',
                          c.rarityOverride ? 'border-amber-400/70 text-ink' : 'border-transparent text-slate-400')}
                      >
                        {!c.rarity && <option value="">—</option>}
                        {Array.from(new Set([...rarityOptions, ...(c.rarity ? [c.rarity] : []), ...(c.rarityAuto ? [c.rarityAuto] : [])])).map((r) => (
                          <option key={r} value={r}>
                            {rarityLabel(game, r)}{c.rarityOverride && r === (c.rarityAuto ?? '') ? ' (automatic)' : ''}
                          </option>
                        ))}
                      </select>
                      {c.rarityOverride && (
                        <span title={`Set by hand — the sync says ${c.rarityAuto ? rarityLabel(game, c.rarityAuto) : 'no rarity'}. Pick that to go back to automatic.`}>
                          <Hand size={13} className="text-amber-600" />
                        </span>
                      )}
                    </span>
                  ) : c.rarity ? rarityLabel(game, c.rarity) : '—'}
                </td>
                <td className="px-3 py-2 text-slate-300">
                  {c.marketPrice ? formatUSD(c.marketPrice) : '—'}
                  {c.marketPriceFoil ? <span className="text-slate-500"> / {formatUSD(c.marketPriceFoil)} foil</span> : null}
                  <PriceLink game={game} card={c} />
                </td>
                <td className="px-3 py-2 text-right">
                  {isAdmin ? (
                    <div className="flex items-center gap-2 justify-end">
                      <button
                        onClick={() => onEdit(c)}
                        className="flex items-center gap-1 text-xs text-slate-500 hover:text-ink"
                        title="Edit this card — changes apply to the catalog at once (collectors' saved copies keep their own name and photo; to move them onto another card, use Merge)"
                      >
                        <Pencil size={12} /> Edit
                      </button>
                      <button
                        onClick={() => onToggleHide(c.id)}
                        className={cn(
                          'flex items-center gap-1 text-xs',
                          c.isHidden ? 'text-slate-500 hover:text-emerald-600' : 'text-slate-500 hover:text-red-600',
                        )}
                        title={c.isHidden ? 'Unhide — back in search, the Cardex and Add Card' : 'Hide — out of search, the Cardex and Add Card; anyone who logged it keeps it and its price. Reversible (cards are never deleted)'}
                      >
                        {c.isHidden ? <><Eye size={12} /> Unhide</> : <><EyeOff size={12} /> Hide</>}
                      </button>
                    </div>
                  ) : null}
                </td>
              </tr>
              {expandedIds.has(c.id) && (
                <tr className="border-b border-slate-900 bg-slate-950/40">
                  <td colSpan={colSpan} className="px-6 py-3">
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-x-6 gap-y-2 text-xs">
                      <DetailField label="Release date" value={c.releaseDate || 'unknown'} />
                      <DetailField label="Set" value={c.setName} />
                      <DetailField label="Set code" value={(c.setCode ?? c.set) || '—'} />
                      <DetailField label="Catalog ID" value={c.id} mono />
                      <DetailField label="Rarity" value={c.rarity ? rarityLabel(game, c.rarity) : '—'} />
                      <DetailField label="Source" value={c.isCustom ? 'Custom (added manually)' : 'Scraped from upstream'} />
                      <DetailField label="Hidden" value={c.isHidden ? 'Yes' : 'No'} />
                      {c.mergedCard && <DetailField label="Merged into (ID)" value={c.mergedCard.id} mono />}
                      {c.publicCode && <DetailField label="Public code" value={c.publicCode} mono />}
                      {c.cardType && <DetailField label="Card type" value={c.cardType} />}
                      {c.tags && c.tags.length > 0 && <DetailField label="Tags" value={c.tags.join(', ')} />}
                      <DetailField label="Market price" value={c.marketPrice ? formatUSD(c.marketPrice) : '—'} />
                      <DetailField label="Foil price" value={c.marketPriceFoil ? formatUSD(c.marketPriceFoil) : '—'} />
                      {typeof c.lowPriceNM === 'number' && c.lowPriceNM > 0 && <DetailField label="Low price" value={formatUSD(c.lowPriceNM)} />}
                      {typeof c.lowPriceNMFoil === 'number' && c.lowPriceNMFoil > 0 && <DetailField label="Low price (foil)" value={formatUSD(c.lowPriceNMFoil)} />}
                      <DetailField label="Image URL" value={c.imageUrl || '—'} mono truncate />
                    </div>
                    {c.notes && (
                      <div className="mt-3 pt-3 border-t border-slate-800">
                        <div className="text-slate-600 uppercase tracking-wide text-[0.625rem] mb-1">Notes / Keywords</div>
                        <div className="text-slate-300 text-xs whitespace-pre-wrap">{c.notes}</div>
                      </div>
                    )}
                  </td>
                </tr>
              )}
              </Fragment>
            )
          })}
        </tbody>
      </table>
      {hoverPreviewUrl && typeof document !== 'undefined' && createPortal(
        // Rendered via portal straight to <body>, not inline here: this table's ancestor
        // (.card-glass) uses backdrop-blur-sm, and per the CSS spec a `backdrop-filter` on an
        // ancestor creates a new containing block for `position: fixed` descendants — so a
        // fixed element left inside this tree centers on that (possibly off-screen, scrolled)
        // container instead of the actual viewport. Escaping to <body> sidesteps that entirely.
        // Shaped exactly like the Cardex's card zoom (CardexPage CardZoomOverlay): a 5:7 card (7:5 for a
        // landscape one, e.g. a Riftbound battlefield) filled edge to edge, 1.125rem corners, no border
        // — it used to be the raw photo at its own shape with small corners (2026-11-24)
        <div className="fixed inset-0 z-50 pointer-events-none flex items-center justify-center">
          <div
            className="relative overflow-hidden rounded-[1.125rem] shadow-2xl shadow-black/50"
            style={hoverLandscape
              ? { width: 'min(90vw, max(460px, 64vh))', aspectRatio: '7 / 5' }
              : { width: 'min(80vw, calc(70vh * 5 / 7), 23.75rem)', aspectRatio: '5 / 7' }}
          >
            <img
              src={hoverPreviewUrl}
              alt=""
              onLoad={(e) => setHoverLandscape(e.currentTarget.naturalWidth > e.currentTarget.naturalHeight * 1.1)}
              className="absolute inset-0 w-full h-full object-cover rounded-[inherit]"
            />
          </div>
        </div>,
        document.body,
      )}
    </div>
  )
}

// Shared by AddCardForm/EditCardForm — lets a card's image be either a pasted URL (e.g. from
// the lookup button or a manual TCGPlayer search) or a photo uploaded straight from disk.
// `uploadId` only needs to be unique per in-progress upload, not the card's final catalog id.
const UPLOAD_ALLOWED_TYPES: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/avif': 'avif',
}
const UPLOAD_MAX_BYTES = 8 * 1024 * 1024 // 8MB

// Every card image in this app renders as a small thumbnail in most places, but the Cardex zoom
// overlay (CardexPage.tsx's CardZoomOverlay) blows it up to `min(80vw, 300px)` at a fixed 5/7
// aspect ratio — the same ratio every card grid tile uses (Cardex, Personal Collections). A photo
// uploaded straight from a phone is framed however the photo happened to be taken, not to that
// ratio, so letting CSS `object-cover` auto-crop it at render time picks an arbitrary center-crop
// that often cuts off the top/bottom of the actual card art. The crop tool below lets the admin
// choose exactly what part of the photo fills that frame *once*, at upload time, rather than
// leaving it to chance on every future render.
const CROP_ASPECT_W = 5
const CROP_ASPECT_H = 7
const CROP_OUTPUT_H = 700
const CROP_OUTPUT_W = Math.round((CROP_OUTPUT_H * CROP_ASPECT_W) / CROP_ASPECT_H) // 500
const CROP_QUALITY = 0.85
const CROP_MAX_ZOOM = 4

function ImageUploadField({
  game, uploadId, imageUrl, onChange, onBusyChange,
}: {
  game: Game
  uploadId: string
  imageUrl: string
  onChange: (url: string) => void
  // Lets the parent form (AddCardForm/EditCardForm) disable its own Save button while an upload
  // is still in flight — without this, clicking "Use this image" then immediately "Save Changes"
  // saves whatever `imageUrl` was *before* the upload resolves (onChange(url) only fires once
  // uploadBytes()+getDownloadURL() both complete), silently discarding the crop: the photo really
  // did get uploaded to Storage, it just never got linked to the card doc.
  onBusyChange?: (busy: boolean) => void
}) {
  const [uploading, setUploading] = useState(false)
  const [uploadError, setUploadError] = useState<string | null>(null)
  const [dragOver, setDragOver] = useState(false)
  const [cropSource, setCropSource] = useState<Blob | null>(null)
  const [fetchingExisting, setFetchingExisting] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)

  useEffect(() => { onBusyChange?.(uploading || fetchingExisting) }, [uploading, fetchingExisting, onBusyChange])

  function pickFile(file: File) {
    setUploadError(null)
    const ext = UPLOAD_ALLOWED_TYPES[file.type]
    if (!ext) { setUploadError('Only JPEG, PNG, WebP, or AVIF images are accepted'); return }
    if (file.size > UPLOAD_MAX_BYTES) {
      setUploadError(`Image is too large (${(file.size / 1024 / 1024).toFixed(1)}MB) — max 8MB`)
      return
    }
    setCropSource(file)
  }

  // Re-opens the crop tool on whatever image is already set, without asking for a new file. The
  // browser can't draw a cross-origin image straight onto a <canvas> to crop it (missing
  // Access-Control-Allow-Origin taints the canvas — true of Firebase Storage's own download URLs,
  // not just third-party ones, confirmed with `curl -I`), so this fetches the bytes through
  // /api/admin/catalog/image-proxy (same-origin from the browser's perspective) instead of
  // loading `imageUrl` directly into an <img> for the crop source.
  async function resizeExisting() {
    if (!imageUrl) return
    setUploadError(null)
    setFetchingExisting(true)
    try {
      const res = await adminFetch(`/api/admin/catalog/image-proxy?url=${encodeURIComponent(imageUrl)}`)
      if (!res.ok) {
        const data = await res.json().catch(() => null)
        throw new Error(data?.error || `Request failed (${res.status})`)
      }
      setCropSource(await res.blob())
    } catch (err) {
      setUploadError(`Couldn't load the current image to resize: ${(err as Error).message}`)
    } finally {
      setFetchingExisting(false)
    }
  }

  async function uploadCropped(blob: Blob) {
    setUploading(true)
    setUploadError(null)
    try {
      const safeId = uploadId.replace(/[^a-zA-Z0-9_-]/g, '-')
      const storageRef = ref(storage, `catalog/${game}/${safeId}.webp`)
      await uploadBytes(storageRef, blob, { contentType: 'image/webp' })
      const url = await getDownloadURL(storageRef)
      onChange(url)
      setCropSource(null)
    } catch (err) {
      setUploadError(`Upload failed: ${(err as Error).message}`)
    } finally {
      setUploading(false)
    }
  }

  // Deliberately no <input> for the URL here — the caller (AddCardForm/EditCardForm) renders
  // that as a plain field alongside its others; this component is just the image box itself,
  // sized to sit as its own column next to the field list rather than inline with them.
  return (
    <div className="w-40 sm:w-44 shrink-0 mx-auto sm:mx-0 flex flex-col gap-2">
      {/* Plain <img>, deliberately not next/image: this previews whatever URL is set so far
          (e.g. a pasted TCGPlayer link), which can be any domain — next/image would throw at
          runtime for anything outside next.config.js's remotePatterns allowlist. */}
      <div
        onClick={() => fileInputRef.current?.click()}
        onDragOver={(e) => { e.preventDefault(); setDragOver(true) }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(e) => {
          e.preventDefault()
          setDragOver(false)
          const f = e.dataTransfer.files?.[0]
          if (f) pickFile(f)
        }}
        className={cn(
          'group relative w-full aspect-[5/7] rounded-xl border-2 border-dashed flex items-center justify-center overflow-hidden bg-slate-950 transition-colors cursor-pointer',
          dragOver ? 'border-violet-500 bg-violet-100/30' : 'border-slate-700 hover:border-violet-400/60',
        )}
        title="Click, or drag & drop a photo, to upload and fit it to the card frame"
      >
        {uploading ? (
          <Loader2 size={24} className="animate-spin text-slate-500" />
        ) : imageUrl ? (
          <>
            <img src={imageUrl} alt="" className="w-full h-full object-cover" />
            <div className="absolute inset-0 flex items-center justify-center bg-black/0 group-hover:bg-black/50 opacity-0 group-hover:opacity-100 transition-all">
              <span className="flex items-center gap-1.5 text-xs font-medium text-ink">
                <Pencil size={12} /> Replace
              </span>
            </div>
          </>
        ) : (
          <div className="flex flex-col items-center gap-2 text-slate-600 px-4 text-center">
            <ImagePlus size={28} />
            <span className="text-[0.6875rem] leading-tight">Drag &amp; drop a photo, or click to upload</span>
          </div>
        )}
      </div>
      {imageUrl && (
        <button
          type="button"
          onClick={resizeExisting}
          disabled={fetchingExisting || uploading}
          className="w-full flex items-center justify-center gap-1.5 text-xs font-medium py-2 rounded-lg bg-slate-800 text-slate-300 hover:bg-violet-600 hover:text-white transition-colors disabled:opacity-50"
          title="Reposition and zoom the current image to better fit the card frame — no re-upload needed"
        >
          {fetchingExisting ? <Loader2 size={13} className="animate-spin" /> : <ZoomIn size={13} />}
          Resize
        </button>
      )}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/avif"
        className="hidden"
        onChange={(e) => { const f = e.target.files?.[0]; if (f) pickFile(f); e.target.value = '' }}
      />
      {uploadError && <div className="text-[0.6563rem] text-red-600 text-center leading-tight">{uploadError}</div>}
      {cropSource && (
        <ImageCropModal source={cropSource} uploading={uploading} onCancel={() => setCropSource(null)} onConfirm={uploadCropped} />
      )}
    </div>
  )
}

// Drag-to-pan / slider-to-zoom cropper — a full-screen takeover, the same "the tool IS the
// screen" treatment as the Cardex zoom overlay (CardZoomOverlay in this file's sibling
// CardexPage.tsx), not a small floating dialog. A fixed-size dialog box was tried first and
// shipped two real problems in a row: too small to see the card clearly, and on a short browser
// window the footer buttons could end up entirely below the viewport with no way to reach them
// (the backdrop is `fixed`, so page-scrolling never moves it, and centering a too-tall flex child
// clips it top AND bottom). Full-screen with a pinned header/footer sidesteps both at once: the
// crop frame gets the full remaining height of the screen to work with (so it's always as big as
// it can be), and the footer controls are laid out in normal flow below it — never scrolled away,
// never off-screen, since the header+footer heights are subtracted from the frame's available
// space rather than competing with it inside one scrollable box.
//
// The frame's on-screen size is therefore responsive (CSS `h-full`/`aspect-[5/7]`, not a fixed
// px constant) and measured via ResizeObserver into `frameSize` — every bit of the crop math
// (base scale, pan clamping, and the final crop rect) reads that measured size instead of a
// hardcoded width/height, so it stays correct at any window size or on rotation.
const CROP_ZOOM_STEP = 0.01 // the − / + buttons nudge the zoom 1% at a time (2026-11-24; was 25%)

function ImageCropModal({
  source, uploading, onCancel, onConfirm,
}: { source: Blob; uploading: boolean; onCancel: () => void; onConfirm: (blob: Blob) => void }) {
  useScrollLock()
  // The photo's temporary blob: address — made and revoked in the same effect. It used to be made once in
  // useState and revoked in an effect cleanup: React's dev double-run (StrictMode) revoked it before the
  // <img> loaded, so on localhost the photo never showed (and "Use this image" stayed off) — 2026-11-24
  const [src, setSrc] = useState<string | null>(null)
  useEffect(() => {
    const url = URL.createObjectURL(source)
    setSrc(url)
    return () => URL.revokeObjectURL(url)
  }, [source])
  const [natural, setNatural] = useState<{ w: number; h: number } | null>(null)
  const [zoom, setZoom] = useState(1)
  // The zoom % text field's own displayed string, deliberately NOT derived straight from `zoom`
  // on every keystroke — clamping (and therefore re-rendering the controlled value) on every
  // single character typed makes typing a 2+ digit number nearly impossible: typing "150" one
  // key at a time hits "1" first, which parses to 1% and instantly clamps up to the 100% floor,
  // snapping the field back to "100" before the "5" or "0" is ever entered. This mirrors how any
  // "type a number with a min/max" field should work: let the text be whatever's typed, and only
  // parse+clamp+apply on blur or Enter (see commitZoomText/onKeyDown below) — never mid-keystroke.
  const [zoomText, setZoomText] = useState('100')
  const zoomInputFocused = useRef(false)
  const [offset, setOffset] = useState({ x: 0, y: 0 })
  const [frameSize, setFrameSize] = useState({ w: 280, h: 392 }) // fallback until measured
  const imgRef = useRef<HTMLImageElement>(null)
  const frameRef = useRef<HTMLDivElement>(null)
  const dragRef = useRef<{ startX: number; startY: number; startOffset: { x: number; y: number } } | null>(null)

  // Keeps the text field showing the current zoom whenever it changes from anywhere ELSE (the
  // slider, the +/- buttons, scroll/pinch) — but never while the field itself has focus, so it
  // doesn't fight live typing.
  useEffect(() => {
    if (!zoomInputFocused.current) setZoomText(String(Math.round(zoom * 100)))
  }, [zoom])

  function commitZoomText(raw: string) {
    const pct = parseInt(raw, 10)
    const next = isNaN(pct) ? zoom : Math.min(CROP_MAX_ZOOM, Math.max(1, pct / 100))
    setZoom(next)
    setZoomText(String(Math.round(next * 100)))
  }

  useLayoutEffect(() => {
    const el = frameRef.current
    if (!el) return
    const update = () => setFrameSize({ w: el.clientWidth, h: el.clientHeight })
    update()
    const ro = new ResizeObserver(update)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  useEffect(() => {
    function onKey(e: KeyboardEvent) { if (e.key === 'Escape') onCancel() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onCancel])

  const baseScale = natural ? Math.max(frameSize.w / natural.w, frameSize.h / natural.h) : 1
  const displayScale = baseScale * zoom
  const displayW = natural ? natural.w * displayScale : 0
  const displayH = natural ? natural.h * displayScale : 0
  const maxOffsetX = Math.max(0, (displayW - frameSize.w) / 2)
  const maxOffsetY = Math.max(0, (displayH - frameSize.h) / 2)

  function clampOffset(o: { x: number; y: number }) {
    return {
      x: Math.min(maxOffsetX, Math.max(-maxOffsetX, o.x)),
      y: Math.min(maxOffsetY, Math.max(-maxOffsetY, o.y)),
    }
  }

  // Zooming out (or the frame itself resizing) shrinks the valid offset range — re-clamp so a
  // pan made at high zoom, or in a bigger frame, doesn't leave a gap at the edge afterward.
  useEffect(() => { setOffset((o) => clampOffset(o)) }, [zoom, natural, frameSize.w, frameSize.h]) // eslint-disable-line react-hooks/exhaustive-deps

  function handlePointerDown(e: React.PointerEvent) {
    e.preventDefault()
    dragRef.current = { startX: e.clientX, startY: e.clientY, startOffset: offset }
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
  }
  function handlePointerMove(e: React.PointerEvent) {
    if (!dragRef.current) return
    setOffset(clampOffset({
      x: dragRef.current.startOffset.x + (e.clientX - dragRef.current.startX),
      y: dragRef.current.startOffset.y + (e.clientY - dragRef.current.startY),
    }))
  }
  function handlePointerUp() { dragRef.current = null }
  function handleWheel(e: React.WheelEvent) {
    e.preventDefault()
    setZoom((z) => Math.min(CROP_MAX_ZOOM, Math.max(1, z - e.deltaY * 0.0015)))
  }

  function confirm() {
    const el = imgRef.current
    if (!el || !natural) return
    const canvas = document.createElement('canvas')
    canvas.width = CROP_OUTPUT_W
    canvas.height = CROP_OUTPUT_H
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    // Invert the on-screen positioning math to find which rectangle of the *original* photo
    // (in its natural pixel coordinates) is currently visible inside the frame.
    const srcW = frameSize.w / displayScale
    const srcH = frameSize.h / displayScale
    const srcX = natural.w / 2 - (frameSize.w / 2 + offset.x) / displayScale
    const srcY = natural.h / 2 - (frameSize.h / 2 + offset.y) / displayScale
    ctx.drawImage(el, srcX, srcY, srcW, srcH, 0, 0, CROP_OUTPUT_W, CROP_OUTPUT_H)
    canvas.toBlob((blob) => { if (blob) onConfirm(blob) }, 'image/webp', CROP_QUALITY)
  }

  if (typeof document === 'undefined') return null

  // Rendered via portal straight to <body>, not inline here: this component is always mounted
  // inside AddCardForm/EditCardForm's `.card-glass` container, which uses `backdrop-blur-sm` —
  // and per the CSS spec, a `backdrop-filter` on an ancestor creates a new containing block for
  // `position: fixed` descendants. Left inline, this "full-screen" overlay actually centers on
  // that (possibly scrolled, definitely not viewport-sized) card-glass box instead of the real
  // viewport — which is exactly what shipped broken before this was portaled out. See the
  // matching fix (and same root cause) on CardTable's hover-preview portal above.
  return createPortal(
    <div className="crop-modal-backdrop fixed inset-0 z-50 bg-slate-950 flex flex-col">
      <div className="shrink-0 flex items-center justify-between px-4 sm:px-6 py-4 border-b border-slate-800">
        <div className="flex items-center gap-2 text-base font-semibold text-ink">
          <ZoomIn size={18} className="text-violet-600" />
          Fit the card to the frame
        </div>
        <button
          type="button"
          onClick={onCancel}
          className="w-9 h-9 flex items-center justify-center rounded-full text-slate-400 hover:text-ink hover:bg-slate-800 transition-colors"
        >
          <X size={20} />
        </button>
      </div>

      <div className="flex-1 min-h-0 flex items-center justify-center p-4 sm:p-8 overflow-hidden">
        <div
          ref={frameRef}
          className="crop-modal-frame relative h-full max-h-[40rem] w-auto aspect-[5/7] max-w-[92vw] rounded-2xl border border-slate-700 bg-slate-900 shadow-2xl shadow-black/60 overflow-hidden touch-none select-none cursor-move ring-1 ring-black/40"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          onWheel={handleWheel}
        >
          {src && <img
            ref={imgRef}
            src={src}
            alt=""
            draggable={false}
            onLoad={(e) => setNatural({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })}
            className="absolute pointer-events-none max-w-none"
            style={{
              width: displayW || undefined,
              height: displayH || undefined,
              left: '50%',
              top: '50%',
              transform: `translate(-50%, -50%) translate(${offset.x}px, ${offset.y}px)`,
            }}
          />}
          {/* Rule-of-thirds guide + viewfinder corners — purely decorative, pointer-events-none so
              drag/wheel/scroll still land on the frame div's own handlers underneath. */}
          <div className="pointer-events-none absolute inset-0">
            <div className="absolute inset-y-0 left-1/3 w-px bg-white/20" />
            <div className="absolute inset-y-0 left-2/3 w-px bg-white/20" />
            <div className="absolute inset-x-0 top-1/3 h-px bg-white/20" />
            <div className="absolute inset-x-0 top-2/3 h-px bg-white/20" />
            <div className="absolute top-0 left-0 w-6 h-6 border-t-2 border-l-2 border-white/80 rounded-tl-lg" />
            <div className="absolute top-0 right-0 w-6 h-6 border-t-2 border-r-2 border-white/80 rounded-tr-lg" />
            <div className="absolute bottom-0 left-0 w-6 h-6 border-b-2 border-l-2 border-white/80 rounded-bl-lg" />
            <div className="absolute bottom-0 right-0 w-6 h-6 border-b-2 border-r-2 border-white/80 rounded-br-lg" />
          </div>
        </div>
      </div>

      <div className="shrink-0 border-t border-slate-800 px-4 sm:px-6 py-4">
        <div className="max-w-md mx-auto w-full space-y-3">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(1, z - CROP_ZOOM_STEP))}
              className="shrink-0 w-9 h-9 flex items-center justify-center rounded-full bg-slate-800 text-slate-300 hover:bg-violet-600 hover:text-white transition-colors"
              title="Zoom out"
            >
              <ZoomOut size={16} />
            </button>
            <input
              type="range"
              min={1}
              max={CROP_MAX_ZOOM}
              step={0.01}
              value={zoom}
              onChange={(e) => setZoom(parseFloat(e.target.value))}
              className="flex-1 accent-violet-600 cursor-pointer"
            />
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(CROP_MAX_ZOOM, z + CROP_ZOOM_STEP))}
              className="shrink-0 w-9 h-9 flex items-center justify-center rounded-full bg-slate-800 text-slate-300 hover:bg-violet-600 hover:text-white transition-colors"
              title="Zoom in"
            >
              <ZoomIn size={16} />
            </button>
            <div className="shrink-0 flex items-center gap-0.5 bg-slate-950 border border-slate-800 rounded-lg pl-2.5 pr-2 py-1.5">
              <input
                type="number"
                min={100}
                max={Math.round(CROP_MAX_ZOOM * 100)}
                step={5}
                value={zoomText}
                onFocus={() => { zoomInputFocused.current = true }}
                onChange={(e) => setZoomText(e.target.value)}
                onBlur={(e) => { zoomInputFocused.current = false; commitZoomText(e.target.value) }}
                onKeyDown={(e) => {
                  if (e.key !== 'Enter') return
                  commitZoomText(e.currentTarget.value)
                  e.currentTarget.blur()
                }}
                className="w-10 bg-transparent text-right text-sm text-slate-200 outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
              />
              <span className="text-sm text-slate-500">%</span>
            </div>
          </div>
          <div className="text-xs text-slate-500 text-center">Drag the photo to reposition it — scroll, pinch, or zoom above.</div>
          <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onCancel}
              disabled={uploading}
              className="btn-secondary justify-center py-2.5 disabled:opacity-50"
              title={uploading ? 'Upload in progress — the crop can no longer be discarded' : undefined}
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={confirm}
              disabled={uploading || !natural}
              className="btn-primary justify-center py-2.5 disabled:opacity-50"
            >
              {uploading && <Loader2 size={14} className="animate-spin" />}
              Use this image
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  )
}

// Shared by AddCardForm/EditCardForm's field lists — a slightly bigger, rounder, focus-styled
// take on the plain "bg-slate-950 border ..." classes the rest of this file's compact admin
// tables use, since these two forms are more of a "fill out a card" experience than a data grid.
const FIELD_CLASS = 'bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-2 text-slate-200 outline-none transition-colors focus:border-violet-600'

// Mirrors the id scheme the old server-side add route used, so manually-added cards keep the
// same recognizable shape ("custom-riftbound-ven-227-showcase") as before this migration.
function synthesizeId(game: Game, card: Record<string, unknown>, variant?: string): string {
  const setCode = game === 'riftbound' ? card.setCode : card.set
  const slug = (variant || '1').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-+|-+$)/g, '') || '1'
  // The real `number` field (stored on the card doc, e.g. "10/P3") can contain a "/" —
  // sanitize it here for the id only, since a "/" inside a doc() path segment breaks
  // Firestore's path splitting. The unsanitized value is still what gets saved/displayed.
  const numberSlug = String(card.number ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-+|-+$)/g, '')
  return `custom-${game}-${String(setCode ?? 'unknown').toLowerCase()}-${numberSlug}-${slug}`
}

function AddCardForm({
  game, activeSet, prefill, onSaved, onError, onSetInfoUpdated,
}: {
  game: Game
  activeSet: SetOption
  prefill?: Partial<CatalogCard> | null
  onSaved: () => void
  onError: (msg: string | null) => void
  onSetInfoUpdated: (patch: { releaseDate?: string }) => void
}) {
  // Only needs to be unique for the lifetime of this in-progress upload — the card's real
  // catalog id gets synthesized server-side on Save, independent of this filename.
  const [uploadId] = useState(() => `new-${Math.random().toString(36).slice(2)}`)
  const [number, setNumber] = useState(prefill?.number ?? '')
  const [name, setName] = useState(prefill?.name ?? '')
  const [rarity, setRarity] = useState(prefill?.rarity ?? '')
  const [variant, setVariant] = useState('')
  const [apiId, setApiId] = useState('')
  const [imageUrl, setImageUrl] = useState(prefill?.imageUrl ?? '')
  const [marketPrice, setMarketPrice] = useState(prefill?.marketPrice ? String(prefill.marketPrice) : '')
  const [marketPriceFoil, setMarketPriceFoil] = useState('')
  const [notes, setNotes] = useState('')
  // Release date is a SET fact, not a per-card one (see CLAUDE.md's set-registry section) — this
  // input exists here purely as a convenience so filling in a brand-new set's date doesn't
  // require a separate trip to the "Edit" button on the info bar above the table while you're
  // already here adding its first card. Saving a changed value patches the set's registry entry
  // (Firestore registry/main doc), not the card doc.
  const [releaseDate, setReleaseDate] = useState(activeSet.releaseDate || '')
  const [candidates, setCandidates] = useState<LookupCandidate[]>([])
  const [looking, setLooking] = useState(false)
  const [saving, setSaving] = useState(false)
  const [imageBusy, setImageBusy] = useState(false)

  // Lorcana/Riftbound sets always have a registry entry (it's the source of truth for their
  // whole set list); Pokemon's and MTG's official sets come live from an external API
  // (api.pokemontcg.io / Scryfall) with nothing local to patch — only their own custom
  // ("New Set") sets are registry-backed.
  const setDateEditable = (game !== 'pokemon' && game !== 'mtg') || !!activeSet.isCustom

  async function runLookup() {
    setLooking(true)
    onError(null)
    try {
      const res = await adminFetch('/api/admin/catalog/lookup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ game, setCode: activeSet.code, number, name: name || undefined, apiId: apiId || undefined }),
      })
      const data = await res.json()
      setCandidates(data.candidates ?? [])
    } catch {
      onError('Lookup request failed.')
    } finally {
      setLooking(false)
    }
  }

  function applyCandidate(c: LookupCandidate) {
    if (c.name) setName(c.name)
    if (c.imageUrl) setImageUrl(c.imageUrl)
    if (c.marketPrice != null) setMarketPrice(String(c.marketPrice))
    if (c.marketPriceFoil != null) setMarketPriceFoil(String(c.marketPriceFoil))
    if (c.rarity) setRarity(c.rarity)
  }

  async function save() {
    if (!number || !name) { onError('Number and name are required.'); return }
    if (imageBusy) { onError('Still uploading the image — wait for it to finish before saving.'); return }
    setSaving(true)
    onError(null)
    const card: Record<string, unknown> = {
      name,
      number,
      setName: activeSet.name,
      rarity: rarity || '',
      imageUrl: imageUrl || '',
      marketPrice: parseFloat(marketPrice) || 0,
      marketPriceFoil: parseFloat(marketPriceFoil) || 0,
      notes: notes.trim() || '',
      ...(game === 'riftbound' ? { setCode: activeSet.code } : { set: activeSet.code }),
      // Reuse the real official id when we have one (e.g. Pokemon's apiId, or MTG's Scryfall
      // UUID) so the card behaves identically to a normally-scraped one; otherwise the add route
      // synthesizes one.
      ...((game === 'pokemon' || game === 'mtg') && apiId ? { id: apiId } : {}),
    }
    try {
      // Reuse a real external id when we have one (e.g. a genuine Pokemon/MTG apiId) so the card
      // behaves identically to a normally-scraped one; otherwise synthesize a placeholder.
      const id = typeof card.id === 'string' && card.id ? card.id : synthesizeId(game, card, variant)
      const cardRef = doc(db, 'catalog', game, 'cards', id)
      const existing = await getDoc(cardRef)
      if (existing.exists()) { onError(`A custom card with id "${id}" already exists`); return }

      await setDoc(cardRef, { ...card, id, hidden: false, source: 'manual', updatedAt: serverTimestamp() })
      await refreshCatalogCaches(game)

      const trimmedDate = releaseDate.trim()
      if (setDateEditable && trimmedDate !== (activeSet.releaseDate || '')) {
        const res = await adminFetch('/api/set-registry', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ game, setName: activeSet.name, patch: { releaseDate: trimmedDate || null } }),
        })
        if (res.ok) onSetInfoUpdated({ releaseDate: trimmedDate })
        // A failure here shouldn't block the card save that already succeeded — the set's
        // release date can still be fixed separately via the info bar's Edit button.
      }

      onSaved()
    } catch (err) {
      onError(`Save failed: ${(err as Error).message}`)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="card-glass p-5 mb-4">
      <div className="text-sm font-semibold text-ink">Add a card missing from {activeSet.name}</div>
      {prefill && (
        <div className="text-xs text-cyan-600 bg-cyan-100/30 border border-cyan-200/50 rounded-lg px-2.5 py-1.5 mt-2">
          Prefilled from the raw source check — double-check price/image before saving.
        </div>
      )}
      <div className="flex flex-col-reverse sm:flex-row gap-5 mt-4">
        <div className="flex-1 min-w-0 space-y-2.5 text-xs">
          <div className="flex gap-2">
            <input placeholder="No." value={number} onChange={(e) => setNumber(e.target.value)}
              className={cn(FIELD_CLASS, 'w-16 shrink-0')} title="Collector number (e.g. 21b)" />
            <input placeholder="Rarity" value={rarity} onChange={(e) => setRarity(e.target.value)}
              className={cn(FIELD_CLASS, 'flex-1 min-w-0')} />
            <input placeholder="Variant (e.g. showcase)" value={variant} onChange={(e) => setVariant(e.target.value)}
              className={cn(FIELD_CLASS, 'flex-1 min-w-0')} />
          </div>
          <input placeholder="Name" value={name} onChange={(e) => setName(e.target.value)}
            className={cn(FIELD_CLASS, 'w-full')} />
          {(game === 'pokemon' || game === 'mtg') && (
            <input
              placeholder={game === 'mtg' ? 'Official Scryfall id (UUID, optional)' : 'Official apiId (e.g. sv7-1)'}
              value={apiId} onChange={(e) => setApiId(e.target.value)}
              className={cn(FIELD_CLASS, 'w-full')} />
          )}
          <input placeholder="Image URL (paste a link, or use the box →)" value={imageUrl} onChange={(e) => setImageUrl(e.target.value)}
            className={cn(FIELD_CLASS, 'w-full')} />
          <div className="flex gap-2">
            <input placeholder="Price" value={marketPrice} onChange={(e) => setMarketPrice(e.target.value)}
              className={cn(FIELD_CLASS, 'flex-1 min-w-0')} />
            <input placeholder="Foil price" value={marketPriceFoil} onChange={(e) => setMarketPriceFoil(e.target.value)}
              className={cn(FIELD_CLASS, 'flex-1 min-w-0')} />
          </div>
          {setDateEditable ? (
            <input placeholder="Set release date (YYYY-MM-DD)" value={releaseDate} onChange={(e) => setReleaseDate(e.target.value)}
              title="This set's release date — saved to the set itself, not just this card"
              className={cn(FIELD_CLASS, 'w-full')} />
          ) : (
            <div className="flex items-center px-2.5 py-2 text-slate-600" title={`Sourced live from ${game === 'mtg' ? 'Scryfall' : 'the official Pokémon TCG API'}, not editable here`}>
              Released {activeSet.releaseDate || 'unknown'}
            </div>
          )}
          <textarea
            placeholder="Keyword notes (optional) — e.g. &quot;error card&quot;, &quot;watch for reprint&quot;"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            rows={2}
            className={cn(FIELD_CLASS, 'w-full resize-y')}
          />
          <div className="flex items-center gap-2 pt-1">
            <button
              onClick={runLookup}
              disabled={looking || !number}
              className="flex items-center gap-1.5 text-xs font-medium px-3.5 py-2 rounded-lg bg-cyan-600/20 text-cyan-700 hover:bg-cyan-600/30 disabled:opacity-50"
            >
              {looking ? <Loader2 size={12} className="animate-spin" /> : <Wand2 size={12} />}
              Auto-fetch price &amp; image
            </button>
            <button
              onClick={save}
              disabled={saving || imageBusy}
              title={imageBusy ? 'Waiting for the image to finish uploading…' : undefined}
              className="flex items-center gap-1.5 text-xs font-medium px-3.5 py-2 rounded-lg bg-violet-600 text-white hover:bg-violet-500 disabled:opacity-50"
            >
              {saving ? <Loader2 size={12} className="animate-spin" /> : <Search size={12} />}
              Save to catalog
            </button>
            {imageBusy && (
              <span className="flex items-center gap-1.5 text-xs text-slate-500">
                <Loader2 size={12} className="animate-spin" /> Uploading image…
              </span>
            )}
          </div>
        </div>
        <ImageUploadField game={game} uploadId={uploadId} imageUrl={imageUrl} onChange={setImageUrl} onBusyChange={setImageBusy} />
      </div>

      {candidates.length > 0 && (
        <div className="space-y-1.5 mt-4">
          <div className="text-xs text-slate-500">Found — click one to prefill:</div>
          {candidates.map((c, i) => (
            <button
              key={i}
              onClick={() => applyCandidate(c)}
              disabled={!!c.note}
              className={cn(
                'w-full text-left text-xs px-2.5 py-1.5 rounded border',
                c.note ? 'border-slate-800 text-slate-500 cursor-default' : 'border-slate-700 text-slate-300 hover:bg-slate-800',
              )}
            >
              {c.note ?? `${c.name} — $${c.marketPrice ?? 0}${c.marketPriceFoil ? ` / $${c.marketPriceFoil} foil` : ''} (${c.source})`}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

function EditCardForm({
  game, card, stagnant, sets, setSections, onSave, onCancel,
}: {
  game: Game
  card: CatalogCard
  stagnant?: boolean   // nothing updates its price on its own — so it can be typed (scripts/lib/stagnant.mjs)
  sets: SetOption[]
  setSections: Array<[string, SetOption[]]> | null // the set picker's category sections
  onSave: (patch: Record<string, unknown>) => Promise<void>
  onCancel: () => void
}) {
  const [number, setNumber] = useState(card.number)
  const [cardSet, setCardSet] = useState(card.setName)
  // Two pickers — category, then a set in it — so a game with lots of sets (Pokémon) isn't one
  // huge list. Games without categories just get the set list.
  const sectionOf = (name: string) => setSections?.find(([, list]) => list.some((s) => s.name === name))?.[0] ?? null
  const [section, setSection] = useState(() => sectionOf(card.setName))
  const sectionSets = setSections ? setSections.find(([label]) => label === section)?.[1] ?? [] : sets
  // Which cards can change set: hand-added ones, and Needs Review cards (their set lives in the
  // review record, which every sync follows). A regular synced card's set comes from its source,
  // so the next sync would just move it back.
  const movable = !!card.isCustom || isReviewCard(game, card)
  const [name, setName] = useState(card.name)
  const [rarity, setRarity] = useState(card.rarity ?? '')
  const [imageUrl, setImageUrl] = useState(card.imageUrl ?? '')
  // live price from the sync (see PriceLink) — a hand-added card too once TCGplayer or PriceCharting prices it
  const priceLinked = !stagnant && (!card.isCustom || Number(card.tcgProductId) > 0 || card.priceSource === 'pricecharting')
  const [marketPrice, setMarketPrice] = useState(card.marketPrice ? String(card.marketPrice) : '')
  const [marketPriceFoil, setMarketPriceFoil] = useState(card.marketPriceFoil ? String(card.marketPriceFoil) : '')
  const [notes, setNotes] = useState(card.notes ?? '')
  const [saving, setSaving] = useState(false)
  const [imageBusy, setImageBusy] = useState(false)

  async function save() {
    if (!number || !name || imageBusy) return
    setSaving(true)
    const next: Record<string, unknown> = {
      number,
      name,
      setName: cardSet,
      rarity: rarity || '',
      imageUrl: imageUrl || '',
      marketPrice: parseFloat(marketPrice) || 0,
      marketPriceFoil: parseFloat(marketPriceFoil) || 0,
      notes: notes.trim() || '',
    }
    // Only what was actually changed — a card opened from whole-catalog search arrives without
    // some fields (notes), and writing every field back erased them.
    const before: Record<string, unknown> = {
      number: card.number, name: card.name, setName: card.setName, rarity: card.rarity ?? '', imageUrl: card.imageUrl ?? '',
      marketPrice: card.marketPrice || 0, marketPriceFoil: card.marketPriceFoil || 0, notes: card.notes ?? '',
    }
    const patch = Object.fromEntries(Object.entries(next).filter(([k, v]) => v !== before[k] && !(priceLinked && k.startsWith('marketPrice'))))
    // A price typed for a stagnant card is a hand price: every sync keeps it until it finds a real one
    if (!priceLinked && ('marketPrice' in patch || 'marketPriceFoil' in patch)) {
      Object.assign(patch, { priceSource: 'manual', manualPriceAt: new Date().toISOString(), manualPriceNote: 'Set in Admin Catalog' })
    }
    try {
      if (Object.keys(patch).length) await onSave(patch)
      else onCancel()
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="card-glass p-5 mb-4 border-violet-300/50">
      <div className="text-sm font-semibold text-ink">
        Editing &quot;{card.name}&quot; · {card.publicCode ?? card.number}
      </div>
      <div className="text-xs text-slate-500 mt-1 mb-4">
        Changes apply to the catalog at once. Collectors&apos; saved copies keep the name and photo they were saved with — to move them onto another card, tick both and Merge
        (number, name, image only — never price).
      </div>
      <div className="flex flex-col-reverse sm:flex-row gap-5">
        <div className="flex-1 min-w-0 space-y-2.5 text-xs">
          <div className="flex gap-2">
            <input placeholder="No." value={number} onChange={(e) => setNumber(e.target.value)}
              className={cn(FIELD_CLASS, 'w-16 shrink-0')} title="Collector number (e.g. 21b)" />
            <input placeholder="Rarity" value={rarity} onChange={(e) => setRarity(e.target.value)}
              className={cn(FIELD_CLASS, 'flex-1 min-w-0')} />
          </div>
          <input placeholder="Name" value={name} onChange={(e) => setName(e.target.value)}
            className={cn(FIELD_CLASS, 'w-full')} />
          {/* The set it's in — its category is the set's (Categories panel) */}
          <div className="flex gap-2" title={movable ? 'Move this card to another set' : "This card's set comes from the sync — it would be moved back on the next one"}>
            {setSections && (
              <select
                value={section ?? ''}
                onChange={(e) => {
                  const next = e.target.value
                  setSection(next)
                  // The card's own set if it's in this category, else the category's first set
                  const list = setSections.find(([label]) => label === next)?.[1] ?? []
                  setCardSet(list.some((s) => s.name === card.setName) ? card.setName : list[0]?.name ?? card.setName)
                }}
                disabled={!movable}
                className={cn(FIELD_CLASS, 'w-2/5 min-w-0', !movable && 'opacity-60 cursor-not-allowed')}
              >
                {!section && <option value="">Category…</option>}
                {setSections.map(([label]) => <option key={label} value={label}>{label}</option>)}
              </select>
            )}
            <select
              value={cardSet}
              onChange={(e) => setCardSet(e.target.value)}
              disabled={!movable}
              className={cn(FIELD_CLASS, 'flex-1 min-w-0', !movable && 'opacity-60 cursor-not-allowed')}
            >
              {!sectionSets.some((s) => s.name === cardSet) && <option value={cardSet}>{cardSet}</option>}
              {sectionSets.map((s) => <option key={s.name} value={s.name}>{s.name}</option>)}
            </select>
          </div>
          <input placeholder="Image URL (paste a link, or use the box →)" value={imageUrl} onChange={(e) => setImageUrl(e.target.value)}
            className={cn(FIELD_CLASS, 'w-full')} />
          {/* A synced card's price comes from its source on every sync — not editable here (a typed
              price would just be replaced). Only cards added by hand, and stagnant ones (nothing
              prices them — the sync keeps a hand price), have a price to type. */}
          {priceLinked ? (
            <div className="flex items-center gap-2 rounded-lg border border-slate-800 bg-slate-900/40 px-3 py-2 text-xs text-slate-400">
              <span className="text-ink font-medium">{card.marketPrice ? formatUSD(card.marketPrice) : '—'}</span>
              {!!card.marketPriceFoil && <span>/ {formatUSD(card.marketPriceFoil)} foil</span>}
              <span className="ml-auto"><PriceLink game={game} card={card} /></span>
            </div>
          ) : (
            <div className="flex gap-2">
              <input placeholder="Price" value={marketPrice} onChange={(e) => setMarketPrice(e.target.value)}
                className={cn(FIELD_CLASS, 'flex-1 min-w-0')} />
              <input placeholder="Foil price" value={marketPriceFoil} onChange={(e) => setMarketPriceFoil(e.target.value)}
                className={cn(FIELD_CLASS, 'flex-1 min-w-0')} />
            </div>
          )}
          <textarea
            placeholder="Keyword notes (optional) — e.g. &quot;error card&quot;, &quot;watch for reprint&quot;"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            rows={2}
            className={cn(FIELD_CLASS, 'w-full resize-y')}
          />
          {/* Where its graded prices come from — change or remove a wrong link (PriceChartingLink.tsx) */}
          <PriceChartingLink catalog={game} cardId={card.id} />
          <div className="flex items-center gap-2 pt-1">
            <button
              onClick={save}
              disabled={saving || imageBusy}
              title={imageBusy ? 'Waiting for the image to finish uploading…' : undefined}
              className="flex items-center gap-1.5 text-xs font-medium px-3.5 py-2 rounded-lg bg-violet-600 text-white hover:bg-violet-500 disabled:opacity-50"
            >
              {saving ? <Loader2 size={12} className="animate-spin" /> : <Pencil size={12} />}
              Save Changes
            </button>
            <button
              onClick={onCancel}
              className="text-xs font-medium px-3.5 py-2 rounded-lg text-slate-400 hover:text-ink"
            >
              Cancel
            </button>
            {imageBusy && (
              <span className="flex items-center gap-1.5 text-xs text-slate-500">
                <Loader2 size={12} className="animate-spin" /> Uploading image…
              </span>
            )}
          </div>
        </div>
        <ImageUploadField game={game} uploadId={card.id} imageUrl={imageUrl} onChange={setImageUrl} onBusyChange={setImageBusy} />
      </div>
    </div>
  )
}

// ── New Set — registers a set in the registry (Firestore registry/main doc) ─────
// Covers two cases: a real upstream set the sync hasn't auto-detected/matched yet, and a
// wholly custom/curated set that will never come from any scraper. Either way it's created
// with tcgcsvGroupId/lorcastId left null, so a future sync never mistakes it for something it
// should be overwriting — "Add Missing Card" is how it actually gets populated afterward.

const NEW_CATEGORY = '__new_category__'

function NewSetForm({
  game, categories, onSaved, onCancel, onError,
}: {
  game: Game
  // The page's live category list (CatalogCategories' useCategories) — not a fresh read of
  // /api/set-registry here, which is CDN-cached and only lists groupOrder (missing "Special" and
  // anything just created).
  categories: string[] | null
  onSaved: (setName: string) => void
  onCancel: () => void
  onError: (msg: string | null) => void
}) {
  // Pokemon, One Piece, and MTG all derive their Cardex groups automatically (Pokemon: live
  // `series` field; One Piece: set-code prefix; MTG: Scryfall's `set_type` — see CLAUDE.md quirk
  // #9), so a custom set in any of them has no cardexGroup to pick; it only needs a name (and
  // optionally a code/release date) to become addable/searchable in the catalog.
  const needsCardexGroup = game !== 'pokemon' && game !== 'onepiece' && game !== 'mtg'
  const groupOrder = useMemo(() => categories ?? [], [categories])
  const loadingGroups = needsCardexGroup && categories === null
  const [setName, setSetName] = useState('')
  const [code, setCode] = useState('')
  const [releaseDate, setReleaseDate] = useState('')
  const [cardexGroup, setCardexGroup] = useState('')
  const [newCategory, setNewCategory] = useState('')
  const [saving, setSaving] = useState(false)
  useEffect(() => { if (!cardexGroup && groupOrder.length) setCardexGroup(groupOrder[0]) }, [cardexGroup, groupOrder])
  const isNewCategory = cardexGroup === NEW_CATEGORY
  const category = isNewCategory ? newCategory.trim() : cardexGroup

  async function save() {
    if (!setName.trim()) { onError('Set name is required.'); return }
    if (needsCardexGroup && !category) { onError(isNewCategory ? 'Name the new category.' : 'Pick a Cardex category.'); return }
    setSaving(true)
    onError(null)
    try {
      const res = await adminFetch('/api/set-registry', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          game, setName: setName.trim(), code: code.trim(), releaseDate: releaseDate.trim(),
          ...(needsCardexGroup ? { cardexGroup: category, newCardexGroup: isNewCategory } : {}),
        }),
      })
      const data = await res.json()
      if (!res.ok) { onError(data.error ?? 'Failed to create set.'); return }
      onSaved(setName.trim())
    } catch (err) {
      onError(`Failed to create set: ${(err as Error).message}`)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="card-glass p-4 mb-4 space-y-3 border-cyan-300/50">
      <div className="text-sm font-semibold text-ink">Register a new {game} set</div>
      <div className="text-xs text-slate-500">
        Use this for a real set the auto-sync hasn&apos;t picked up yet, or a fully custom/curated
        set. It starts with no cards and no sync link — add cards to it with &quot;Add Missing Card&quot;.
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
        <input placeholder="Set name (e.g. T1 Champion Set)" value={setName} onChange={(e) => setSetName(e.target.value)}
          className="bg-slate-950 border border-slate-800 rounded px-2 py-1.5 text-slate-200 col-span-2" />
        <input placeholder={game === 'riftbound' ? 'Set code (e.g. T1C)' : game === 'onepiece' ? 'Code (e.g. OP01, optional)' : game === 'mtg' ? 'Scryfall set code (e.g. khm, optional)' : 'Code (optional)'} value={code} onChange={(e) => setCode(e.target.value)}
          className="bg-slate-950 border border-slate-800 rounded px-2 py-1.5 text-slate-200" />
        <input placeholder="Release date (YYYY-MM-DD, optional)" value={releaseDate} onChange={(e) => setReleaseDate(e.target.value)}
          className="bg-slate-950 border border-slate-800 rounded px-2 py-1.5 text-slate-200" />
        {needsCardexGroup && (
          loadingGroups ? (
            <div className="flex items-center gap-1.5 text-slate-500"><Loader2 size={12} className="animate-spin" /> Loading categories…</div>
          ) : (
            <>
              <label className="flex items-center gap-1.5 text-slate-500 col-span-2 sm:col-span-1">
                Category
                <select
                  value={cardexGroup}
                  onChange={(e) => setCardexGroup(e.target.value)}
                  className="flex-1 min-w-0 bg-slate-950 border border-slate-800 rounded px-2 py-1.5 text-slate-200"
                >
                  {groupOrder.map((g) => <option key={g} value={g}>{g}</option>)}
                  <option value={NEW_CATEGORY}>New category…</option>
                </select>
              </label>
              {isNewCategory && (
                <input autoFocus placeholder="New category name" value={newCategory} onChange={(e) => setNewCategory(e.target.value)}
                  className="bg-slate-950 border border-slate-800 rounded px-2 py-1.5 text-slate-200" />
              )}
            </>
          )
        )}
      </div>
      <div className="flex items-center gap-2">
        <button
          onClick={save}
          disabled={saving || loadingGroups}
          className="flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 rounded-lg bg-cyan-600 text-white hover:bg-cyan-500 disabled:opacity-50"
        >
          {saving ? <Loader2 size={12} className="animate-spin" /> : <FolderPlus size={12} />}
          Create Set
        </button>
        <button onClick={onCancel} className="text-xs font-medium px-3 py-1.5 rounded-lg text-slate-400 hover:text-ink">
          Cancel
        </button>
      </div>
    </div>
  )
}

// ── Raw Source Check — diffs the raw TCGCSV feed + official gallery scrape against the local
// catalog, independent of the app's own matching logic, so a silently-skipped card is visible
// even if it's a matching bug (not a genuinely missing card) causing the gap. ──────────────────

interface RawSourceResult {
  setName: string
  localCardCount: number
  gallery: {
    totalFound: number
    missingFromCatalog: Array<{ id: string; name: string; number: string; publicCode?: string; rarity?: string; imageUrl?: string }>
    truncated: boolean
    error: string | null
  }
  tcgcsv: {
    groupId: number | null
    unmatchedRows: Array<{ name: string; number: string }>
    truncated: boolean
    error: string | null
  }
}

function RawSourceCheckPanel({
  setCode, onClose, onAddCandidate,
}: { setCode: string; onClose: () => void; onAddCandidate: (prefill: Partial<CatalogCard>) => void }) {
  const [result, setResult] = useState<RawSourceResult | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let stale = false
    setLoading(true)
    setError(null)
    adminFetch(`/api/admin/catalog/raw-source?game=riftbound&setCode=${encodeURIComponent(setCode)}`)
      .then(async (r) => {
        const data = await r.json()
        if (stale) return
        if (!r.ok) { setError(data.error ?? 'Raw source check failed.'); return }
        setResult(data)
      })
      .catch(() => { if (!stale) setError('Raw source check failed.') })
      .finally(() => { if (!stale) setLoading(false) })
    return () => { stale = true }
  }, [setCode])

  return (
    <div className="card-glass p-4 mb-4 space-y-4 border-cyan-300/50">
      <div className="flex items-center justify-between">
        <div className="text-sm font-semibold text-ink">Raw source check</div>
        <button onClick={onClose} className="p-1 rounded text-slate-500 hover:text-ink hover:bg-slate-800">
          <X size={14} />
        </button>
      </div>

      {loading && (
        <div className="flex items-center gap-2 text-slate-500 text-sm py-4">
          <Loader2 size={16} className="animate-spin" /> Fetching TCGCSV and the official gallery…
        </div>
      )}

      {error && (
        <div className="flex items-start gap-2 text-red-600 text-xs bg-red-100/30 border border-red-200/50 rounded-lg px-3 py-2">
          <AlertCircle size={14} className="shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {result && (
        <>
          <div className="text-xs text-slate-500">
            Local catalog has <span className="text-ink font-medium">{result.localCardCount}</span> cards for {result.setName}.
          </div>

          <div>
            <div className="text-xs font-semibold text-slate-300 mb-2">
              Official gallery — {result.gallery.totalFound} cards found upstream
              {result.gallery.missingFromCatalog.length > 0 && (
                <span className="text-cyan-600"> · {result.gallery.missingFromCatalog.length} not in the local catalog</span>
              )}
            </div>
            {result.gallery.error && <div className="text-xs text-red-600 mb-2">{result.gallery.error}</div>}
            {result.gallery.missingFromCatalog.length === 0 && !result.gallery.error && (
              <div className="text-xs text-emerald-600">Every card the gallery has for this set is in the local catalog.</div>
            )}
            {result.gallery.missingFromCatalog.length > 0 && (
              <div className="space-y-1 max-h-64 overflow-y-auto">
                {result.gallery.missingFromCatalog.map((c) => (
                  <div key={c.id} className="flex items-center gap-2 text-xs bg-slate-900/60 rounded px-2 py-1.5">
                    {c.imageUrl ? <img src={c.imageUrl} alt="" className="w-6 h-8 object-cover rounded shrink-0" /> : <div className="w-6 h-8 bg-slate-800 rounded shrink-0" />}
                    <div className="min-w-0 flex-1">
                      <div className="text-slate-200 truncate">{c.name}</div>
                      <div className="text-slate-500">#{c.number} {c.rarity ? `· ${c.rarity}` : ''} {c.publicCode ? `· ${c.publicCode}` : ''}</div>
                    </div>
                    <button
                      onClick={() => onAddCandidate({ number: c.number, name: c.name, rarity: c.rarity, imageUrl: c.imageUrl })}
                      className="shrink-0 text-[0.6875rem] font-medium text-cyan-600 hover:text-cyan-700 flex items-center gap-1"
                    >
                      <Plus size={11} /> Add
                    </button>
                  </div>
                ))}
                {result.gallery.truncated && <div className="text-slate-600 text-[0.6875rem] px-1">Showing the first 200 — there are more.</div>}
              </div>
            )}
          </div>

          <div>
            <div className="text-xs font-semibold text-slate-300 mb-2">
              TCGCSV price feed
              {result.tcgcsv.groupId == null ? (
                <span className="text-slate-500"> — no group id registered for this set yet</span>
              ) : (
                result.tcgcsv.unmatchedRows.length > 0 && (
                  <span className="text-cyan-600"> · {result.tcgcsv.unmatchedRows.length} rows with no matching local card</span>
                )
              )}
            </div>
            {result.tcgcsv.error && <div className="text-xs text-red-600 mb-2">{result.tcgcsv.error}</div>}
            {result.tcgcsv.groupId != null && result.tcgcsv.unmatchedRows.length === 0 && !result.tcgcsv.error && (
              <div className="text-xs text-emerald-600">Every priced row in TCGCSV matches a local card by number.</div>
            )}
            {result.tcgcsv.unmatchedRows.length > 0 && (
              <div className="space-y-1 max-h-48 overflow-y-auto">
                {result.tcgcsv.unmatchedRows.map((row, i) => (
                  <div key={i} className="text-xs bg-slate-900/60 rounded px-2 py-1.5 text-slate-300">
                    #{row.number} — {row.name}
                  </div>
                ))}
                {result.tcgcsv.truncated && <div className="text-slate-600 text-[0.6875rem] px-1">Showing the first 200 — there are more.</div>}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  )
}
