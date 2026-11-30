'use client'

// Dev server only: the Dev panel's "Preview badge progress" (lib/devBadges.ts) laid over YOUR OWN
// badges — every badge as if that % of it were collected. Used by the pin books, the Pin Museum
// and the banner pins, so at 100% every pin can be placed and seen while testing (2026-11-30).
// Nothing is written: your real progress in Firestore is untouched, and a pin placed this way
// shows to visitors only once it's really earned.
import { useEffect, useMemo, useState } from 'react'
import { useBadgeCatalog } from './badgeCatalog'
import type { SharedBadges } from './firebase/badges'
import { DEV_ALL_BADGES_EVENT, readDevBadgePct } from './devBadges'

export function useDevBadgePct(): number | null {
  const [pct, setPct] = useState<number | null>(null)
  useEffect(() => {
    if (process.env.NODE_ENV !== 'development') return
    const read = () => setPct(readDevBadgePct())
    read()
    window.addEventListener(DEV_ALL_BADGES_EVENT, read)
    return () => window.removeEventListener(DEV_ALL_BADGES_EVENT, read)
  }, [])
  return pct
}

/** `real` as it is — or, on the dev server with the preview on and `isMe`, every badge at the preview % */
export function useDevBadges<T extends SharedBadges | null>(real: T, isMe: boolean): T {
  const pct = useDevBadgePct()
  const { catalog } = useBadgeCatalog()
  return useMemo(() => {
    if (pct === null || !isMe) return real
    return {
      ...(real ?? {}),
      earned: Object.fromEntries(catalog.badges.filter(() => pct >= 100).map((b) => [b.id, real?.earned[b.id] ?? Date.now()])),
      progress: Object.fromEntries(catalog.badges.map((b) => [b.id, [Math.round((pct / 100) * b.slots.length), b.slots.length] as [number, number]])),
    } as T
  }, [pct, isMe, real, catalog.badges])
}
