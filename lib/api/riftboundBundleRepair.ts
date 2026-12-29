// Riftbound bundle repair (2026-12-29). On 2026-12-14 TCGplayer folded its separate bundle groups —
// T1 Worlds Champion 2025 (24861), x K/DA: Couture Collection (24943), Worlds Bundle 2025 (24502),
// Secret Garden (24797) — into one new group, "Riftbound Bundles" (24977). The sync took the new
// group for a new set, "Bundles" (RFTB): 27 duplicates of cards the catalog already had (same
// TCGplayer products), while the originals stopped getting prices (their groups are gone).
//
// The repair keeps the originals — the cards collectors logged first — as the one card each:
//  - T1 / x K/DA / Worlds Bundle read their own products out of the new group
//    (`tcgplayerProductIds`), so their cards keep their ids and are priced live again;
//  - the hand-added Secret Garden cards are linked to their products (`tcgProductId`) and priced
//    live (their hand prices give way — rule 42);
//  - each "Bundles" duplicate is merged into its original (lib/cardMerges.ts: hidden, never
//    deleted; anyone who logged one is moved over by their own app) and the Bundles set leaves the
//    registry, so the sync doesn't make it again.
// Each original shows its duplicate's current price straight away. Staff only; runs once (the
// button shows while a "Bundles" set exists).

import { doc, writeBatch, serverTimestamp, deleteField, setDoc } from 'firebase/firestore'
import { db } from '../firebase/config'
import { loadCatalog, invalidateCatalogCache } from './catalog'
import { updateSetRegistry } from './registry'
import { invalidateSetsCache } from './search'
import { productIdOfCard } from '../cardMerges'

export const BUNDLES_CODE = 'RFTB'
const NEW_GROUP = 24977
const TCG_SETS = ['T1', 'RXKDA', 'RWB']   // TCGplayer-only sets: card id `{code}-{productId}`
const HAND_SET = 'Secret Garden'

type Card = Record<string, unknown> & { id: string; name?: string; setName?: string; setCode?: string; number?: string; publicCode?: string; source?: string }

export interface BundlePair { dupId: string; dupName: string; keepId: string; keepName: string; keepSet: string; productId: number; oldPrice: number; newPrice: number }
export interface BundleRepairPlan { pairs: BundlePair[]; unmatched: Array<{ id: string; name: string }>; picks: Record<string, number[]> }

/** "RFTB-001/003" / "1/3" → "1/3" */
const numOf = (c: Card) => {
  const m = /(\d+)([a-z*]?)\s*\/\s*0*(\d+)/i.exec(String(c.publicCode || c.number || ''))
  return m ? `${parseInt(m[1], 10)}${m[2].toLowerCase()}/${m[3]}` : ''
}

export async function planBundleRepair(): Promise<BundleRepairPlan> {
  const cards = await loadCatalog<Card>('riftbound')
  const dups = cards.filter((c) => c.setCode === BUNDLES_CODE)
  const byId = new Map(cards.map((c) => [c.id, c]))
  const hand = cards.filter((c) => c.setName === HAND_SET && c.source === 'manual' && !c.hidden)
  const pairs: BundlePair[] = []
  const unmatched: BundleRepairPlan['unmatched'] = []
  const picks: Record<string, number[]> = Object.fromEntries(TCG_SETS.map((s) => [s, []]))
  for (const d of dups) {
    const pid = productIdOfCard(d)
    if (!pid) { unmatched.push({ id: d.id, name: d.name ?? '' }); continue }
    const code = TCG_SETS.find((s) => byId.has(`${s.toLowerCase()}-${pid}`))
    const keep = code ? byId.get(`${code.toLowerCase()}-${pid}`) : hand.find((h) => numOf(h) && numOf(h) === numOf(d))
    if (!keep) { unmatched.push({ id: d.id, name: d.name ?? '' }); continue }
    if (code) picks[code].push(pid)
    pairs.push({ dupId: d.id, dupName: d.name ?? '', keepId: keep.id, keepName: keep.name ?? '', keepSet: keep.setName ?? '', productId: pid,
      oldPrice: Number(keep.marketPrice) || 0, newPrice: Number(d.marketPrice) || 0 })
  }
  // Every product of a set, not only the ones with a duplicate — a set's card whose duplicate is
  // missing must still be read from the new group
  for (const code of TCG_SETS) {
    for (const c of cards) {
      if (c.setCode !== code) continue
      const pid = productIdOfCard(c)
      if (pid && !picks[code].includes(pid)) picks[code].push(pid)
    }
    picks[code].sort((a, b) => a - b)
  }
  return { pairs, unmatched, picks }
}

export async function applyBundleRepair(plan: BundleRepairPlan): Promise<{ merged: number }> {
  if (plan.unmatched.length) throw new Error(`${plan.unmatched.length} Bundles card(s) have no original to merge into: ${plan.unmatched.map((u) => u.name).join(', ')}`)

  // 1. The registry: each set reads the new group; "Bundles" goes (so the sync doesn't remake it)
  await updateSetRegistry((registry) => {
    const sets = registry.riftbound.sets as unknown as Array<Record<string, unknown>>
    for (const s of sets) {
      if (TCG_SETS.includes(String(s.setCode))) Object.assign(s, { tcgcsvGroupId: NEW_GROUP, tcgplayerProductIds: plan.picks[String(s.setCode)] ?? [] })
      if (s.setName === HAND_SET) s.tcgcsvGroupId = NEW_GROUP
    }
    registry.riftbound.sets = sets.filter((s) => s.setCode !== BUNDLES_CODE) as unknown as typeof registry.riftbound.sets
  })

  // 2. The cards: each original takes its duplicate's live price (and a hand-added one its product);
  //    each duplicate is merged into its original
  const cards = new Map((await loadCatalog<Card>('riftbound')).map((c) => [c.id, c]))
  const merges: Record<string, string> = {}
  const batch = writeBatch(db)
  for (const p of plan.pairs) {
    const dup = cards.get(p.dupId)
    const keep = cards.get(p.keepId)
    if (!dup || !keep) continue
    const patch: Record<string, unknown> = { updatedAt: serverTimestamp() }
    if (keep.source === 'manual') patch.tcgProductId = p.productId
    if ((Number(dup.marketPrice) || 0) > 0 || (Number(dup.marketPriceFoil) || 0) > 0) {
      for (const k of ['marketPrice', 'marketPriceFoil', 'lowPriceNM', 'lowPriceNMFoil']) patch[k] = dup[k] ?? deleteField()
      patch.priceSource = dup.priceSource ?? deleteField()
      patch.pcUrl = dup.pcUrl ?? deleteField()
    }
    batch.update(doc(db, 'catalog', 'riftbound', 'cards', p.keepId), patch)
    batch.update(doc(db, 'catalog', 'riftbound', 'cards', p.dupId), { hidden: true, mergedInto: p.keepId, updatedAt: serverTimestamp() })
    merges[p.dupId] = p.keepId
  }
  // The merge list before the hides land, so no copy is ever left pointing at a hidden card
  await setDoc(doc(db, 'catalog_meta', 'merges'), { riftbound: merges }, { merge: true })
  await batch.commit()
  invalidateCatalogCache('riftbound')
  invalidateSetsCache('riftbound')
  return { merged: plan.pairs.length }
}
