import { doc, setDoc, getDoc, getDocs, collection, deleteField } from 'firebase/firestore'
import { db } from '@/lib/firebase/config'
import type { Game } from '@/lib/types'

/**
 * Durable "did the last sync actually work" record, one doc per game at
 * sync_status/{game} — separate from catalog_meta/{game}.lastBulkSyncAt (which only ever
 * records a *successful* run) so a FAILED run is visible too. Nothing about this app's sync
 * pipeline previously surfaced a failure anywhere except an admin happening to be watching the
 * Admin Catalog page's network tab at the exact moment they clicked "Sync" — a cron-triggered
 * failure at 3am was otherwise invisible until someone noticed the catalog looked stale days
 * later. Written by every sync route (success or failure) and the MTG new-set check; read by
 * Admin Catalog's Sync panel.
 */
export interface SyncStatus {
  ok: boolean
  at: string          // ISO timestamp of this attempt
  setCount?: number
  newSets?: string[]
  // Rarity values this sync found that CARDEX_RARITY_ORDER (lib/api/catalog.ts) doesn't have an
  // entry for yet — the Cardex's rarity toggle already works for them (it derives its button
  // list dynamically), this is purely a "go add a color/label" signal. See lib/api/syncHealth.ts.
  newRarities?: string[]
  // Every rarity the run saw — written by the daily CLI runs instead of newRarities (a plain node
  // script can't read CARDEX_RARITY_ORDER); the Sync panel works the new ones out (2026-12-29)
  rarities?: string[]
  via?: string
  // Image-health tracking (see syncToFirestore()'s comment in catalog-sync.mjs) — totalBrokenImages
  // is how many catalog cards currently have an imageUrl that doesn't actually resolve (e.g. a
  // TCGPlayer product photo not uploaded yet); newlyBroken/newlyFixed describe what changed
  // *this* run specifically, since every previously-broken card gets re-checked on every sync.
  totalBrokenImages?: number
  newlyBrokenImages?: number
  newlyFixedImages?: number
  // Riftbound: TCGplayer products this run placed into sets on its own (and how many of them it
  // couldn't place) — listed on Needs Review. See discoverRiftboundProducts() in catalog-sync.mjs.
  newPlacements?: number
  unplaced?: number
  // Pokémon: the secondary source check (TCGplayer primary, GitHub secondary — see
  // scripts/lib/pokemon-tcgplayer.mjs): how many cards each source decided, and where they disagree
  sourceReport?: PokemonSourceReport | { at: string; newCards: number; unpriced: number }
    | { at: string; newCards: number; noName: number; failed: string[] }   // Kayou My Little Pony (downloadMlp)
  error?: string
}

export interface PokemonSourceReport {
  at: string
  linked: number                 // TCGplayer products that are GitHub's cards (GitHub ids kept)
  variants: number               // TCGplayer-only versions of GitHub cards (Poké Ball patterns, stamps…)
  newSets: Array<{ name: string; cards: number }> // sets built from TCGplayer (GitHub didn't have them)
  oddGroups: number              // promo / special groups (their new cards go through Needs Review)
  githubOnly: number             // GitHub cards TCGplayer doesn't list (kept as they are)
  differences: number            // linked cards where the two disagree (number / name / rarity tier)
  differenceExamples: Array<{ id: string; product: number; diffs: Array<{ field: string; github: string; tcgplayer: string }> }>
  claimedCaughtUp: Array<{ group?: string; githubSet: string; kept: string }>
  contentMatched: Array<{ group: string; setId: string; matched: number; of: number }>
  skippedGroups: Array<{ group?: string; reason: string }>
  stalePriceSets: string[]
}

// `id` is normally a Game, but also accepts a distinct key like "mtg-new-set-check" for a
// lightweight check that isn't a real sync and must never clobber that game's real sync_status
// doc (different shape, different meaning — see checkForNewMtgSets() in lib/api/mtg.ts).
export async function recordSyncStatus(id: Game | string, status: SyncStatus): Promise<void> {
  try {
    // merge: true — checkForNewMtgSets() (lib/api/mtg.ts) writes its own `codes`/`updatedAt`
    // baseline fields to this exact same doc id ("mtg-new-set-check"). A non-merged setDoc here
    // used to silently wipe that baseline on every cron run (each write replaced the whole doc),
    // making the MTG new-set check permanently report zero new sets. The two writers' field sets
    // are disjoint, so merging is safe for every other id too.
    // A successful route run drops the last CLI run's `rarities`, so the panel reads this run's
    // newRarities (the CLI drops newRarities the same way — recordCliSyncStatus)
    await setDoc(doc(db, 'sync_status', id), status.ok && !status.rarities ? { ...status, rarities: deleteField(), via: deleteField() } : status, { merge: true })
  } catch {
    // Never let a status-recording failure mask the sync's own real result — the route's
    // response body (and thrown error, if any) is still the source of truth for the caller.
  }
}

export async function getSyncStatus(id: Game | string): Promise<SyncStatus | null> {
  const snap = await getDoc(doc(db, 'sync_status', id))
  return snap.exists() ? (snap.data() as SyncStatus) : null
}

export async function getAllSyncStatuses(): Promise<Partial<Record<string, SyncStatus>>> {
  const snap = await getDocs(collection(db, 'sync_status'))
  const out: Partial<Record<string, SyncStatus>> = {}
  for (const d of snap.docs) out[d.id] = d.data() as SyncStatus
  return out
}
