// One Piece's Cardex set groups (2026-12-15). One Piece has ~320 "sets": the boosters and decks, plus a
// set per promo event (every Treasure Cup, Pirates Party, Championship placing…) — 78 of them with a
// single card. Two groups ("Main Sets" / everything else) made a wall of bubbles, so sets are grouped by
// what they are, and the tiny event sets share one bubble. Shared by the Cardex (CardexPage.tsx
// buildOnePieceGroups) and the server (/api/cardex serves the shared bubble's cards) so both agree.
// Display only: no card's set changes. docs/individualgames/onepiece.md §4.

export type OnePieceSetGroup = 'main' | 'extra' | 'starter' | 'event' | 'promo' | 'small'

/** Promo and event sets with this many cards or fewer share one Cardex bubble (boosters and decks never do) */
export const OP_SMALL_SET_MAX = 10
/** The shared bubble's set name — /api/cardex returns every small set's cards for it */
export const OP_SMALL_SETS_ID = '__op_small_sets__'

export const OP_GROUP_LABELS: Record<OnePieceSetGroup, string> = {
  main: 'Main Sets',
  extra: 'Extra & Premium Boosters',
  starter: 'Starter Decks',
  event: 'Pre-Release & Release Events',
  promo: 'Promos & Event Sets',
  small: 'Promos & Event Sets',
}

const EVENT = /pre-?release|release event|anniversary tournament/i

export function onePieceSetGroup(s: { code?: string | null; name: string; cardCount?: number }): OnePieceSetGroup {
  const code = String(s.code ?? '')
  const isEvent = EVENT.test(s.name)
  if (!isEvent && /^OP\d+$/.test(code)) return 'main'
  if (!isEvent && /^(EB|PRB)\d+$/.test(code)) return 'extra'
  if (!isEvent && /^(ST|GC)\d+$/.test(code)) return 'starter'
  // A tiny promo or event set (a one-card "Pre-release OP06") goes in the shared bubble
  if ((s.cardCount ?? Infinity) <= OP_SMALL_SET_MAX) return 'small'
  return isEvent ? 'event' : 'promo'
}

/** Titles for main sets whose stored name is just their code ("Op-05" — renamed 2026-12-15; kept as a fallback) */
export const OP_MAIN_TITLES: Record<string, string> = { OP05: 'Awakening of the New Era' }

/** A tidy label for a set bubble: main sets "Romance Dawn · OP-01"; decks "ST-15 · Red Edward.Newgate" */
export function onePieceSetLabel(s: { code?: string | null; name: string }): string {
  const code = String(s.code ?? '')
  const dash = code.replace(/^([A-Z]+)(\d+)$/, '$1-$2')
  const looksLikeCode = /^[a-z]{2,3}-?\d+$/i.test(s.name.trim())
  const title = looksLikeCode ? OP_MAIN_TITLES[code] ?? s.name : s.name
  if (/^OP\d+$/.test(code)) return `${title} · ${dash}`
  if (/^(ST|EB|PRB|GC)\d+$/.test(code)) {
    // "St-22: Starter Deck 22 Ace & Newgate" → "Ace & Newgate"
    const clean = title.replace(/^st-?\d+:\s*(starter deck\s*\d+:?\s*)?/i, '').replace(/^starter deck\s*(ex|\d+):?\s*/i, '').trim() || title
    return `${dash} · ${clean}`
  }
  return title
}
