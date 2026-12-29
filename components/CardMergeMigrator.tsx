'use client'

import { useEffect, useRef } from 'react'
import { doc, getDoc, runTransaction, serverTimestamp } from 'firebase/firestore'
import { db } from '@/lib/firebase/config'
import { editCard, editSoldCard, soldCardsOf } from '@/lib/firebase/db'
import { loadCollections, setCollectionCards } from '@/lib/firebase/collections'
import { useAuth } from '@/components/auth/AuthProvider'
import { useStore } from '@/lib/store'
import { catalogKeyFor } from '@/lib/types'
import { copyFieldsFrom, loadMerges, remapBadges, resolveMerge, type KeptCard, type MergeMap } from '@/lib/cardMerges'
import type { BadgeDef } from '@/lib/badges'

// Moves everything of this person's that names a merged catalog card onto the card staff kept
// (lib/cardMerges.ts) — their own data, so their own app does it (no one else may write it):
//  - inventory copies (apiId, name, set, number, photo, rarity; condition, grade, quantity, what
//    they paid and notes stay — the price is the kept card's from the next price load). The Cardex,
//    badge progress, the shared Cardex friends see and the portfolio all read these, so they follow.
//  - sold records, Personalized Collections, and the badges of their own Creator Book.
// Inventory: every sign-in (it's in memory). The rest: once per new merge (localStorage keeps how
// many merges were done for this account), and again after a failure.
export function CardMergeMigrator() {
  const { user, dataLoading } = useAuth()
  const cards = useStore((s) => s.cards)
  const updateCard = useStore((s) => s.updateCard)
  const updateSoldCard = useStore((s) => s.updateSoldCard)
  const doneFor = useRef<string | null>(null)

  useEffect(() => {
    if (!user || dataLoading || doneFor.current === user.uid) return
    doneFor.current = user.uid
    const uid = user.uid
    void (async () => {
      try {
        const merges = await loadMerges(db)
        const total = Object.values(merges).reduce((n, m) => n + Object.keys(m ?? {}).length, 0)
        if (!total) return
        const kept = keptCards(merges)

        // Inventory
        for (const copy of cards) {
          if (!copy.apiId) continue
          const to = await kept.of(catalogKeyFor(copy.game, copy.language), copy.apiId)
          if (!to) continue
          const fields = copyFieldsFrom(to)
          await editCard(uid, copy.id, fields)
          updateCard(copy.id, fields)
        }

        const doneKey = `tcgh-merges-done-${uid}`
        if (localStorage.getItem(doneKey) === String(total)) return

        // Sold records — only those of merged cards are read
        const mergedIds = Array.from(new Set(Object.values(merges).flatMap((m) => Object.keys(m ?? {}))))
        for (const sold of await soldCardsOf(uid, mergedIds)) {
          if (!sold.apiId) continue
          const to = await kept.of(catalogKeyFor(sold.game, sold.language), sold.apiId)
          if (!to) continue
          const fields = copyFieldsFrom(to)
          await editSoldCard(uid, sold.id, fields)
          updateSoldCard(sold.id, fields)
        }

        // Personalized Collections (the Cardex's own lists)
        for (const col of await loadCollections(uid)) {
          let changed = false
          const seen = new Set<string>()
          const next = []
          for (const c of col.cards) {
            const to = await kept.of(col.game, c.id)
            const card = to
              ? { ...c, id: to.id, name: String(to.name ?? c.name), number: String(to.number ?? c.number), setName: String(to.setName ?? c.setName),
                  imageUrl: String(to.imageUrl ?? c.imageUrl), ...(to.rarity ? { rarity: String(to.rarity) } : {}) }
              : c
            if (to) changed = true
            const key = `${card.id}|${card.isFoil ? 1 : 0}`
            if (!seen.has(key)) { seen.add(key); next.push(card) } else changed = true
          }
          if (changed) await setCollectionCards(uid, col.id, JSON.parse(JSON.stringify(next)))
        }

        // Their own Creator Book's badges (a change on the latest copy — the Studio may be open)
        const bookRef = doc(db, 'creator_books', uid)
        const book = await getDoc(bookRef)
        const badges = (book.data()?.badges ?? []) as BadgeDef[]
        const ids = Array.from(new Set(badges.flatMap((b) => (b.slots ?? []).flatMap((s) => s.cardIds ?? []))))
        const map = new Map<string, KeptCard>()
        for (const id of ids) { const to = await kept.anywhere(id); if (to) map.set(id, to) }
        if (map.size) {
          try {
            await runTransaction(db, async (tx) => {
              const latest = await tx.get(bookRef)
              const { badges: next, slots } = remapBadges((latest.data()?.badges ?? []) as BadgeDef[], (id) => map.get(id) ?? null)
              if (slots) tx.update(bookRef, { badges: JSON.parse(JSON.stringify(next)), updatedAt: serverTimestamp() })
            })
          } catch (err) {
            // e.g. no longer a creator (firestore.rules) — their book can't be saved by anyone, so not retried
            console.warn('Updating your Creator Book after a card merge failed', err)
          }
        }

        localStorage.setItem(doneKey, String(total))
      } catch (err) {
        console.warn('Moving merged cards failed — tried again next time the app opens', err)
      }
    })()
  }, [user, dataLoading, cards, updateCard, updateSoldCard])

  return null
}

/** The kept card for a merged id, read once per card */
function keptCards(merges: MergeMap) {
  const cache = new Map<string, Promise<KeptCard | null>>()
  const of = (catalog: string, id: string): Promise<KeptCard | null> => {
    const to = resolveMerge(merges, catalog, id)
    if (!to) return Promise.resolve(null)
    const key = `${catalog}/${to}`
    if (!cache.has(key)) {
      cache.set(key, getDoc(doc(db, 'catalog', catalog, 'cards', to))
        .then((snap) => (snap.exists() ? { ...snap.data(), id: to } as KeptCard : null)))
    }
    return cache.get(key)!
  }
  /** A badge slot's id carries no game: the catalog that merged it */
  const anywhere = async (id: string) => {
    for (const catalog of Object.keys(merges)) if (merges[catalog]?.[id]) return of(catalog, id)
    return null
  }
  return { of, anywhere }
}
