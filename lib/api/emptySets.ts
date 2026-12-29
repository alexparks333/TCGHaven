import { collection, getDocs, query, where } from 'firebase/firestore'
import { db } from '@/lib/firebase/config'
import { loadSetRegistry, updateSetRegistry, invalidateRegistryCache } from '@/lib/api/registry'
import { loadCatalog } from '@/lib/api/catalog'

// Empty sets (2026-12-29, the category clean-up): a set in a game's registry list with no card at all
// under its name — hidden cards count (a card merged into another doesn't: it's gone for good), so a
// set that only looks empty is never removed. The sync only
// ever adds sets, so an empty one (a duplicate spelling like One Piece's "Starter Deck 31: …" beside
// the real set, or one emptied by Admin Catalog's Merge into…) stays until staff remove it here.
// Used by GET / POST /api/set-registry/empty (Admin Catalog's "empty sets" notice).

export const EMPTY_SET_GAMES = ['onepiece', 'lorcana', 'riftbound'] as const
export type EmptySetGame = typeof EMPTY_SET_GAMES[number]
export const isEmptySetGame = (g: unknown): g is EmptySetGame => typeof g === 'string' && (EMPTY_SET_GAMES as readonly string[]).includes(g)

/** The game's registry sets with no card under their name (hidden ones included) */
export async function emptyRegistrySets(game: EmptySetGame): Promise<string[]> {
  invalidateRegistryCache()
  const [registry, cards] = await Promise.all([loadSetRegistry(), loadCatalog<{ setName?: string; mergedInto?: string }>(game)])
  const used = new Set(cards.filter((c) => !c.mergedInto).map((c) => c.setName))
  return (registry[game].sets as Array<{ setName: string }>).map((s) => s.setName).filter((name) => !used.has(name))
}

/** Removes the named sets that are still empty — each checked against Firestore itself, not a cache. Returns the ones removed. */
export async function removeEmptyRegistrySets(game: EmptySetGame, names: string[]): Promise<string[]> {
  const stillEmpty: string[] = []
  for (const name of names) {
    const snap = await getDocs(query(collection(db, 'catalog', game, 'cards'), where('setName', '==', name)))
    if (snap.docs.every((d) => d.data().mergedInto)) stillEmpty.push(name)
  }
  if (!stillEmpty.length) return []
  return updateSetRegistry((registry) => {
    const sets = registry[game].sets as Array<{ setName: string }>
    const removed = sets.filter((s) => stillEmpty.includes(s.setName)).map((s) => s.setName)
    registry[game].sets = sets.filter((s) => !stillEmpty.includes(s.setName)) as typeof registry[typeof game]['sets']
    return removed
  })
}
