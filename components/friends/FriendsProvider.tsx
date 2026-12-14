'use client'

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { useAuth } from '@/components/auth/AuthProvider'
import { useStore } from '@/lib/store'
import { loadBadges, computeBadges, saveBadges, sameBadges, type SharedBadges } from '@/lib/firebase/badges'
import { useBadgeCatalog } from '@/lib/badgeCatalog'
import { useJoinedCreatorBooks, communityOfSet } from '@/lib/creatorShelf'
import { recordAchievement } from '@/lib/communities'
import {
  ensureProfile, getProfile, watchFriendships, otherUid, updateFriendCount, DEFAULT_PRIVACY, toPinDisplay, readSharedCardexRaw, writeSharedCardex, toSharedCards,
  updateNewestCard, watchHavenVisits, saveHavenVisit, NEW_CARD_DAYS,
  type Friendship, type Profile,
} from '@/lib/firebase/friends'
import { watchBlocked, blockUser, unblockUser } from '@/lib/firebase/blocks'

export type FriendsTab = 'friends' | 'requests' | 'add'

export interface FriendEntry {
  uid: string
  profile: Profile | null // null while loading
  friendship: Friendship
}

interface FriendsContextValue {
  me: Profile | null
  setMe: (p: Profile) => void
  friends: FriendEntry[]   // accepted, A–Z
  incoming: FriendEntry[]  // requests waiting on me, newest first
  outgoing: FriendEntry[]  // requests I sent, newest first
  byUid: Map<string, Friendship>
  isFriend: (uid: string) => boolean // an accepted friend — they see what you've set to Friends
  ready: boolean
  myBadges: SharedBadges | null  // your Haven Badges, kept in step with your collection
  // The Friends popup (FriendsDialog) — the quick list; /friends is the full page
  open: boolean
  tab: FriendsTab
  focusUid: string | null
  openFriends: (tab?: FriendsTab, focusUid?: string) => void
  closeFriends: () => void
  setTab: (t: FriendsTab) => void
  cacheProfile: (p: Profile) => void
  // People I've blocked (lib/firebase/blocks.ts) — they're left out of every list here
  blocked: Set<string>
  block: (uid: string, username: string) => Promise<void>
  unblock: (uid: string) => Promise<void>
  // "New cards" dot on a friend in your Friends lists: they've added cards (last 10 days) since you
  // last opened their Haven. Opening their Haven clears it (ProfilePage → markHavenVisited).
  hasNewCards: (uid: string) => boolean
  markHavenVisited: (uid: string) => void
}

const FriendsContext = createContext<FriendsContextValue | null>(null)

export function FriendsProvider({ children }: { children: React.ReactNode }) {
  const { user } = useAuth()
  const [me, setMe] = useState<Profile | null>(null)
  const [list, setList] = useState<Friendship[]>([])
  const [ready, setReady] = useState(false)
  const [profiles, setProfiles] = useState<Map<string, Profile>>(new Map())
  const requested = useRef(new Set<string>())
  const [open, setOpen] = useState(false)
  const [tab, setTab] = useState<FriendsTab>('friends')
  const [focusUid, setFocusUid] = useState<string | null>(null)
  const [blocked, setBlocked] = useState<Set<string>>(new Set())
  useEffect(() => {
    setBlocked(new Set())
    if (!user) return
    return watchBlocked(user.uid, (l) => setBlocked(new Set(l.map((b) => b.uid))))
  }, [user])

  useEffect(() => {
    setMe(null); setList([]); setReady(false); setProfiles(new Map()); requested.current = new Set()
    if (!user) { setOpen(false); return }
    let cancelled = false
    ensureProfile(user).then((p) => { if (!cancelled) setMe(p) }).catch((e) => console.error('Profile setup failed:', e))
    setListed(false)
    const stop = watchFriendships(user.uid, (l) => { if (!cancelled) { setList(l); setReady(true); setListed(true) } }, (e) => {
      console.error('Friends listener failed:', e)
      if (!cancelled) setReady(true)
    })
    return () => { cancelled = true; stop() }
  }, [user])

  // Your friend count on your profile (profiles/{uid}.friendCount), so people visiting it see how many friends
  // you have — never who. Written only from a real friends list (not a failed read) and only when it changed.
  const [listed, setListed] = useState(false)
  const friendTotal = list.filter((f) => f.status === 'accepted').length
  useEffect(() => {
    if (!user || !me || !listed || me.friendCount === friendTotal) return
    updateFriendCount(user.uid, friendTotal)
      .then(() => setMe((m) => (m ? { ...m, friendCount: friendTotal } : m)))
      .catch((e) => console.error('Saving your friend count failed:', e))
  }, [user, me, listed, friendTotal])

  // When you last opened each friend's Haven (users/{uid}/private/havenVisits), for the "new cards" dots
  const [visits, setVisits] = useState<Record<string, number>>({})
  useEffect(() => {
    setVisits({})
    if (!user) return
    return watchHavenVisits(user.uid, setVisits)
  }, [user])
  const markHavenVisited = useCallback((them: string) => {
    if (!user) return
    const at = Date.now()
    setVisits((v) => ({ ...v, [them]: at }))
    saveHavenVisit(user.uid, them, at).catch((e) => console.error('Saving your Haven visit failed:', e))
  }, [user])

  const cacheProfile = useCallback((p: Profile) => {
    requested.current.add(p.uid)
    setProfiles((prev) => (prev.get(p.uid) === p ? prev : new Map(prev).set(p.uid, p)))
  }, [])

  // Fetch each new person's profile once per session.
  useEffect(() => {
    if (!user) return
    for (const f of list) {
      const uid = otherUid(f, user.uid)
      if (requested.current.has(uid)) continue
      requested.current.add(uid)
      getProfile(uid).then((p) => {
        setProfiles((prev) => new Map(prev).set(uid, p ?? { uid, username: '', displayName: 'Collector', photoURL: '', bio: '', privacy: DEFAULT_PRIVACY, pinDisplay: toPinDisplay([]) }))
      }).catch(() => requested.current.delete(uid))
    }
  }, [list, user])

  // Keeps the shared copy of this user's Cardex (shared_cardex/{uid}) in step with their
  // inventory — always: set to Friends, their friends still read it (firestore.rules decides who). Waits for
  // the inventory to finish loading, skips writes when nothing changed, and debounces bursts of edits.
  const { dataLoading } = useAuth()
  const cards = useStore((s) => s.cards)
  const sharing = !!me
  const lastShared = useRef<string | null | undefined>(undefined)
  useEffect(() => { lastShared.current = undefined }, [user, sharing])
  useEffect(() => {
    if (!user || !sharing || dataLoading) return
    let cancelled = false
    const t = setTimeout(async () => {
      try {
        // Most valuable first, so a profile's showcase opens on their best cards (order only — no prices).
        const json = JSON.stringify(toSharedCards([...cards].sort((x, y) => (y.currentPrice ?? 0) - (x.currentPrice ?? 0))))
        if (lastShared.current === undefined) lastShared.current = await readSharedCardexRaw(user.uid)
        if (cancelled || json === lastShared.current) return
        await writeSharedCardex(user.uid, json)
        lastShared.current = json
      } catch (e) {
        console.error('Sharing your Cardex failed:', e)
      }
    }, 1500)
    return () => { cancelled = true; clearTimeout(t) }
  }, [user, sharing, cards, dataLoading])

  // Your newest card's added time on your profile (profiles/{uid}.newestCard) — your friends' "new
  // cards" dot reads it. Written only once the inventory has loaded, and only when it changed.
  const newestCard = useMemo(() => cards.reduce((m, c) => Math.max(m, Date.parse(c.createdAt ?? '') || 0), 0), [cards])
  useEffect(() => {
    if (!user || !me || dataLoading || !newestCard || me.newestCard === newestCard) return
    updateNewestCard(user.uid, newestCard)
      .then(() => setMe((m) => (m ? { ...m, newestCard } : m)))
      .catch((e) => console.error('Saving your newest card failed:', e))
  }, [user, me, dataLoading, newestCard])

  // Haven Badges (lib/badges.ts): recomputed whenever the collection changes; anything newly earned
  // is saved to shared_badges/{uid} (earned badges are kept for good). Skips writes when unchanged.
  const meRef = useRef(me)
  meRef.current = me
  const { catalog: havenCatalog, loaded: badgeCatalogLoaded } = useBadgeCatalog()
  // …plus the published badges of every community you've joined: joining makes them yours to earn
  // (lib/creatorShelf.ts). Leaving keeps what you earned.
  const { catalog: joinedBooks, ready: joinedReady } = useJoinedCreatorBooks(user?.uid)
  const badgeCatalog = useMemo(() => ({ sets: [...havenCatalog.sets, ...joinedBooks.sets], badges: [...havenCatalog.badges, ...joinedBooks.badges] }), [havenCatalog, joinedBooks])
  const [myBadges, setMyBadgesState] = useState<SharedBadges | null>(null)
  const savedBadges = useRef<SharedBadges | null>(null)
  // The last badges are kept on this device, so the pin books (and their progress) show at once
  // on the next visit instead of waiting for the collection and a Firestore read.
  const badgesKey = user ? `tcghaven-my-badges-${user.uid}` : null
  // The badges showing, tagged with whose they are: state set a moment ago isn't readable yet, and
  // right after switching accounts the old account's badges must not seed the new one's
  const shown = useRef<{ key: string | null; badges: SharedBadges | null }>({ key: null, badges: null })
  const setMyBadges = useCallback((b: SharedBadges) => {
    // Unchanged (most recomputes — a price change, the second pass): keep the same object, so the
    // context and its 16 consumers don't re-render and localStorage isn't rewritten for nothing
    const cur = shown.current
    if (cur.key === badgesKey && cur.badges && sameBadges(cur.badges, b)) return
    shown.current = { key: badgesKey, badges: b }
    setMyBadgesState(b)
    try { if (badgesKey) localStorage.setItem(badgesKey, JSON.stringify(b)) } catch { /* full or blocked — fine */ }
  }, [badgesKey])
  useEffect(() => {
    savedBadges.current = null
    let stored: SharedBadges | null = null
    try { stored = badgesKey ? JSON.parse(localStorage.getItem(badgesKey) ?? 'null') : null } catch { /* corrupt — recomputed below */ }
    if (!(stored?.earned && stored?.progress)) stored = null
    shown.current = { key: badgesKey, badges: stored }
    setMyBadgesState(stored)
  }, [badgesKey])
  useEffect(() => {
    if (!user || dataLoading || !badgeCatalogLoaded || !joinedReady) return
    let cancelled = false
    // Progress straight from the collection, now (badges earned before join it once loaded)
    setMyBadges(computeBadges(cards, savedBadges.current ?? { earned: (shown.current.key === badgesKey && shown.current.badges?.earned) || {}, progress: {} }, badgeCatalog))
    const t = setTimeout(async () => {
      try {
        if (!savedBadges.current) {
          const prev = await loadBadges(user.uid)
          savedBadges.current = prev === 'private' ? { earned: {}, progress: {} } : prev
        }
        const next = computeBadges(cards, savedBadges.current, badgeCatalog)
        if (cancelled) return
        setMyBadges(next)
        if (!sameBadges(next, savedBadges.current)) {
          const before = savedBadges.current.earned
          await saveBadges(user.uid, next)
          savedBadges.current = next
          // A creator's badge just earned: onto that community's Achievement Badge Board — unless you
          // keep your badges private (profile privacy)
          if (meRef.current?.privacy.badges !== false) {
            for (const id of Object.keys(next.earned)) {
              if (before[id]) continue
              const def = joinedBooks.badges.find((b) => b.id === id)
              const community = def && communityOfSet(def.set)
              if (community) recordAchievement(community, user.uid, id).catch((e) => console.error('Recording the achievement failed:', e))
            }
          }
        }
      } catch (e) {
        console.error('Updating your badges failed:', e)
      }
    }, 800)
    return () => { cancelled = true; clearTimeout(t) }
  }, [user, cards, dataLoading, badgeCatalog, badgeCatalogLoaded, joinedReady, joinedBooks, setMyBadges, badgesKey])

  const all = list
  const value = useMemo<FriendsContextValue>(() => {
    const uid = user?.uid ?? ''
    const entry = (f: Friendship): FriendEntry => ({ uid: otherUid(f, uid), profile: profiles.get(otherUid(f, uid)) ?? null, friendship: f })
    const newest = (a: FriendEntry, b: FriendEntry) => b.friendship.createdAt - a.friendship.createdAt
    const name = (e: FriendEntry) => (e.profile?.displayName ?? '').toLowerCase()
    const list = all.filter((f) => !blocked.has(otherUid(f, uid)))
    return {
      me, setMe,
      friends: list.filter((f) => f.status === 'accepted').map(entry).sort((a, b) => name(a).localeCompare(name(b))),
      incoming: list.filter((f) => f.status === 'pending' && f.addressee === uid).map(entry).sort(newest),
      outgoing: list.filter((f) => f.status === 'pending' && f.requester === uid).map(entry).sort(newest),
      byUid: new Map(list.map((f) => [otherUid(f, uid), f])),
      isFriend: (other: string) => list.some((f) => f.status === 'accepted' && otherUid(f, uid) === other),
      ready,
      myBadges,
      open, tab, focusUid,
      openFriends: (t, focus) => { if (t) setTab(t); setFocusUid(focus ?? null); setOpen(true) },
      closeFriends: () => setOpen(false),
      setTab,
      cacheProfile,
      blocked,
      block: async (them, username) => { if (uid) await blockUser(uid, them, username) },
      unblock: async (them) => { if (uid) await unblockUser(uid, them) },
      hasNewCards: (them) => {
        const at = profiles.get(them)?.newestCard ?? 0
        return at > 0 && Date.now() - at < NEW_CARD_DAYS * 86_400_000 && at > (visits[them] ?? 0)
      },
      markHavenVisited,
    }
  }, [user, me, all, blocked, profiles, ready, myBadges, open, tab, focusUid, cacheProfile, visits, markHavenVisited])

  return <FriendsContext.Provider value={value}>{children}</FriendsContext.Provider>
}

export function useFriends() {
  const ctx = useContext(FriendsContext)
  if (!ctx) throw new Error('useFriends must be used inside FriendsProvider')
  return ctx
}
