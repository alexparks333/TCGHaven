'use client'

import { useEffect } from 'react'
import { useStore } from './store'
import { loadSoldCards } from './firebase/db'

// Sold cards are read on first need, not on every app open (2026-11-30 perf pass — the whole
// collection was downloaded each time, unlike the inventory with its saved copy). Needed by the Sold
// page, Portfolio's "include sold", and the delete-account summary; the usage summary only counts them
// (countSoldCards). A card sold before they've loaded goes in at once (addSoldCard) and is kept when
// the list arrives.

let loading: { uid: string; p: Promise<void>; done: boolean } | null = null

export function ensureSoldCards(uid: string): Promise<void> {
  if (useStore.getState().soldLoaded) return Promise.resolve()
  if (loading && loading.uid === uid && !loading.done) return loading.p
  const entry: { uid: string; p: Promise<void>; done: boolean } = { uid, done: false, p: Promise.resolve() }
  entry.p = loadSoldCards(uid)
    .then((list) => {
      if (loading !== entry) return // signed out / another account meanwhile
      const fetched = new Set(list.map((c) => c.id))
      const soldMeanwhile = useStore.getState().soldCards.filter((c) => !fetched.has(c.id))
      useStore.getState().loadUserSoldCards([...soldMeanwhile, ...list])
    })
    .catch((err) => {
      console.error('Failed to load sold cards:', err)
      // as before (the sign-in load fell back to none): carry on with what's here rather than spin forever
      if (loading === entry) useStore.getState().loadUserSoldCards(useStore.getState().soldCards)
    })
    .finally(() => { entry.done = true })
  loading = entry
  return entry.p
}

/** Loads your sold cards (once) while `when`; returns whether they're in */
export function useSoldCards(uid: string | undefined | null, when = true): boolean {
  useEffect(() => { if (uid && when) void ensureSoldCards(uid) }, [uid, when])
  return useStore((s) => s.soldLoaded)
}
