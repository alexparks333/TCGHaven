import { loadVisibleCatalog } from './catalog'
import { rankCards } from './cardSearch'
import { searchOptionsFor } from './searchTerms'
import { getOnePieceRegistrySets } from './registry'

export interface OnePieceCard {
  id: string        // apitcg's own id — e.g. "OP01-024" (regular), "OP01-024_p1" (parallel)
  name: string
  set: string        // print-numbering prefix, e.g. "OP01", "EB02" (see catalog-sync.mjs)
  setName: string
  number: string
  rarity?: string    // L, C, UC, R, SR, SEC, "SP CARD"
  imageUrl?: string
  marketPrice?: number
  hidden?: boolean
}

export interface OnePieceSet {
  code: string
  name: string
  releaseDate: string
  cardCount: number
  source?: string
}

// Fallback used only if the registry (Firestore registry/main doc) is missing or empty —
// mirrors RIFTBOUND_SETS_FALLBACK's existing pattern. One Piece has no live external "sets" API
// (unlike Pokemon), so — like Riftbound — the registry itself is the set list, populated by
// app/api/sync/onepiece/route.ts the first time a sync runs.
const ONEPIECE_SETS_FALLBACK: OnePieceSet[] = []

export async function getOnePieceSets(): Promise<OnePieceSet[]> {
  const registrySets = await getOnePieceRegistrySets()
  if (registrySets.length === 0) return ONEPIECE_SETS_FALLBACK
  // Card counts from the live catalog, not the registry's (written once when a set was first seen, so
  // 74 of 324 were stale on 2026-12-15) — the Cardex groups sets by size (lib/onepieceSets.ts). A set
  // with no visible cards is left out (9 empty duplicates like "Starter Deck 31: …" next to the real
  // "St-31: …", which kept showing as empty bubbles). Falls back to the registry's count if the catalog
  // can't be read.
  const counts = await loadVisibleCatalog<OnePieceCard>('onepiece')
    .then((cards) => cards.reduce((m, c) => m.set(c.setName, (m.get(c.setName) ?? 0) + 1), new Map<string, number>()))
    .catch(() => null)
  return registrySets
    .map((s) => ({
      code: s.code,
      name: s.setName,
      releaseDate: s.releaseDate ?? '',
      cardCount: counts ? counts.get(s.setName) ?? 0 : s.cardCount,
      source: s.source,
    }))
    .filter((s) => !counts || s.cardCount > 0 || s.source === 'manual')
}

// `onlyId` skips ranking and returns just that catalog card (the Cardex's "add this card").
export async function searchOnePieceCards(query: string, onlyId?: string): Promise<OnePieceCard[]> {
  if (!query.trim()) return []
  const cards = await loadVisibleCatalog<OnePieceCard>('onepiece')
  if (onlyId) return cards.filter((c) => c.id === onlyId)
  return rankCards(cards, query, searchOptionsFor('onepiece'))
}
