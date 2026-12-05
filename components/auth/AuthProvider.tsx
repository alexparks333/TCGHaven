'use client'

import { createContext, useContext, useEffect, useMemo, useState } from 'react'
import {
  User,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signInWithPopup,
  signInWithCredential,
  GoogleAuthProvider,
  OAuthProvider,
  type UserCredential,
  signOut as firebaseSignOut,
  updateProfile,
  getAdditionalUserInfo,
} from 'firebase/auth'
import { doc, getDoc } from 'firebase/firestore'
import { auth, db, googleProvider, appleProvider } from '@/lib/firebase/config'
import { inApp, nativeGoogleIdToken, nativeAppleCredential } from '@/lib/nativeApp'
import { loadCards, loadCardChanges } from '@/lib/firebase/db'
import { readInventoryCache, writeInventoryCache, clearInventoryCache, INVENTORY_FULL_SYNC_EVERY_MS } from '@/lib/inventoryCache'
import type { Card } from '@/lib/types'
import { loadTrackedGames } from '@/lib/firebase/preferences'
import { wantDisplayName } from '@/lib/firebase/friends'
import { startPreferencesSync } from '@/lib/preferencesSync'
import { useStore, DEFAULT_TRACKED_GAMES } from '@/lib/store'

interface AuthContextValue {
  user: User | null
  loading: boolean
  dataLoading: boolean
  // Real progress of the post-sign-in data load: which of the parallel Firestore reads are
  // still outstanding. Drives the loading bar in AuthGuard's LogoLoader.
  dataProgress: DataLoadProgress
  signIn: (email: string, password: string) => Promise<void>
  signUp: (email: string, password: string, displayName: string) => Promise<void>
  signInWithGoogle: () => Promise<void>
  /** `name`: the display name typed on the sign-up page, for a new account Apple gives no name for */
  signInWithApple: (name?: string) => Promise<void>
  signOut: () => Promise<void>
}

export interface DataLoadProgress {
  done: number
  total: number
  pending: string[] // human labels of the reads still in flight, in load order
}

// Price history isn't loaded per user anymore — it's shared and served by /api/price-history.
// Sold cards aren't here: they load on first need (lib/soldCards.ts, 2026-11-30)
const DATA_STEPS = ['your cards', 'your games'] as const

// The user's inventory: this device's saved copy plus only what changed since it was saved
// (lib/inventoryCache.ts + loadCardChanges), or a full read when there's no usable copy (new
// device, cleared browser, or the weekly safety refresh). If the change check fails (e.g. a
// flaky connection) the saved copy is shown rather than an empty inventory.
async function loadInventory(uid: string): Promise<{ cards: Card[]; cursor: number; fullSyncAt: number }> {
  const cached = await readInventoryCache(uid)
  if (cached && Date.now() - cached.fullSyncAt < INVENTORY_FULL_SYNC_EVERY_MS) {
    try {
      const { changed, deletedIds, cursor } = await loadCardChanges(uid, cached.cursor)
      const byId = new Map(cached.cards.map((c) => [c.id, c]))
      deletedIds.forEach((id) => byId.delete(id))
      changed.forEach((c) => byId.set(c.id, c))
      const cards = Array.from(byId.values())
      if (changed.length > 0 || deletedIds.length > 0) {
        await writeInventoryCache(uid, { cards, cursor, fullSyncAt: cached.fullSyncAt })
      }
      return { cards, cursor, fullSyncAt: cached.fullSyncAt }
    } catch (err) {
      console.error('Checking for inventory changes failed — showing this device\'s saved copy:', err)
      return { cards: cached.cards, cursor: cached.cursor, fullSyncAt: cached.fullSyncAt }
    }
  }
  const { cards, cursor } = await loadCards(uid)
  const fullSyncAt = Date.now()
  await writeInventoryCache(uid, { cards, cursor, fullSyncAt })
  return { cards, cursor, fullSyncAt }
}

// Rewrites the device's saved inventory (debounced) whenever the in-memory cards change. The
// cursor is left as-is: local writes are server-timestamped and simply come back as harmless
// no-op "changes" on the next open.
function startInventoryCacheSync(uid: string, cursor: number, fullSyncAt: number): () => void {
  let timer: ReturnType<typeof setTimeout> | null = null
  const unsub = useStore.subscribe((state, prev) => {
    if (state.cards === prev.cards) return
    if (timer) clearTimeout(timer)
    timer = setTimeout(() => { writeInventoryCache(uid, { cards: useStore.getState().cards, cursor, fullSyncAt }) }, 1000)
  })
  return () => { if (timer) clearTimeout(timer); unsub() }
}

const AuthContext = createContext<AuthContextValue | null>(null)

// The sign-in actions use nothing from the provider's state, so they live out here and never change
const signIn = async (email: string, password: string) => {
  const { user: signedIn } = await signInWithEmailAndPassword(auth, email, password)
  // Employee logins made on the staff portal's Team page are staff-only — they have no
  // collection, so don't let one into the collector app. A staff member who is also a collector
  // (a profile of their own — the Owner's personal account, 2026-11-21) is both, like the Owner.
  const staff = await getDoc(doc(db, 'staff', signedIn.uid)).catch(() => null)
  const collector = staff?.exists() ? (await getDoc(doc(db, 'profiles', signedIn.uid)).catch(() => null))?.exists() : false
  if (staff?.exists() && staff.data().role === 'staff' && !collector) {
    await firebaseSignOut(auth)
    throw new Error('This is a staff login. Sign in at tcghaven.org/admin instead.')
  }
}

const signUp = async (email: string, password: string, displayName: string) => {
  // Remembered first: the profile is made the moment the account exists, before updateProfile() below
  wantDisplayName(displayName)
  const cred = await createUserWithEmailAndPassword(auth, email, password).catch((e) => { wantDisplayName(''); throw e })
  await updateProfile(cred.user, { displayName })
}

const signInWithGoogle = async () => {
  // In the iPhone app Google's web popup is blocked — its native sheet gives the token instead
  if (inApp()) {
    const idToken = await nativeGoogleIdToken()
    // closed the sheet: the same error as closing Google's web popup, which the pages already handle
    if (!idToken) throw Object.assign(new Error('Google sign-in was closed.'), { code: 'auth/popup-closed-by-user' })
    await signInWithCredential(auth, GoogleAuthProvider.credential(idToken))
  } else {
    await signInWithPopup(auth, googleProvider)
  }
}

// Sign-up is open to everyone (2026-12-04 — the invite code is gone)

// Sign in with Apple (App Store guideline 4.8: an app offering Google sign-in must offer it too).
// The app uses Apple's own sheet; the website Apple's pop-up. Someone may choose "Hide My Email" —
// their address is then a private relay (…@privaterelay.appleid.com) that forwards to them.
const signInWithApple = async (name?: string) => {
  let result: UserCredential
  let appleName: string | null = null
  if (inApp()) {
    const apple = await nativeAppleCredential()
    if (!apple) throw Object.assign(new Error('Apple sign-in was closed.'), { code: 'auth/popup-closed-by-user' })
    appleName = apple.displayName
    // A new account's profile is made the moment it signs in, before updateProfile() below — hand it the name
    if (appleName || name) wantDisplayName(appleName || name || '')
    result = await signInWithCredential(auth, new OAuthProvider('apple.com').credential({ idToken: apple.idToken, rawNonce: apple.rawNonce }))
  } else {
    if (name) wantDisplayName(name)
    result = await signInWithPopup(auth, appleProvider)
  }
  const isNewUser = getAdditionalUserInfo(result)?.isNewUser ?? false
  // Apple shares the name only on the first sign-in, and never through Firebase's account — keep it
  const displayName = (appleName || name || '').trim()
  if (isNewUser && displayName && !result.user.displayName) await updateProfile(result.user, { displayName }).catch(() => {})
}

const signOut = async () => {
  // This phone stops getting the account's push notifications (no-op in a browser)
  if (auth.currentUser) await import('@/lib/push').then((m) => m.forgetThisDevice(auth.currentUser!.uid)).catch(() => {})
  await firebaseSignOut(auth)
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null)
  const [loading, setLoading] = useState(true)
  const [dataLoading, setDataLoading] = useState(false)
  const [dataProgress, setDataProgress] = useState<DataLoadProgress>({ done: 0, total: DATA_STEPS.length, pending: [...DATA_STEPS] })
  // The store's actions never change — read them once, rather than subscribing this provider (and so
  // every useAuth() consumer) to every store change (2026-11-30 perf pass)
  const { loadUserCards, clearUserData, applyAccountTrackedGames } = useStore.getState()

  useEffect(() => {
    // Tracks the uid the current in-flight load belongs to, so a load that
    // resolves after sign-out (or a user switch) can't repopulate the store
    let activeUid: string | null = null
    let stopCacheSync: (() => void) | null = null
    let stopPrefsSync: (() => void) | null = null

    const unsub = onAuthStateChanged(auth, (firebaseUser) => {
      if (firebaseUser) {
        activeUid = firebaseUser.uid
        // Filters follow the account across devices, live (lib/preferencesSync.ts).
        stopPrefsSync?.()
        stopPrefsSync = startPreferencesSync(firebaseUser.uid)
        setUser(firebaseUser)
        setLoading(false)
        setDataLoading(true)
        setDataProgress({ done: 0, total: DATA_STEPS.length, pending: [...DATA_STEPS] })
        // Marks one read finished (success or failure) — the bar only ever moves when a read
        // actually completes, never on a timer.
        const track = <T,>(step: typeof DATA_STEPS[number], p: Promise<T>): Promise<T> =>
          p.finally(() => {
            if (activeUid !== firebaseUser.uid) return
            setDataProgress((prev) => {
              const pending = prev.pending.filter((s) => s !== step)
              return { done: DATA_STEPS.length - pending.length, total: DATA_STEPS.length, pending }
            })
          })

        // Each read is isolated with its own .catch so one failing Firestore read (e.g. a
        // transient permission/network blip on just sold cards) can't blank out the others —
        // this used to be a single Promise.all with no per-call fallback, so any one rejection
        // meant loadUserCards never ran at all, landing the user on a fully empty
        // Inventory/Portfolio with only a console.error to explain it (easy to mistake for real
        // data loss).
        Promise.all([
          track('your cards', loadInventory(firebaseUser.uid).catch((err) => { console.error('Failed to load cards:', err); return null })),
          // undefined (read failed) leaves whatever the store already has alone, rather than
          // snapping a multi-game user back to the Riftbound-only default over a network blip.
          track('your games', loadTrackedGames(firebaseUser.uid).catch((err) => { console.error('Failed to load tracked games:', err); return undefined })),
        ]).then(([inventory, trackedGames]) => {
          if (activeUid !== firebaseUser.uid) return // signed out mid-load
          if (trackedGames !== undefined) applyAccountTrackedGames(trackedGames ?? DEFAULT_TRACKED_GAMES)
          loadUserCards(inventory?.cards ?? [])
          // Keep this device's saved copy in step with every later change (add/edit/sell/delete)
          // so the next open only has to ask Firestore for changes made elsewhere.
          stopCacheSync?.()
          stopCacheSync = inventory ? startInventoryCacheSync(firebaseUser.uid, inventory.cursor, inventory.fullSyncAt) : null
          setDataLoading(false)
        }).catch((err) => {
          // Only reachable now for something outside the reads above (e.g. a synchronous
          // throw in one of the store setters) — each read's own rejection is already handled.
          console.error('Failed to load collection from Firestore:', err)
          if (activeUid === firebaseUser.uid) setDataLoading(false)
        })
      } else {
        activeUid = null
        stopCacheSync?.()
        stopCacheSync = null
        stopPrefsSync?.()
        stopPrefsSync = null
        clearInventoryCache()
        setUser(null)
        clearUserData()
        setLoading(false)
        setDataLoading(false)
      }
    })
    return unsub
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // One value per change of the four states — the actions are module functions (never change)
  const value = useMemo<AuthContextValue>(
    () => ({ user, loading, dataLoading, dataProgress, signIn, signUp, signInWithGoogle, signInWithApple, signOut }),
    [user, loading, dataLoading, dataProgress],
  )

  return (
    <AuthContext.Provider value={value}>
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider')
  return ctx
}
