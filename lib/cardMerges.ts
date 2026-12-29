// Merged catalog cards (2026-12-29, the Owner: "merge my current cards with your new cards… the
// people who have logged my cards pick up the new one… one ultimate source").
//
// Two catalog cards that are really one card (a hand-added card and the TCGplayer card a sync found
// later, or a duplicate set's copy) are merged: the one staff keep stays; the other is hidden
// (never deleted) and points at the kept one with `mergedInto`, and the move is listed in
// catalog_meta/merges → { [catalog]: { [oldId]: keptId } }.
//
// Collectors' cards: nothing but the owner may write a user's collection (firestore.rules), so the
// server can't move them. Instead each person's app does it the next time it opens
// (components/CardMergeMigrator.tsx): a copy whose catalog card was merged is pointed at the kept
// card — its apiId, name, set, number, photo and rarity — keeping everything that's the
// collector's own (condition, grade, quantity, what they paid, notes). Its price is the kept card's
// from then on, so the portfolio shows the jump (e.g. a hand-priced $85 → TCGplayer's $98.99).

import { doc, getDoc, setDoc, writeBatch, serverTimestamp, deleteField, type Firestore } from 'firebase/firestore'
import type { CatalogKey } from './types'
import type { BadgeDef, SlotCard } from './badges'

export type MergeMap = Partial<Record<string, Record<string, string>>>
const mergesRef = (firestore: Firestore) => doc(firestore, 'catalog_meta', 'merges')

export async function loadMerges(firestore: Firestore): Promise<MergeMap> {
  const snap = await getDoc(mergesRef(firestore))
  return snap.exists() ? (snap.data() as MergeMap) : {}
}

/** Where a merged card's copies go now — following a chain (A → B, later B → C), never looping */
export function resolveMerge(map: MergeMap, catalog: string, id: string): string | null {
  const side = map[catalog]
  if (!side?.[id]) return null
  let at = id
  const seen = new Set([at])
  while (side[at] && !seen.has(side[at])) { at = side[at]; seen.add(at) }
  return at === id ? null : at
}

/** The TCGplayer product a catalog card is priced from, if any */
export function productIdOfCard(card: { id: string; tcgProductId?: number | null }): number | null {
  const n = Number(card.tcgProductId)
  if (Number.isInteger(n) && n > 0) return n
  const m = /-(\d{6,})$/.exec(card.id)
  return m ? Number(m[1]) : null
}

type CatalogDoc = Record<string, unknown> & { id: string; name?: string; source?: string; tcgProductId?: number | null; priceSource?: string }

/**
 * Merges `fromId` into `intoId` (staff only — catalog writes). The kept card takes over the other's
 * TCGplayer product when it has no live price of its own — a hand-added Riftbound card (the sync
 * prices a hand-added card from its `tcgProductId`, scripts/lib/hand-added-tcgplayer.mjs) — and
 * shows that price at once. → what happened, for the staff message.
 */
export async function mergeCatalogCard(firestore: Firestore, catalog: CatalogKey, fromId: string, intoId: string): Promise<{ linkedProduct: number | null }> {
  if (fromId === intoId) throw new Error('Pick two different cards')
  const [fromSnap, intoSnap, merges] = await Promise.all([
    getDoc(doc(firestore, 'catalog', catalog, 'cards', fromId)),
    getDoc(doc(firestore, 'catalog', catalog, 'cards', intoId)),
    loadMerges(firestore),
  ])
  if (!fromSnap.exists() || !intoSnap.exists()) throw new Error('One of the cards no longer exists')
  if (resolveMerge(merges, catalog, intoId) === fromId) throw new Error(`"${intoId}" is already merged into "${fromId}"`)
  const from = { ...fromSnap.data(), id: fromId } as CatalogDoc
  const into = { ...intoSnap.data(), id: intoId } as CatalogDoc
  // Copies move onto the kept card, so it must be one collectors can see
  if (into.hidden) throw new Error(`"${into.name ?? intoId}" is hidden — unhide it first, or keep the other card`)
  // Only Riftbound can hand a synced card's product to a hand-added one (hand-added-tcgplayer.mjs).
  // Anywhere else, keeping the hand card would throw the live price away for a hand price.
  if (catalog !== 'riftbound' && into.source === 'manual' && from.source !== 'manual') {
    throw new Error(`Keep "${from.name ?? fromId}" (${from.setName ?? 'synced'}) — it's the synced card with the live price. Your hand-added card's collectors move onto it.`)
  }

  let linkedProduct: number | null = null
  const batch = writeBatch(firestore)
  const pid = productIdOfCard(from)
  const intoHasLive = !!productIdOfCard(into) && into.priceSource !== 'manual'
  if (catalog === 'riftbound' && into.source === 'manual' && !intoHasLive && pid) {
    linkedProduct = pid
    batch.update(intoSnap.ref, {
      tcgProductId: pid,
      ...(from.tcgGroupId ? { tcgGroupId: from.tcgGroupId } : {}),
      marketPrice: Number(from.marketPrice) || 0,
      marketPriceFoil: Number(from.marketPriceFoil) || 0,
      priceSource: deleteField(), // a live TCGplayer price now (no source field = TCGplayer)
      updatedAt: serverTimestamp(),
    })
  }
  // The list first: if the hide below failed, copies would still move to the kept card
  await setDoc(mergesRef(firestore), { [catalog]: { [fromId]: intoId } }, { merge: true })
  batch.update(fromSnap.ref, { hidden: true, mergedInto: intoId, updatedAt: serverTimestamp() })
  await batch.commit()
  return { linkedProduct }
}

export type KeptCard = Record<string, unknown> & { id: string }

/**
 * Badges with every merged card swapped for the card kept (`keptFor(id)` → the kept card, or null
 * when `id` wasn't merged): the slot's catalog ids (what earning reads) and its display cards. A
 * slot that already had the kept card just loses the merged one. Used for staff badges (Admin
 * Catalog's Merge) and a creator's own book (CardMergeMigrator) — a merge never breaks a badge.
 */
export function remapBadges(badges: BadgeDef[], keptFor: (id: string) => KeptCard | null): { badges: BadgeDef[]; slots: number } {
  let slots = 0
  const next = badges.map((b) => {
    if (!b.slots?.some((s) => s.cardIds?.some((id) => keptFor(id)))) return b
    return {
      ...b,
      slots: b.slots.map((s) => {
        if (!s.cardIds?.some((id) => keptFor(id))) return s
        slots++
        const cardIds = Array.from(new Set(s.cardIds.map((id) => keptFor(id)?.id ?? id)))
        if (!s.cards) return { ...s, cardIds }
        const seen = new Set<string>()
        const cards: SlotCard[] = []
        for (const c of s.cards) {
          const k = keptFor(c.id)
          const card: SlotCard = k
            ? { id: k.id, name: String(k.name ?? c.name), setName: String(k.setName ?? ''), number: String(k.number ?? ''), imageUrl: String(k.imageUrl ?? '') }
            : c
          if (!seen.has(card.id)) { seen.add(card.id); cards.push(card) }
        }
        return { ...s, cardIds, cards }
      }),
    }
  })
  return { badges: next, slots }
}

/** A collector's copy, pointed at the kept card: what the catalog decides, nothing of their own */
export function copyFieldsFrom(card: Record<string, unknown> & { id: string }) {
  return {
    apiId: card.id,
    name: String(card.name ?? ''),
    set: String(card.setName ?? ''),
    setCode: String(card.setCode ?? card.set ?? ''),
    number: String(card.number ?? ''),
    imageUrl: String(card.imageUrl ?? ''),
    ...(card.rarity ? { rarity: String(card.rarity) } : {}),
  }
}
