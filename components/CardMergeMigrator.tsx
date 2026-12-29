'use client'

import { useEffect, useRef } from 'react'
import { doc, getDoc } from 'firebase/firestore'
import { db } from '@/lib/firebase/config'
import { editCard } from '@/lib/firebase/db'
import { useAuth } from '@/components/auth/AuthProvider'
import { useStore } from '@/lib/store'
import { catalogKeyFor } from '@/lib/types'
import { copyFieldsFrom, loadMerges, resolveMerge } from '@/lib/cardMerges'

// Moves this collector's copies of a merged catalog card onto the card staff kept (lib/cardMerges.ts)
// — their own collection, so their own app does it (no one else may write it). Once per sign-in,
// after their cards load; quiet when nothing was merged. Their condition, grade, quantity, what they
// paid and notes stay; the price is the kept card's from the next price load.
export function CardMergeMigrator() {
  const { user, dataLoading } = useAuth()
  const cards = useStore((s) => s.cards)
  const updateCard = useStore((s) => s.updateCard)
  const doneFor = useRef<string | null>(null)

  useEffect(() => {
    if (!user || dataLoading || !cards.length || doneFor.current === user.uid) return
    doneFor.current = user.uid
    void (async () => {
      try {
        const merges = await loadMerges(db)
        if (!Object.keys(merges).length) return
        const kept = new Map<string, Record<string, unknown> & { id: string }>() // `${catalog}/${id}` → kept card
        for (const copy of cards) {
          if (!copy.apiId) continue
          const catalog = catalogKeyFor(copy.game, copy.language)
          const to = resolveMerge(merges, catalog, copy.apiId)
          if (!to) continue
          const key = `${catalog}/${to}`
          if (!kept.has(key)) {
            const snap = await getDoc(doc(db, 'catalog', catalog, 'cards', to))
            if (!snap.exists()) continue
            kept.set(key, { ...snap.data(), id: to })
          }
          const fields = copyFieldsFrom(kept.get(key)!)
          await editCard(user.uid, copy.id, fields)
          updateCard(copy.id, fields)
        }
      } catch (err) {
        console.warn('Moving merged cards failed — tried again next time the app opens', err)
        doneFor.current = null
      }
    })()
  }, [user, dataLoading, cards, updateCard])

  return null
}
