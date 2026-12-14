// "New" cards (the Owner's call 2026-12-13): a card added in the last week. By time, not by who has
// seen it, so nothing is tracked per viewer. The one rule for every NEW tag (Cardex, Full Cardex,
// Havens — yours and friends') and the friends' "new cards" dot (FriendsProvider).
// Your own cards carry the full added timestamp (`createdAt`); a friend's shared copy carries only
// the day (toSharedCards). No date (very old cards) = never new.

export const NEW_CARD_DAYS = 7
const NEW_CARD_MS = NEW_CARD_DAYS * 86_400_000

/** A card added within the last week — `createdAt` an ISO time, a YYYY-MM-DD day, or ms. */
export function isNewCard(createdAt: string | number | undefined, now = Date.now()): boolean {
  const t = typeof createdAt === 'number' ? createdAt : Date.parse(createdAt ?? '')
  return Number.isFinite(t) && t > 0 && now - t < NEW_CARD_MS
}

/** Any of these copies is new */
export function anyNewCard(copies: { createdAt?: string }[] | undefined): boolean {
  return !!copies?.some((c) => isNewCard(c.createdAt))
}
