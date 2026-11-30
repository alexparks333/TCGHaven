'use client'

import { useEffect, useState } from 'react'
import { doc, onSnapshot, runTransaction, serverTimestamp, type Firestore } from 'firebase/firestore'
import { db } from './firebase/config'
import { GALLERY_SCENES, mergeScenes, type GalleryScene } from './galleryScenes'
import { rebaseList } from './rebase'

// The Pin Museum's scene list, live: gallery_scenes/main = { scenes }, edited in the staff portal
// (/admin/locations — components/admin/LocationsAdmin.tsx). Until it's first saved, the built-in list
// (lib/galleryScenes.ts). One small doc, one shared listener for the whole page.

let current: GalleryScene[] = GALLERY_SCENES
let loaded = false
let unsubscribe: (() => void) | null = null
const listeners = new Set<(s: GalleryScene[]) => void>()

function start(firestore: Firestore) {
  if (unsubscribe) return
  unsubscribe = onSnapshot(doc(firestore, 'gallery_scenes', 'main'), (snap) => {
    current = mergeScenes(snap.data()?.scenes as GalleryScene[] | undefined)
    loaded = true
    listeners.forEach((l) => l(current))
  }, (err) => console.error('Gallery scenes listener failed:', err))
}

/** Every scene (drafts too — the picker hides them from collectors). Pass the staff portal's Firestore there. */
export function useGalleryScenes(firestore: Firestore = db): { scenes: GalleryScene[]; loaded: boolean } {
  const [state, setState] = useState({ scenes: current, loaded })
  useEffect(() => {
    start(firestore)
    const l = (s: GalleryScene[]) => setState({ scenes: s, loaded: true })
    listeners.add(l)
    if (loaded) setState({ scenes: current, loaded: true })
    return () => { listeners.delete(l) }
  }, [firestore])
  return state
}

/** Staff portal: save an edit. Only what changed from `base` to `next` (scenes added, changed, deleted or
 *  reordered) is replayed onto the latest saved list, in a transaction — another person's save in between
 *  is never undone (rule 33). */
export async function saveGalleryScenes(firestore: Firestore, base: GalleryScene[], next: GalleryScene[]): Promise<void> {
  const ref = doc(firestore, 'gallery_scenes', 'main')
  await runTransaction(firestore, async (tx) => {
    const snap = await tx.get(ref)
    const latest = snap.exists() ? mergeScenes(snap.data()?.scenes as GalleryScene[] | undefined) : base
    const merged = rebaseList(base, next, latest, (s) => s.id)
    tx.set(ref, { scenes: JSON.parse(JSON.stringify(merged)), updatedAt: serverTimestamp() })
  })
}
