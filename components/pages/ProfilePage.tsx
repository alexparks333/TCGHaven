'use client'

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import {
  BookOpen, Lock, Award, Pencil, Check, Loader2, UserPlus, UserMinus, Clock, ChevronRight, Users,
  LayoutGrid, Sparkles, Settings, X, Crown,
} from 'lucide-react'
import { LogoLoader } from '@/components/LogoLoader'
import { cn, RARITY_LABELS_BY_GAME, zoomGlowColor } from '@/lib/utils'
import { useScrollLock } from '@/lib/useScrollLock'
import CardexPage, { CardZoomOverlay, RARITY_COLORS, bestSlab, SlabTileOverlay, type ZoomCardData, type SlabInfo } from './CardexPage'
import { AuthGuard } from '@/components/auth/AuthGuard'
import { fetchCardPrice, fetchCardPrices } from '@/components/PriceAutoUpdater'
import { gradedLabel } from '@/components/GradedPriceTag'
import type { GradedSource } from '@/lib/api/gradedPrices'
import { useAuth } from '@/components/auth/AuthProvider'
import { useStore } from '@/lib/store'
import { useFriends } from '@/components/friends/FriendsProvider'
import { getCommunity, useMyCommunities } from '@/lib/communities'
import { useCommunity, type Community } from '@/lib/creatorBooks'
import { Avatar } from '@/components/friends/Avatar'
import { SettingsDialog } from '@/components/friends/SettingsDialog'
import { ProfileMoreMenu, BlockedNotice } from '@/components/friends/ReportBlock'
import { PeopleListDialog } from '@/components/friends/PeopleListDialog'
import { useAccountRole, getAccountRole, REGULAR, titleColor, titleLabel, hasPremium, type AccountRoleRecord } from '@/lib/accountRoles'
import { usePremiumAccess } from '@/components/premium/PremiumProvider'
import { shownTitle, usePaidPremium } from '@/components/premium/TitleTag'
import { BadgeLibrary } from '@/components/badges/BadgeLibrary'
import { BadgeShowcase } from '@/components/badges/BadgeShowcase'
import { loadBadges, type SharedBadges } from '@/lib/firebase/badges'
import { ExtraBooksProvider } from '@/lib/badgeCatalog'
import { isComingSoon } from '@/lib/comingSoon'
import { ComingSoon, SoonTag } from '@/components/ComingSoon'
import { useJoinedCreatorBooks } from '@/lib/creatorShelf'
import { GAME_COLORS, GAME_LABELS, type Card, type Game } from '@/lib/types'
import { conditionFactor } from '@/lib/pricing'
import {
  getProfile, resolveUsername, profilePath, updateProfileDetails, loadFriendCardex, sendFriendRequest, acceptFriendRequest, removeFriendship,
  BIO_MAX, type Profile, type Friendship,
} from '@/lib/firebase/friends'
import { cardImage } from '@/lib/cardImage'
import { EDITION_LABELS, FINISH_LABELS } from '@/scripts/lib/pokemon-variants.mjs'
import { CardName } from '@/components/CardName'

// /profile — your profile, the page your friends see. You curate it: a short bio and what friends
// may look at (Cardex, Badges). The Portfolio is never shown to anyone else.
// /profile/{uid} — someone else's profile, showing only what they share.
// /u/{username} — the same, by @username.
export default function ProfilePage({ uid, username }: { uid?: string; username?: string }) {
  return (
    <AuthGuard>
      {username ? <ByUsername username={username} /> : <ProfileBody uid={uid} />}
    </AuthGuard>
  )
}

function ByUsername({ username }: { username: string }) {
  const [uid, setUid] = useState<string | null | undefined>(undefined)
  useEffect(() => {
    let live = true
    setUid(undefined)
    resolveUsername(username).then((u) => { if (live) setUid(u) }).catch(() => { if (live) setUid(null) })
    return () => { live = false }
  }, [username])
  if (uid === undefined) return <LogoLoader label="Loading profile…" />
  if (uid === null) return <NotFound />
  return <ProfileBody uid={uid} viaUsername={username} />
}

function NotFound() {
  return (
    <div className="card-glass max-w-md mx-auto text-center py-14 px-6 mt-10">
      <div className="text-lg font-bold text-ink">Profile not found</div>
      <p className="text-sm text-slate-500 mt-1">No one on TCGHaven has that username.</p>
      <Link href="/friends" className="btn-secondary w-fit mx-auto mt-5">Back to Friends</Link>
    </div>
  )
}

function ProfileBody({ uid, viaUsername }: { uid?: string; viaUsername?: string }) {
  const { user } = useAuth()
  const { me, setMe, byUid, blocked, markHavenVisited, cacheProfile } = useFriends()
  const isMe = !uid || uid === user?.uid
  const [other, setOther] = useState<Profile | null | undefined>(undefined)

  useEffect(() => {
    if (isMe || !uid) return
    let live = true
    setOther(undefined)
    // A banned account's profile is hidden from everyone else (lib/accountRoles.ts)
    Promise.all([getProfile(uid), getAccountRole(uid)])
      .then(([p, r]) => { if (live) setOther(r.banned ? null : p) })
      .catch(() => { if (live) setOther(null) })
    return () => { live = false }
  }, [uid, isMe])

  const profile = isMe ? me : other

  // Opening a friend's Haven clears their "new cards" dot in your Friends lists (FriendsProvider) —
  // just opening it, whether or not you look at the cards. Their fresh profile goes into the
  // Friends lists too, so the dot reads their latest newest card.
  const visitedFriend = !isMe && other && byUid.get(other.uid)?.status === 'accepted' ? other : null
  useEffect(() => {
    if (!visitedFriend) return
    cacheProfile(visitedFriend)
    markHavenVisited(visitedFriend.uid)
  }, [visitedFriend, cacheProfile, markHavenVisited])

  // Opened by a username they've since changed: show their current one in the address bar.
  useEffect(() => {
    if (!viaUsername || !profile?.username || profile.username === viaUsername.toLowerCase()) return
    window.history.replaceState(window.history.state, '', profilePath(profile.uid, profile.username))
  }, [viaUsername, profile?.username, profile?.uid])

  if (profile === undefined || (isMe && !profile)) {
    return <LogoLoader label="Loading profile…" />
  }
  if (!profile) return <NotFound />

  const friendship = isMe ? undefined : byUid.get(profile.uid)
  const isFriend = friendship?.status === 'accepted'
  // Someone you've blocked: a notice (unblock / report) instead of their Haven
  if (!isMe && blocked.has(profile.uid)) {
    return <BlockedNotice target={{ uid: profile.uid, username: profile.username, displayName: profile.displayName }} />
  }

  return (
    <ProfileBooks uid={profile.uid}>
      <div className="flex flex-col gap-6 max-w-5xl mx-auto">
        <ProfileHeader profile={profile} isMe={isMe} onSaved={setMe} friendship={friendship} />
        <Showcase profile={profile} isMe={isMe} isFriend={isFriend} onSaved={setMe} />
      </div>
    </ProfileBooks>
  )
}

// The books of the communities THIS PROFILE'S OWNER has joined (yours on your profile, Brad's on
// Brad's) — added to the badge catalog everything on the profile reads: the Community Badges shelf,
// their earned community badges, the Pin Display. Without it a profile only
// knew TCG Haven's own books: Brad joined a community and earned its badge, but his profile showed
// "Community Badges 0" and couldn't show the badge (2026-11-19). The Badges page does the same for you.
function ProfileBooks({ uid, children }: { uid: string; children: React.ReactNode }) {
  const { catalog } = useJoinedCreatorBooks(uid)
  return <ExtraBooksProvider books={catalog}>{children}</ExtraBooksProvider>
}

// ── Header ──────────────────────────────────────────────────────────────────────────────────

/** The banner's artwork — today the engraved sparkles; one day the collector's own header art. Drawn in the
 *  banner and again inside the photo's ring (lined up), so the ring always shows the same art. */
function BannerArt() {
  return <>
    <Sparkles aria-hidden size={150} strokeWidth={1.25} className="absolute -left-6 -bottom-12 text-[#4a321f]/[0.07] rotate-12" />
    <Sparkles aria-hidden size={64} strokeWidth={1.25} className="absolute left-[38%] top-3 text-[#4a321f]/[0.08] -rotate-6" />
  </>
}
/** A count in the Friends page's stat-tile style — opens the list (PeopleListDialog) */
function StatTile({ onClick, n, label }: { onClick: () => void; n: number | undefined; label: string }) {
  return (
    <button type="button" onClick={onClick} className="block w-24 shrink-0 rounded-xl border border-slate-800 bg-slate-950/70 px-3 py-2.5 text-center transition-colors hover:border-slate-700">
      <div className="text-xl font-bold leading-none text-ink">{n ?? '–'}</div>
      <div className="text-[0.6875rem] font-semibold text-slate-500 mt-1">{label}</div>
    </button>
  )
}

/** The community they run, as a button — straight to its page (where a visitor can join it) */
function CommunityButton({ uid, label, name, className }: { uid: string; label: string; name: string; className?: string }) {
  return (
    <Link href={`/c/${uid}`} title={`Go to ${name}`}
      className={cn('flex items-center gap-2 rounded-xl border border-slate-800 bg-slate-950/70 hover:border-[#7a5230] px-3 py-2 transition-colors', className)}>
      <Users size={15} className="shrink-0 text-[#7a5230]" />
      <span className="min-w-0 flex-1">
        <span className="block text-[0.625rem] font-bold uppercase tracking-[0.12em] text-slate-500 leading-none">{label}</span>
        <span className="block text-sm font-bold text-ink truncate mt-0.5">{name}</span>
      </span>
      <ChevronRight size={15} className="shrink-0 text-slate-500" />
    </Link>
  )
}

/** How far below the banner the ring can reach (the banner's look carries on that far, in its bottom tone) */
const RING_REACH = 160


function ProfileHeader({ profile, isMe, onSaved, friendship }: {
  profile: Profile
  isMe: boolean
  onSaved: (p: Profile) => void
  friendship: Friendship | undefined
}) {
  const { user } = useAuth()
  const { friends } = useFriends()
  // Their friends (the count their own app keeps on their profile — never the list), the communities they're
  // in, and the one they run, if any — yours, or anyone's you're looking at
  const { communities } = useMyCommunities(profile.uid)
  const mineRun = useCommunity(isMe ? profile.uid : null).community // the community you run (live, as you edit it)
  const [theirsRun, setTheirsRun] = useState<Community | null>(null)  // someone else's — only while it's open (getCommunity)
  useEffect(() => {
    if (isMe) return
    let live = true
    setTheirsRun(null)
    getCommunity(profile.uid).then((c) => { if (live) setTheirsRun(c) }).catch(() => {})
    return () => { live = false }
  }, [isMe, profile.uid])
  const owned = isMe ? mineRun : theirsRun
  const friendCount = isMe ? friends.length : profile.friendCount
  const [editing, setEditing] = useState(false)
  const [bio, setBio] = useState(profile.bio)
  const [saving, setSaving] = useState(false)
  const [busy, setBusy] = useState<'accept' | 'deny' | 'cancel' | 'add' | 'remove' | null>(null)
  const [error, setError] = useState('')
  // Settings opens from the ⚙️ here; the old /settings address redirects to /profile?settings=1.
  const [settingsOpen, setSettingsOpen] = useState(false)
  // The searchable Friends / Communities list (components/friends/PeopleListDialog.tsx)
  const [listOpen, setListOpen] = useState<'friends' | 'communities' | null>(null)
  // Their title (Premium / Creator / Staff) beside the name. Regular shows only on your own profile.
  const mine = useAccountRole(isMe ? profile.uid : null).record
  const [theirs, setTheirs] = useState<AccountRoleRecord>(REGULAR)
  useEffect(() => { if (!isMe) getAccountRole(profile.uid).then(setTheirs) }, [isMe, profile.uid])
  // A Regular account that pays (or used a promo code) shows as Premium (TitleTag.tsx)
  const title = shownTitle(isMe ? mine : theirs, usePaidPremium(profile.uid))
  const premium = usePremiumAccess()
  useEffect(() => {
    if (!isMe) return
    const params = new URLSearchParams(window.location.search)
    if (params.get('settings') !== '1') return
    setSettingsOpen(true)
    params.delete('settings')
    window.history.replaceState(window.history.state, '', window.location.pathname + (params.size ? `?${params}` : ''))
  }, [isMe])

  async function saveBio() {
    setSaving(true); setError('')
    try {
      await updateProfileDetails(profile.uid, { bio })
      onSaved({ ...profile, bio: bio.trim().slice(0, BIO_MAX) })
      setEditing(false)
    } catch (e) {
      console.error(e); setError('Couldn’t save — please try again.')
    } finally { setSaving(false) }
  }

  async function act(key: NonNullable<typeof busy>, fn: () => Promise<void>) {
    setBusy(key); setError('')
    try { await fn() } catch (e) { console.error(e); setError('Something went wrong — please try again.') } finally { setBusy(null) }
  }

  // (Banner pins removed from profiles 2026-12-10 — the Owner didn't want badges across the top.
  // components/badges/BannerPins.tsx is kept, unused; saved profiles/{uid}.bannerPins are unread.)
  const bannerRef = useRef<HTMLDivElement>(null)

  // The ring round the photo shows the banner's own art, lined up with it: where the ring sits relative to
  // the banner (and the banner's size), kept up to date as the page resizes
  const ringRef = useRef<HTMLSpanElement>(null)
  const [ringAt, setRingAt] = useState<{ x: number; y: number; w: number; h: number } | null>(null)
  useLayoutEffect(() => {
    const banner = bannerRef.current, ring = ringRef.current
    if (!banner || !ring) return
    const place = () => {
      const b = banner.getBoundingClientRect(), r = ring.getBoundingClientRect()
      const next = { x: Math.round(r.left - b.left), y: Math.round(r.top - b.top), w: Math.round(b.width), h: Math.round(b.height) }
      setRingAt((p) => (p && p.x === next.x && p.y === next.y && p.w === next.w && p.h === next.h ? p : next))
    }
    place()
    const ro = new ResizeObserver(place)
    ro.observe(banner); ro.observe(ring)
    return () => ro.disconnect()
  }, [])

  const me = user?.uid ?? ''
  const first = profile.displayName.split(' ')[0]
  const since = friendship?.status === 'accepted' && friendship.respondedAt > 0
    ? new Date(friendship.respondedAt).toLocaleDateString(undefined, { month: 'long', year: 'numeric' }) : ''

  let action: React.ReactNode = null
  if (!isMe) {
    if (friendship?.status === 'accepted') {
      // Already friends: take it back (asked first — they'd have to send a new request)
      action = (
        <button onClick={() => { if (confirm(`Remove ${profile.displayName} from your friends? You’d need to send a new request to be friends again.`)) act('remove', () => removeFriendship(me, profile.uid)) }}
          disabled={!!busy} className="btn-secondary !bg-slate-950 border border-slate-700 !text-ink hover:!text-red-600 hover:border-red-400 disabled:opacity-60">
          {busy === 'remove' ? <Loader2 size={15} className="animate-spin" /> : <UserMinus size={15} />}Remove friend
        </button>
      )
    } else if (friendship && friendship.addressee === me) {
      // They sent you a request: accept or deny it right here
      action = (
        // Phone: stacked (beside the photo there's no room for both side by side — Deny was cut off)
        <div className="flex flex-row items-center gap-2">
          <button onClick={() => act('accept', () => acceptFriendRequest(me, profile.uid))} disabled={!!busy} className="btn-primary disabled:opacity-60">
            {busy === 'accept' ? <Loader2 size={15} className="animate-spin" /> : <Check size={15} />}Accept request
          </button>
          <button onClick={() => act('deny', () => removeFriendship(me, profile.uid))} disabled={!!busy} className="btn-secondary disabled:opacity-60">
            {busy === 'deny' ? <Loader2 size={15} className="animate-spin" /> : <X size={15} />}Deny
          </button>
        </div>
      )
    } else if (friendship) {
      action = <button onClick={() => act('cancel', () => removeFriendship(me, profile.uid))} disabled={!!busy} className="btn-secondary" title="Cancel request">{busy ? <Loader2 size={15} className="animate-spin" /> : <Clock size={15} />}Requested</button>
    } else {
      action = <button onClick={() => act('add', () => sendFriendRequest(me, profile.uid))} disabled={!!busy} className="btn-primary">{busy ? <Loader2 size={15} className="animate-spin" /> : <UserPlus size={15} />}Add {first}</button>
    }
  }

  return (
    <section className="relative overflow-hidden card-glass">
      {/* Banner: darker, aged Haven parchment (no banner pins since 2026-12-10) */}
      {/* no walnut-and-gilt rule along its foot here — the photo's ring carries the banner's art on round it */}
      <div ref={bannerRef} className="haven-banner relative h-28 md:h-36 overflow-hidden" style={{ boxShadow: 'none' }}>
        {/* the fine gilt rules either side of a small diamond, near its foot */}
        <span aria-hidden className="haven-banner-flourish absolute inset-0 pointer-events-none" />
        <BannerArt />
        <div className="absolute top-2.5 right-2.5 md:top-3 md:right-3">
          {isMe && (
            <button
              onClick={() => setSettingsOpen(true)}
              aria-label="Settings"
              title="Settings"
              className="shrink-0 flex items-center gap-1.5 px-2 sm:pl-2.5 sm:pr-3 py-1.5 rounded-xl bg-[#f3e9d3]/90 backdrop-blur-sm border border-[#94805f] text-sm font-semibold text-ink hover:bg-[#f3e9d3] shadow-sm transition-colors"
            >
              <Settings size={15} /><span className="hidden sm:inline">Settings</span>
            </button>
          )}
        </div>
      </div>
      {settingsOpen && <SettingsDialog onClose={() => setSettingsOpen(false)} />}
      {listOpen && <PeopleListDialog kind={listOpen} profile={profile} isMe={isMe} communities={communities} onClose={() => setListOpen(null)} />}
      {/* Phone: identity and the privacy box side by side, the bio full width under them.
          Desktop: identity above the bio, the right-hand column beside both. */}
      <div className="px-5 md:px-6 pb-5 grid grid-cols-[minmax(0,1fr)_auto] md:grid-rows-[auto_1fr]">
        {/* Identity */}
        <div className="min-w-0 -mt-3 md:-mt-12">
          <div className="flex items-end justify-between gap-3">
            {/* A ring of the banner round the photo — a flex box, so it hugs the photo exactly (as an inline span it
                kept a text line's descender gap under it, and the gold showed as a crescent below the photo) */}
            <span ref={ringRef} className="relative isolate flex rounded-full p-[0.5625rem] shrink-0 overflow-hidden shadow-[0_10px_18px_-8px_rgba(40,22,8,0.5)]">
              {/* the banner itself, lined up with the real one — so the ring is a window onto the header art */}
              {ringAt && (
                <span aria-hidden className="haven-banner absolute -z-10 pointer-events-none"
                  style={{
                    left: -ringAt.x, top: -ringAt.y, width: ringAt.w, height: ringAt.h + RING_REACH, boxShadow: 'none',
                    // the banner's layers sized to the banner itself (not this taller box), then its bottom tone carried on below it
                    backgroundSize: `${ringAt.w}px ${ringAt.h}px, ${ringAt.w}px ${ringAt.h}px, 420px 220px, ${ringAt.w}px ${ringAt.h}px`,
                    backgroundRepeat: 'no-repeat, no-repeat, repeat, no-repeat', backgroundColor: '#a8885a',
                  }}>
                  {/* the art laid out on the banner's own box but not cut at its edge: what runs off the banner's foot (the big
                      star) carries on into the ring — the art shows through the banner and the ring together, like one matte */}
                  <span className="absolute left-0 top-0" style={{ width: ringAt.w, height: ringAt.h }}><BannerArt /></span>
                </span>
              )}
              <Avatar seed={profile.uid} name={profile.displayName} photoURL={profile.photoURL} size={96} className="ring-[3px] ring-[#ede1c6]" />
            </span>
          </div>
          <h1 className="text-xl md:text-2xl font-bold text-ink mt-3 leading-tight [overflow-wrap:anywhere]">{profile.displayName}</h1>
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="text-sm text-slate-500 truncate">@{profile.username}</span>
            {(isMe || title.role !== 'regular') && (
              <span
                className="shrink-0 text-[0.625rem] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full"
                style={{ backgroundColor: titleColor(title) + '22', color: titleColor(title) }}
              >
                {titleLabel(title)}
              </span>
            )}
          </div>
          {/* Phone: the counts and the community as a line of text (on desktop they're the tiles on the right) */}
          {/* wraps: on your own profile this column is narrow (the privacy box is beside it) */}
        </div>

        {/* Right side: the counts and the community they run, then your privacy switches — or, on someone
            else's profile, the friend action */}
        <div className="flex gap-3 items-start md:row-span-2 pl-3 md:pl-5 pt-3 md:pt-4">
          {/* someone else's profile: Add / Requested / Remove friend first, to the left of their counts
              (on a phone it sits beside their photo instead) */}
          {!isMe && action && (
            <div className="shrink-0 hidden md:flex items-center gap-2">
              {action}
              <ProfileMoreMenu target={{ uid: profile.uid, username: profile.username, displayName: profile.displayName }} />
            </div>
          )}
          {/* Phone (2026-11-24): the counts as rounded buttons and the community they run, top right —
              who can see your Cardex / Badges moved to Settings → Profile Settings */}
          <div className="md:hidden flex flex-col gap-2 w-[10.5rem]">
            {([['friends', friendCount, friendCount === 1 ? 'Friend' : 'Friends'],
               ['communities', communities.length, communities.length === 1 ? 'Community' : 'Communities']] as const)
              .filter(([kind]) => kind !== 'communities' || !isComingSoon('communities')).map(([kind, n, label]) => (
              <button key={kind} type="button" onClick={() => setListOpen(kind)}
                className="flex items-center gap-1 whitespace-nowrap rounded-full border border-slate-800 bg-slate-950/70 px-3.5 py-1.5 text-sm font-semibold text-slate-400 transition-colors hover:border-[#7a5230] hover:text-ink active:bg-slate-900 text-left">
                <span className="flex-1 min-w-0 truncate"><span className="text-ink font-bold">{n ?? '–'}</span> {label}</span>
                <ChevronRight size={13} className="-mr-1 shrink-0 text-slate-500" />
              </button>
            ))}
            {owned && !isComingSoon('communities') && <CommunityButton uid={profile.uid} label={isMe ? 'Your community' : `${first}’s community`} name={owned.name || 'Community'} />}
          </div>
          {/* No fixed px width here: the tiles are in rem, and rem grows on wide screens
              (globals.css html font-size), so a px column let them spill over the privacy box */}
          <div className="hidden md:flex flex-col gap-2 shrink-0">
            <div className="flex gap-3">
              {/* Friend count, in the Friends page's stat-tile style (someone else's: the number their app keeps) */}
              <StatTile onClick={() => setListOpen('friends')} n={friendCount} label={friendCount === 1 ? 'Friend' : 'Friends'} />
              {/* Communities they're in (lib/communities.ts) — yours open the Friends page's "Your communities" */}
              {!isComingSoon('communities') && <StatTile onClick={() => setListOpen('communities')} n={communities.length} label={communities.length === 1 ? 'Community' : 'Communities'} />}
            </div>
            {/* The community they run — straight to its page (where a visitor can join it) */}
            {owned && !isComingSoon('communities') && <CommunityButton uid={profile.uid} label={isMe ? 'Your community' : `${first}’s community`} name={owned.name || 'Community'} />}
          </div>
        </div>

        {/* Bio */}
        <div className="min-w-0 col-span-2 md:col-span-1 md:col-start-1">
          {editing ? (
            <div className="mt-3 max-w-md">
              <textarea
                autoFocus
                value={bio}
                onChange={(e) => setBio(e.target.value.slice(0, BIO_MAX))}
                rows={3}
                placeholder="What do you collect? Favorite set, chase card, local shop…"
                className="input-field resize-none"
              />
              <div className="flex items-center gap-2 mt-2">
                <span className="text-[0.6875rem] text-slate-500 mr-auto">{bio.length}/{BIO_MAX}</span>
                <button onClick={() => { setEditing(false); setBio(profile.bio) }} className="px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-400 hover:bg-slate-800">Cancel</button>
                <button onClick={saveBio} disabled={saving} className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-xs font-semibold disabled:opacity-60">
                  {saving ? <Loader2 size={13} className="animate-spin" /> : <Check size={13} />}Save
                </button>
              </div>
            </div>
          ) : profile.bio ? (
            // breaks anywhere it has to, so even one very long word stays in its column (never under the tiles beside it)
            <p className="text-sm text-slate-300 mt-3 whitespace-pre-line max-w-md [overflow-wrap:anywhere]">
              {profile.bio}
              {isMe && (
                <button onClick={() => setEditing(true)} className="inline-flex align-middle ml-1.5 text-slate-500 hover:text-ink" aria-label="Edit bio"><Pencil size={12} /></button>
              )}
            </p>
          ) : isMe ? (
            <button onClick={() => setEditing(true)} className="mt-3 flex items-center gap-1.5 text-sm text-slate-500 hover:text-ink border border-dashed border-slate-700 hover:border-violet-600 rounded-xl px-3 py-2 transition-colors">
              <Pencil size={13} />Add a short bio
            </button>
          ) : null}

          {/* "Friends since…", and on a phone the friend button on the same line to its right (2026-11-24:
              beside the photo it ran into the Friends / Communities buttons). Desktop: the button is top right. */}
          {!isMe && (since || action) && (
            <div className="flex items-center gap-3 mt-4">
              {since && (
                <div className="flex items-center gap-1.5 text-xs text-slate-500 min-w-0">
                  <Users size={13} className="shrink-0" />Friends since {since}
                </div>
              )}
              {action && <div className="md:hidden ml-auto shrink-0 [&>div>button]:whitespace-nowrap [&>div>button]:!py-1.5 [&>div>button]:!px-3 [&>div>button]:!text-xs [&>button]:whitespace-nowrap [&>button]:!py-1.5 [&>button]:!px-3 [&>button]:!text-xs flex items-center gap-1.5">
                {action}
                {/* Report / Block (App Store 1.2) */}
                <ProfileMoreMenu target={{ uid: profile.uid, username: profile.username, displayName: profile.displayName }} />
              </div>}
            </div>
          )}
          {error && <div className="text-xs text-red-600 mt-2">{error}</div>}
        </div>
      </div>
    </section>
  )
}

// ── Showcase: a framed mini Cardex, with a Badges tab ──────────────────────────────────────

type ShowcaseTab = 'cardex' | 'badges'
type CardexView = 'top' | 'full'
type BadgesView = 'display' | 'full'

/** Whether a profile's owner has Haven Premium (their title, paid Premium, or — your own — your entitlement);
 *  everyone counts while the launch switch is off */
function useOwnerPremium(uid: string, isMe: boolean): boolean {
  const premiumAccess = usePremiumAccess()
  const ownerRole = useAccountRole(uid).record
  const ownerPaid = usePaidPremium(uid)
  return !premiumAccess.gatesOn || hasPremium(shownTitle(ownerRole, ownerPaid)) || (isMe && premiumAccess.member)
}

function Showcase({ profile, isMe, isFriend, onSaved }: { profile: Profile; isMe: boolean; isFriend: boolean; onSaved: (p: Profile) => void }) {
  const [tab, setTab] = useState<ShowcaseTab>('cardex')
  // The 3D Pin Museum is Haven Premium's (2026-11-30): a free profile shows its books ("Full Badges");
  // visitors never see a museum there, and your own shows what Premium would unlock
  const ownerPremium = useOwnerPremium(profile.uid, isMe)
  // Cardex tab: "Top cards" (best-first showcase) or "Full Cardex" (every set, owned and missing)
  const [view, setView] = useState<CardexView>('top')
  // Badges tab: the pins the owner put on display, or every book ("Full Badges")
  // null = not picked: a Premium owner's profile opens on the museum, a free one on its books (its own
  // owner can still peek at the museum). Worked out live, as the owner's Premium status loads.
  const [badgesView, setBadgesView] = useState<BadgesView | null>(null)
  const shownBadgesView: BadgesView = !ownerPremium && !isMe ? 'full' : badgesView ?? (ownerPremium ? 'display' : 'full')
  // Everyone sees what's set to Everyone; what's set to Friends, only accepted friends (and you)
  const cardexVisible = isMe || profile.privacy.cardex || isFriend
  const badgesVisible = isMe || profile.privacy.badges || isFriend
  const [cardCount, setCardCount] = useState<number | null>(null)
  const tabs: { id: ShowcaseTab; label: string; icon: typeof Award }[] = [
    { id: 'cardex', label: 'Cardex', icon: BookOpen },
    { id: 'badges', label: 'Badges', icon: Award },
  ]

  return (
    <section className="showcase-frame">
      <div className="showcase-inner p-4 md:p-6 phoneland:p-4">
        <div className="flex items-center gap-3 mb-5 flex-wrap">
          <div className="flex gap-1 p-1 rounded-2xl bg-slate-900/80 border border-slate-800 shadow-inner">
            {tabs.map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                onClick={() => setTab(id)}
                className={cn(
                  'flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-bold transition-all',
                  tab === id ? 'bg-violet-600 text-white shadow-md' : 'text-slate-500 hover:text-ink',
                )}
              >
                <Icon size={15} />{label}
                {id === 'badges' && isComingSoon('badges') && <SoonTag className={tab === id ? '!bg-white/20 !text-white' : undefined} />}
              </button>
            ))}
          </div>
          {/* How many cards (2026-11-24: in place of the Everyone / Friends only tag — that's in Settings now) */}
          {tab === 'cardex' && cardCount != null && (
            <span className="flex items-center gap-1.5 rounded-xl bg-slate-900 border border-slate-800 px-3 py-2">
              <LayoutGrid size={14} className="text-violet-600" />
              <span className="text-sm font-bold text-ink">{cardCount.toLocaleString()}</span>
              <span className="text-xs text-slate-500">{cardCount === 1 ? 'card' : 'cards'}</span>
            </span>
          )}
          {tab === 'cardex' && cardexVisible && (
            <ViewSwitch value={view} onChange={setView} options={[['top', 'Top cards', Sparkles], ['full', 'Full Cardex', LayoutGrid]]} />
          )}
          {tab === 'badges' && badgesVisible && (ownerPremium || isMe) && !isComingSoon('badges') && (
            <ViewSwitch value={shownBadgesView} onChange={setBadgesView} options={[['display', 'Pin Museum', ownerPremium ? Sparkles : Crown], ['full', 'Full Badges', BookOpen]]} />
          )}
        </div>
        {tab === 'cardex'
          ? <CardexTab profile={profile} isMe={isMe} isFriend={isFriend} view={view} onCount={setCardCount} />
          : isComingSoon('badges') ? <ComingSoon feature="badges" variant="inline" />
          : <BadgesTab profile={profile} isMe={isMe} isFriend={isFriend} view={shownBadgesView} ownerPremium={ownerPremium} onSaved={onSaved} />}
      </div>
    </section>
  )
}

// The showcase's top-right switch between a tab's two views
function ViewSwitch<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: readonly (readonly [T, string, typeof Sparkles])[] }) {
  return (
    <div className="ml-auto flex gap-1 p-1 rounded-xl bg-slate-900 border border-slate-800">
      {options.map(([id, label, Icon]) => (
        <button
          key={id}
          onClick={() => onChange(id)}
          className={cn(
            'flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all outline-none focus-visible:ring-2 focus-visible:ring-violet-600',
            value === id ? 'bg-slate-800 text-ink shadow-sm' : 'text-slate-500 hover:text-ink',
          )}
        >
          <Icon size={13} />{label}
        </button>
      ))}
    </div>
  )
}

function Locked({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center text-center py-12">
      <div className="w-16 h-16 rounded-full bg-slate-800 border-2 border-slate-700 flex items-center justify-center text-slate-400">
        <Lock size={24} />
      </div>
      <div className="text-sm text-slate-500 mt-3 max-w-xs">{children}</div>
    </div>
  )
}

const FIRST_PAGE = 18
const PAGE = 24

type ShowcaseCard = Card & { copies: number; slab?: SlabInfo; printing: string; isNew: boolean }

/** "New" on a Haven (the Owner's call 2026-12-13): a card added in the last 10 days — by time, not
 *  by who has seen it, so nothing is tracked per visitor. A friend's shared copy carries only the
 *  day it was added (toSharedCards); your own cards the full timestamp. No date (older cards) = not new. */
const NEW_CARD_DAYS = 10
function isNewCard(createdAt: string | undefined, now = Date.now()): boolean {
  const t = Date.parse(createdAt ?? '')
  return Number.isFinite(t) && now - t < NEW_CARD_DAYS * 86_400_000
}

// A special printing's short label on its tile ("Reverse Holo", "1st Edition"); '' for the plain one — never a bare "Foil"
function printingOf(c: Card): string {
  const parts: string[] = []
  if (c.edition && c.edition !== 'unlimited') parts.push((EDITION_LABELS as Record<string, string>)[c.edition] ?? c.edition)
  if (c.finish && c.finish !== 'normal') parts.push((FINISH_LABELS as Record<string, string>)[c.finish] ?? c.finish)
  return parts.join(' ')
}

// A self-contained mini Cardex: everything happens on this page — no links into the app's own
// Cardex, which a visitor has no access to. Filter by game and set, page through in place, and
// click a card for the same spin-around zoom the Cardex has, with the card's market price (the
// shared catalog's — never what its owner paid; the grid itself shows no prices).
function CardexTab({ profile, isMe, isFriend, view, onCount }: { profile: Profile; isMe: boolean; isFriend: boolean; view: CardexView; onCount: (n: number | null) => void }) {
  const ownCards = useStore((s) => s.cards)
  const [friendCards, setFriendCards] = useState<Card[] | 'private' | undefined>(undefined)
  // A friend's prices, all fetched together as their cards open (their shared copies carry none) —
  // the tiles are ranked by them and the zoom shows them at once. null = couldn't be priced: their
  // stored order stands and the zoom asks per card.
  const [friendPrices, setFriendPrices] = useState<Awaited<ReturnType<typeof fetchCardPrices>> | undefined>(undefined)
  const [game, setGame] = useState<Game | 'all'>('all')
  const [set, setSet] = useState('')
  const [limit, setLimit] = useState(FIRST_PAGE)
  const [onlyNew, setOnlyNew] = useState(false)
  const [zoom, setZoom] = useState<ZoomCardData | null>(null)
  useScrollLock(zoom !== null)
  // A friend's shared Cardex has no prices: the zoom asks the price routes for the one card opened
  const prices = useRef(new Map<string, { price: number; source?: GradedSource }>())
  // Your own slabs' PriceCharting sources (their price is already the graded one) — for the credit
  const gradedSources = useStore((s) => s.gradedSources)
  const gradedOn = useStore((s) => s.gradedOn)
  const opened = useRef('')
  const canView = isMe || profile.privacy.cardex || isFriend

  useEffect(() => {
    if (isMe || !canView) return
    let live = true
    // Their cards show as soon as they're read; today's prices fill in when they arrive (2026-11-25 —
    // waiting for every price first left "Loading Brad's cards…" up 8–12 s while a cold server loaded
    // each game's catalog)
    loadFriendCardex(profile.uid).then(async (r) => {
      if (!live) return
      setFriendPrices(undefined)
      setFriendCards(r)
      if (!Array.isArray(r)) return
      const priced = await fetchCardPrices(r).catch(() => null)
      if (live) setFriendPrices(priced)
    })
    return () => { live = false }
  }, [isMe, canView, profile.uid])

  useEffect(() => { setLimit(FIRST_PAGE) }, [game, set, onlyNew])

  // A friend's copies with today's prices on them (the full Cardex view reads currentPrice)
  const friendPriced = useMemo(
    () => (Array.isArray(friendCards)
      ? friendCards.map((c) => { const p = friendPrices?.prices[c.id]; return p ? { ...c, currentPrice: p } : c })
      : []),
    [friendCards, friendPrices],
  )

  // One tile per distinct card, printing *and grade*, best first by what one copy is worth today —
  // a slab at its grade's PriceCharting price (one copy, one price: docs/PriceCharting.md). Your own
  // and a friend's alike: a friend's stored order was ranked on their device, before slabs had
  // graded prices, so a $1,000 PSA 8 sat below a $480 raw card (2026-11-19). A card's printings are
  // separate tiles too — seven Slowpokes, one of them a $142 Reverse Holo, were one "×7" tile ranked
  // at the Reverse Holo's price (2026-11-13).
  const unique = useMemo(() => {
    const src = [...(isMe ? ownCards : friendPriced)].sort((a, b) => (b.currentPrice ?? 0) - (a.currentPrice ?? 0))
    const groups = new Map<string, Card[]>()
    for (const c of src) {
      const grade = c.gradingCompany ? `|${c.gradingCompany}|${c.grade ?? ''}|${c.gradeTier ?? ''}` : conditionFactor(c) !== 1 ? `|${c.condition}` : ''
      const key = `${c.apiId || `${c.game}|${c.set}|${c.number}|${c.name}`}|${printingOf(c)}${grade}`
      const list = groups.get(key)
      if (list) list.push(c)
      else groups.set(key, [c])
    }
    return Array.from(groups.values()).map((copies): ShowcaseCard => ({
      ...copies[0],
      copies: copies.reduce((n, c) => n + (c.quantity || 1), 0),
      slab: bestSlab(copies),
      printing: printingOf(copies[0]),
      isNew: copies.some((c) => isNewCard(c.createdAt)),
    }))
  }, [isMe, ownCards, friendPriced])

  const viewer = useMemo(
    () => (isMe ? { cards: ownCards } : { cards: friendPriced, graded: friendPrices?.graded ?? {}, gradedOn: friendPrices?.gradedOn ?? false }),
    [isMe, ownCards, friendPriced, friendPrices],
  )

  // distinct cards, whatever their printing (a card in two printings is two tiles, one card) — shown
  // in the showcase's top bar (Showcase), so worked out before the locked / loading returns below
  const cardCount = useMemo(() => new Set(unique.map((c) => c.apiId || `${c.game}|${c.set}|${c.number}|${c.name}`)).size, [unique])
  const countShown = canView && friendCards !== 'private' && unique.length > 0 ? cardCount : null
  useEffect(() => { onCount(countShown) }, [countShown, onCount])

  const first = profile.displayName.split(' ')[0]
  if (!canView || friendCards === 'private') {
    return (
      <Locked>
        {`${first} shares their Cardex with friends only — add them as a friend to see it.`}
      </Locked>
    )
  }
  if (!isMe && friendCards === undefined) {
    return <LogoLoader label={`Loading ${first}’s cards…`} />
  }
  if (unique.length === 0) {
    return <Locked>{isMe ? 'Add cards to your inventory and they’ll show up here.' : `${first} hasn’t added any cards yet.`}</Locked>
  }

  const games = Array.from(new Set(unique.map((c) => c.game)))
  const counts = new Map<Game, number>()
  unique.forEach((c) => counts.set(c.game, (counts.get(c.game) ?? 0) + 1))
  const inGame = game === 'all' ? unique : unique.filter((c) => c.game === game)
  const sets = game === 'all' ? [] : Array.from(
    inGame.reduce((m, c) => m.set(c.set, (m.get(c.set) ?? 0) + 1), new Map<string, number>()).entries(),
  ).sort((a, b) => b[1] - a[1])
  const inSet = set ? inGame.filter((c) => c.set === set) : inGame
  const newCount = inSet.filter((c) => c.isNew).length
  const shown = onlyNew && newCount > 0 ? inSet.filter((c) => c.isNew) : inSet

  function open(el: HTMLElement, c: ShowcaseCard) {
    const color = GAME_COLORS[c.game]
    const label = RARITY_LABELS_BY_GAME[c.game]?.[c.rarity ?? ''] ?? c.rarity ?? ''
    const credit = (s?: GradedSource) => (s ? { label: gradedLabel(s.key), url: s.url } : undefined)
    const batch = friendPrices?.prices[c.id]
    const known = prices.current.get(c.id) ?? (batch ? { price: batch, source: friendPrices?.graded[c.id] } : undefined)
    setZoom({
      imageUrl: c.imageUrl ?? '',
      name: c.name,
      number: c.number,
      rarityLabel: label.replace('_', ' '),
      rarityColor: RARITY_COLORS[c.rarity ?? ''] ?? '#7a6a55',
      marketPrice: isMe ? c.currentPrice ?? 0 : known?.price ?? 0,
      priceSource: credit(isMe ? gradedSources[c.id] : known?.source),
      rawEstimate: Boolean(c.slab && c.apiId && (isMe ? gradedOn && !gradedSources[c.id] : known && friendPrices?.gradedOn && !known.source)),
      owned: true,
      quantity: c.copies,
      isFoil: c.isFoil,
      glowColor: zoomGlowColor(c.game, c.rarity ?? '', color),
      slab: c.slab,
      setName: c.set,
      ebayCard: { name: c.name, number: c.number, set: c.set, game: c.game, gradingCompany: c.slab?.company, grade: c.slab?.grade, language: c.language },
      originRect: el.getBoundingClientRect(),
    })
    opened.current = c.id
    if (!isMe && !known) {
      // A friend's slab is priced from PriceCharting's sales for its grade, with the credit under it
      fetchCardPrice(c, c.slab).then((r) => {
        prices.current.set(c.id, r)
        // still the card on screen: show its price as soon as it arrives
        if (r.price > 0 && opened.current === c.id) setZoom((z) => (z ? { ...z, marketPrice: r.price, priceSource: credit(r.source), rawEstimate: Boolean(c.slab && gradedOn && !r.source) } : z))
      })
    }
  }

  if (view === 'full') return <CardexPage viewer={viewer} />

  return (
    <div>
      {/* A friend's prices are still on the way (their cards show first) — Top cards re-sort when they land */}
      {!isMe && friendPrices === undefined && (
        <div className="flex items-center gap-1.5 text-xs text-slate-500 mb-3"><Loader2 size={12} className="animate-spin" />Updating prices…</div>
      )}
      {/* Game chips, then that game's sets */}
      {games.length > 0 && (
        <div className="flex flex-col sm:flex-row sm:items-center gap-2 mb-5">
          <div className="flex gap-1.5 overflow-x-auto pb-1 sm:pb-0 [scrollbar-width:none]">
            {(['all', ...games] as const).map((g) => {
              const active = game === g
              const color = g === 'all' ? '#8a5d36' : GAME_COLORS[g]
              return (
                <button
                  key={g}
                  onClick={() => { setGame(g); setSet('') }}
                  className={cn('flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap border transition-all', active ? 'shadow-sm' : 'bg-slate-900 border-slate-800 text-slate-500 hover:text-ink')}
                  style={active ? { backgroundColor: color + '26', borderColor: color + '80', color } : undefined}
                >
                  {g !== 'all' && <span className="w-2 h-2 rounded-full" style={{ background: color }} />}
                  {g === 'all' ? 'All games' : GAME_LABELS[g]}
                  <span className="opacity-60">{g === 'all' ? unique.length : counts.get(g)}</span>
                </button>
              )
            })}
            {/* Just the cards added in the last 10 days */}
            {newCount > 0 && (
              <button
                onClick={() => setOnlyNew((v) => !v)}
                className={cn('flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap border transition-all', onlyNew ? 'bg-slate-800 border-slate-600 text-ink shadow-sm' : 'bg-slate-900 border-slate-800 text-slate-500 hover:text-ink')}
              >
                New
                <span className="opacity-70">{newCount}</span>
              </button>
            )}
          </div>
          {sets.length > 1 && (
            <div className="relative sm:ml-auto">
              <select
                value={set}
                onChange={(e) => setSet(e.target.value)}
                className="appearance-none bg-slate-900 border border-slate-800 rounded-lg pl-3 pr-8 py-1.5 text-xs font-semibold text-ink outline-none cursor-pointer max-w-[15rem]"
              >
                <option value="">All sets ({sets.length})</option>
                {sets.map(([name, n]) => <option key={name} value={name}>{name} ({n})</option>)}
              </select>
              <ChevronRight size={13} className="absolute right-2.5 top-1/2 -translate-y-1/2 rotate-90 pointer-events-none text-slate-500" />
            </div>
          )}
        </div>
      )}

      {/* The binder page — a sideways phone gets the Cardex's 4 big cards a row, not the desktop's 6 */}
      <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-6 phoneland:grid-cols-4 gap-3 md:gap-4 phoneland:gap-4">
        {shown.slice(0, limit).map((c) => (
          // The hover lift is on this wrapper, so the "New" tag outside the clipped tile lifts with it
          <div key={c.id} className="showcase-card relative rounded-lg">
          <button
            onClick={(e) => open(e.currentTarget, c)}
            title={c.name}
            className="relative block w-full rounded-lg overflow-hidden bg-slate-800 cursor-pointer"
            style={{ aspectRatio: '5/7', outline: c.slab ? '1px solid #9aa4b1' : `2px solid ${GAME_COLORS[c.game]}55`, outlineOffset: 1 }}
          >
            {c.imageUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={cardImage(c.imageUrl, 'grid')} alt={c.name} loading="lazy" className="w-full h-full object-cover" />
            ) : (
              <div className="w-full h-full flex items-center justify-center p-2 text-center text-[0.6875rem] font-semibold text-slate-400"><CardName name={c.name} /></div>
            )}
            {c.slab && <SlabTileOverlay slab={c.slab} />}
            {c.copies > 1 && (
              <span className="absolute top-1 right-1 text-[0.625rem] font-bold text-white bg-black/65 px-1.5 py-0.5 rounded-full leading-none">×{c.copies}</span>
            )}
            {c.printing && !c.slab && (
              <span className="absolute bottom-1 left-1 max-w-[calc(100%-0.5rem)] truncate text-[0.5625rem] font-bold text-white bg-black/65 px-1.5 py-0.5 rounded-full leading-none">{c.printing}</span>
            )}
          </button>
          {/* Added in the last 10 days: a parchment tag hanging off the top-left corner (the Owner's
              call 2026-12-13) — outside the button, which clips to the card */}
          {c.isNew && (
            <span className="absolute -top-2 -left-2 z-[1] pointer-events-none -rotate-6 rounded-md border border-slate-600 bg-slate-900 px-1.5 py-[3px] text-[0.5625rem] font-black uppercase tracking-wider leading-none text-ink shadow-[0_2px_4px_-1px_rgba(60,35,15,0.35)]">New</span>
          )}
          </div>
        ))}
      </div>
      {shown.length > limit && (
        <div className="flex flex-col items-center mt-5 gap-1">
          <button onClick={() => setLimit((n) => n + PAGE)} className="btn-secondary">
            Show more
          </button>
          <span className="text-[0.6875rem] text-slate-500">Showing {Math.min(limit, shown.length).toLocaleString()} of {shown.length.toLocaleString()}</span>
        </div>
      )}
      <CardZoomOverlay data={zoom} onClose={() => setZoom(null)} viewOnly />
    </div>
  )
}

// Your own free profile's Pin Museum: a look at the real thing, and the way to unlock it
function MuseumLocked() {
  const { openPremium } = usePremiumAccess()
  return (
    <div className="relative overflow-hidden rounded-2xl border border-slate-800 bg-[#070d0b]">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/museum-preview.webp" alt="" className="block w-full h-auto opacity-55" loading="lazy" decoding="async" />
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,rgba(7,13,11,0.35),rgba(7,13,11,0.92)_75%)]" />
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center px-6">
        <Crown size={28} className="text-[#e2b65c]" strokeWidth={1.5} />
        <div className="pinbook-serif mt-2 text-[0.625rem] uppercase tracking-[0.42em] text-[#d9b46a]/75">Haven Premium</div>
        <h3 className="pinbook-serif mt-1 text-[clamp(1.3rem,3vw,2rem)] font-bold leading-tight bg-gradient-to-b from-[#f7e0a0] via-[#d6a84c] to-[#a87a2c] bg-clip-text text-transparent">Your own Pin Museum</h3>
        <p className="mt-2 max-w-md text-sm text-[#e9dcc0]/80">Put your six best pins on show in 3D — each on a marble plinth under its own spotlight, for everyone who visits your profile.</p>
        <button type="button" onClick={() => openPremium('pin-display')}
          className="mt-5 inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-sm font-bold text-[#1a1206] bg-gradient-to-b from-[#f3d88f] to-[#c79a45] shadow-[0_8px_24px_-8px_rgba(226,182,92,0.6)] hover:brightness-110">
          <Crown size={15} />Unlock your museum
        </button>
      </div>
    </div>
  )
}

// ── Badges: the Haven Badges pin book ──────────────────────────────────────────────────────

function BadgesTab({ profile, isMe, isFriend, view, ownerPremium, onSaved }: { profile: Profile; isMe: boolean; isFriend: boolean; view: BadgesView; ownerPremium: boolean; onSaved: (p: Profile) => void }) {
  const [saveError, setSaveError] = useState(false)
  const { myBadges } = useFriends()
  const [theirs, setTheirs] = useState<SharedBadges | 'private' | undefined>(undefined)
  const canView = isMe || profile.privacy.badges || isFriend

  useEffect(() => {
    if (isMe || !canView) return
    let live = true
    loadBadges(profile.uid).then((b) => { if (live) setTheirs(b) })
    return () => { live = false }
  }, [isMe, canView, profile.uid])

  const first = profile.displayName.split(' ')[0]
  if (!canView || theirs === 'private') {
    return <Locked>{`${first} shares their badges with friends only — add them as a friend to see them.`}</Locked>
  }
  const badges = isMe ? myBadges : theirs ?? null
  if (!badges) {
    return <LogoLoader label={isMe ? 'Loading your badges…' : `Loading ${first}’s badges…`} />
  }
  if (view === 'full' || (!ownerPremium && !isMe)) return <BadgeLibrary ownerName={profile.displayName} badges={badges} isMe={isMe} />
  if (!ownerPremium) return <MuseumLocked />

  // Arranging your own display: shown at once, saved in the background (put back if it fails)
  async function arrange(pinDisplay: string[]) {
    const before = profile
    setSaveError(false)
    onSaved({ ...profile, pinDisplay })
    try { await updateProfileDetails(profile.uid, { pinDisplay }) } catch { onSaved(before); setSaveError(true) }
  }
  // Choosing the museum's scene: the same, shown at once and saved behind
  async function chooseScene(galleryScene: string) {
    const before = profile
    setSaveError(false)
    onSaved({ ...profile, galleryScene })
    try { await updateProfileDetails(profile.uid, { galleryScene }) } catch { onSaved(before); setSaveError(true) }
  }
  return (
    <>
      {/* The 3D Pin Museum — Haven Premium (2026-11-30), 6 spots */}
      <BadgeShowcase badges={badges} isMe={isMe} ownerName={profile.displayName} ids={profile.pinDisplay} onChange={isMe ? arrange : undefined}
        allowed={6} sceneId={profile.galleryScene} onScene={isMe ? chooseScene : undefined} />
      {saveError && <p className="mt-2 text-xs text-red-500">Couldn’t save your display — try again.</p>}
    </>
  )
}
