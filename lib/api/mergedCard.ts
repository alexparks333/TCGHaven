export interface MergedCardRef { id: string; name: string; setName: string; number: string }

type Mergeable = { id: string; name: string; setName: string; number: string; mergedInto?: string }

/**
 * The card a merged catalog card's copies live on now (lib/cardMerges.ts), for the staff catalog's
 * "Merged into …" line — following a chain (A → B, later B → C), never looping. Undefined when the
 * card wasn't merged.
 */
export function mergedCardOf(card: Mergeable, byId: ReadonlyMap<string, Mergeable>): MergedCardRef | undefined {
  if (!card.mergedInto) return undefined
  const seen = new Set([card.id])
  let at: Mergeable | undefined
  let next: string | undefined = card.mergedInto
  while (next && !seen.has(next)) {
    seen.add(next)
    const found = byId.get(next)
    if (!found) break
    at = found
    next = found.mergedInto
  }
  // The kept card is missing from the catalog: still say where it went
  if (!at) return { id: card.mergedInto, name: card.mergedInto, setName: '', number: '' }
  return { id: at.id, name: at.name, setName: at.setName, number: at.number }
}
