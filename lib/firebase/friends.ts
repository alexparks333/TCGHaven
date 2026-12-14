import {
  collection, doc, getDoc, getDocs, onSnapshot, query, where, limit, orderBy, startAt, endAt,
  setDoc, updateDoc, deleteDoc, writeBatch, serverTimestamp,
} from 'firebase/firestore'
import type { User } from 'firebase/auth'
import { db } from './config'
import { authFetch } from './authFetch'
import type { Card, Game } from '../types'

// Friends (2026-10-26). Three shared collections, all enforced by firestore.rules:
//   profiles/{uid}          — public-to-signed-in-users card: name, @username, photo. No email.
//   usernames/{username}    — { uid } claim doc; its id being unique is what makes a username unique.
//                              Renaming keeps your last 3 old names (profile.previousUsernames), so
//                              old /u/ links still redirect to you; older ones are released.
//   friendships/{a_b}       — one doc per pair (uids sorted, joined by "_"):
//                              { users, requester, addressee, status: 'pending' | 'accepted' }.
//                              Either person can delete it (decline / cancel / unfriend).
//   invite_codes/{code}     — { uid }: old personal invite links. They no longer create friendships —
//                              /invite/{code} just opens that person's Haven (InvitePage.tsx).
//   shared_cardex/{uid}     — a copy of which cards the user owns (no prices, no purchase info),
//                              written only while they share their Cardex; readable by any
//                              signed-in collector while profiles/{uid}.privacy.cardex is on.
// Cardex and Badges are public (to signed-in collectors) unless the user makes them private
// (profile `privacy`). The Portfolio is never shared.
// The invite code itself lives in users/{uid}/private/invite, readable only by its owner.

export interface ProfilePrivacy {
  cardex: boolean  // true = Everyone can browse your Cardex; false = only your accepted friends (firestore.rules)
  badges: boolean  // true = Everyone can see your badges; false = only your accepted friends
  // true = anyone signed in can browse your friend list (and add people from it); false = only your
  // accepted friends. Read on the server (app/api/friends/list) — the friendships stay private. 2026-11-24
  friends: boolean
}

// Public by default: anyone signed in can see your Cardex and Badges until you set them to Friends on your
// profile — then only the friends you've added and accepted can.
export const DEFAULT_PRIVACY: ProfilePrivacy = { cardex: true, badges: true, friends: true }
export const BIO_MAX = 160
// The pin display pad on a profile's Badges tab: this many spots, each holding a badge id the owner
// picked ('' = empty). Only earned badges are shown, whatever is stored.
// Pin Display spots: 8 stored at most — a free profile shows 4, Haven Premium 8 (2026-11-27, BadgeShowcase `allowed`)
export const PIN_DISPLAY_SPOTS = 6 // 4 free, 6 with Premium (2026-11-30: was 8 — too many)
// The pins attached to the profile's header banner, beside Settings: this many spots, same rules.
export const BANNER_PIN_SPOTS = 3

export interface Profile {
  uid: string
  username: string
  displayName: string
  photoURL: string
  bio: string
  privacy: ProfilePrivacy
  pinDisplay: string[]  // PIN_DISPLAY_SPOTS long, '' for an empty spot
  bannerPins?: string[] // BANNER_PIN_SPOTS long, '' for an empty spot (absent before the first save)
  /** The Pin Museum's scene (lib/galleryScenes.ts); absent = the Haven Gallery */
  galleryScene?: string
  friendCount?: number  // how many accepted friends — kept by the owner's own app (FriendsProvider), so visitors see the number, never the list
  /** When their newest card was added (ms) — kept by their own app (FriendsProvider), so a friend's
   *  Friends list can show a "new cards" dot without loading their cards (2026-12-13) */
  newestCard?: number
}

function toSpots(v: unknown, n: number): string[] {
  const list = Array.isArray(v) ? v : []
  return Array.from({ length: n }, (_, i) => (typeof list[i] === 'string' ? (list[i] as string).slice(0, 64) : ''))
}
export function toPinDisplay(v: unknown): string[] { return toSpots(v, PIN_DISPLAY_SPOTS) }
export function toBannerPins(v: unknown): string[] { return toSpots(v, BANNER_PIN_SPOTS) }

export type FriendshipStatus = 'pending' | 'accepted'

export interface Friendship {
  id: string
  requester: string
  addressee: string
  status: FriendshipStatus
  createdAt: number
  respondedAt: number
}

export const USERNAME_RE = /^[a-z0-9_.]{3,20}$/

export function pairId(a: string, b: string): string {
  return [a, b].sort().join('_')
}

export function otherUid(f: Friendship, me: string): string {
  return f.requester === me ? f.addressee : f.requester
}

function toMillis(v: unknown): number {
  return (v as { toMillis?: () => number } | null)?.toMillis?.() ?? 0
}

export function toProfile(uid: string, d: Record<string, unknown> | undefined): Profile | null {
  if (!d) return null
  return {
    uid,
    username: String(d.username ?? ''),
    displayName: String(d.displayName ?? '') || String(d.username ?? 'Collector'),
    photoURL: String(d.photoURL ?? ''),
    bio: String(d.bio ?? ''),
    privacy: { ...DEFAULT_PRIVACY, ...(d.privacy as Partial<ProfilePrivacy> | undefined) },
    pinDisplay: toPinDisplay(d.pinDisplay),
    bannerPins: toBannerPins(d.bannerPins),
    ...(typeof d.galleryScene === 'string' && d.galleryScene && { galleryScene: d.galleryScene.slice(0, 40) }),
    ...(typeof d.friendCount === 'number' && { friendCount: d.friendCount }),
    ...(typeof d.newestCard === 'number' && { newestCard: d.newestCard }),
  }
}

function slugify(s: string): string {
  return s.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '').slice(0, 15)
}

// ── Profiles ────────────────────────────────────────────────────────────────────────────────

// The username picked on the sign-up page, kept until the new account's profile is made
// (ensureProfile) — the account is created first, the profile right after it signs in.
const WANTED_USERNAME_KEY = 'tcghaven_wanted_username'

/** A username from the sign-up box ("@Alex.Parks" → "alex.parks"), or null if it isn't one */
export function cleanUsername(raw: string): string | null {
  const name = raw.trim().replace(/^@/, '').toLowerCase()
  return USERNAME_RE.test(name) ? name : null
}

// The display name typed on the sign-up page, for the profile about to be made. Needed because the
// account exists (and its profile is made — FriendsProvider) a moment BEFORE updateProfile() saves the
// name onto it: the profile used to take the email's name instead (2026-12-04).
const WANTED_NAME_KEY = 'haven:wantedDisplayName'
export function wantDisplayName(raw: string): void {
  const name = raw.trim().slice(0, 60)
  try { if (name) sessionStorage.setItem(WANTED_NAME_KEY, name); else sessionStorage.removeItem(WANTED_NAME_KEY) } catch { /* private mode */ }
}
function takeWantedDisplayName(): string | null {
  try {
    const name = sessionStorage.getItem(WANTED_NAME_KEY)
    sessionStorage.removeItem(WANTED_NAME_KEY)
    return name?.trim() || null
  } catch { return null }
}

/** The sign-up page: remember the username they picked for the profile about to be made */
export function wantUsername(raw: string): void {
  const name = cleanUsername(raw)
  try { if (name) sessionStorage.setItem(WANTED_USERNAME_KEY, name); else sessionStorage.removeItem(WANTED_USERNAME_KEY) } catch { /* private mode: a made-up one */ }
}

function takeWantedUsername(): string | null {
  try {
    const name = sessionStorage.getItem(WANTED_USERNAME_KEY)
    sessionStorage.removeItem(WANTED_USERNAME_KEY)
    return name && USERNAME_RE.test(name) ? name : null
  } catch { return null }
}

/** Is this username free? (The sign-up page checks as they type — usernames are readable one at a
 *  time by anyone: a profile's address is public anyway.) null when it couldn't check. */
export async function usernameFree(raw: string): Promise<boolean | null> {
  const name = cleanUsername(raw)
  if (!name) return false
  try { return !(await getDoc(doc(db, 'usernames', name))).exists() } catch { return null }
}

/** The part of an email before the @ — none for Apple's "Hide My Email" relay addresses
 *  (x7k2q9…@privaterelay.appleid.com), which are random letters, not a name */
const emailName = (email: string | null | undefined) =>
  !email || /@privaterelay\.appleid\.com$/i.test(email) ? '' : email.split('@')[0]

/**
 * Makes sure the signed-in user has a profile (creating one with a free username the first
 * time) and keeps its name/photo in step with their account. Returns the profile.
 */
export async function ensureProfile(user: User): Promise<Profile> {
  const ref = doc(db, 'profiles', user.uid)
  const snap = await getDoc(ref)
  const typedName = takeWantedDisplayName()
  const displayName = user.displayName || typedName || emailName(user.email) || 'Collector'
  const photoURL = user.photoURL ?? ''
  if (snap.exists()) {
    const d = snap.data()
    // Profiles made before 2026-11-11 have no `privacy` saved. The app shows that as the default
    // (shared), but firestore.rules read it as not shared, so visitors saw "private" until the owner
    // flipped a switch. Write the default down the first time we see one without it.
    const missingPrivacy = !d.privacy || typeof d.privacy.cardex !== 'boolean' || typeof d.privacy.badges !== 'boolean'
    // The photo isn't copied again (Settings sets both; a photo staff took down must stay down)
    if (d.displayName !== displayName || missingPrivacy) {
      await updateDoc(ref, {
        displayName, displayNameLower: displayName.toLowerCase(), updatedAt: serverTimestamp(),
        ...(missingPrivacy && { privacy: { ...DEFAULT_PRIVACY, ...(d.privacy ?? {}) } }),
      })
    }
    return { ...(toProfile(user.uid, d) as Profile), displayName }
  }
  // The username they picked on the sign-up page (wantUsername), when it's still free; otherwise
  // one made from their name, with digits added if it's taken (they can change it in Settings)
  const wanted = takeWantedUsername()
  let base = slugify(user.displayName || typedName || '') || slugify(emailName(user.email)) || 'collector'
  if (base.length < 3) base = (base + 'collector').slice(0, 15)
  for (let attempt = wanted ? -1 : 0; attempt < 6; attempt++) {
    const username = attempt === -1 ? wanted! : attempt === 0 ? base : `${base}${Math.floor(Math.random() * (attempt < 3 ? 1000 : 100000))}`
    if ((await getDoc(doc(db, 'usernames', username))).exists()) continue
    const batch = writeBatch(db)
    batch.set(doc(db, 'usernames', username), { uid: user.uid })
    batch.set(ref, {
      uid: user.uid, username, displayName, displayNameLower: displayName.toLowerCase(), photoURL,
      privacy: DEFAULT_PRIVACY, // saved, not just assumed: firestore.rules read a missing one as private
      createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
    })
    try {
      await batch.commit()
      return { uid: user.uid, username, displayName, photoURL, bio: '', privacy: DEFAULT_PRIVACY, pinDisplay: toPinDisplay([]) }
    } catch {
      // Someone claimed it between the check and the write — try another.
    }
  }
  throw new Error('Could not create your profile')
}

export async function getProfile(uid: string): Promise<Profile | null> {
  const snap = await getDoc(doc(db, 'profiles', uid))
  return snap.exists() ? toProfile(uid, snap.data()) : null
}

/** A profile's shareable address: /u/{username} (falls back to /profile/{uid} without one). */
export function profilePath(uid: string, username?: string): string {
  return username ? `/u/${username}` : `/profile/${uid}`
}

/** Who holds a @username — their current one or a recent old one — or null if no one does. */
export async function resolveUsername(raw: string): Promise<string | null> {
  const name = raw.trim().replace(/^@/, '').toLowerCase()
  if (!USERNAME_RE.test(name)) return null
  const snap = await getDoc(doc(db, 'usernames', name))
  return snap.exists() ? (snap.data().uid as string) : null
}

// How many old usernames stay yours after renaming. While held, an old name still finds you
// (/u/{old} redirects) and no one else can take it and pose as you; older ones are released.
export const KEEP_OLD_USERNAMES = 3

/** Changes the user's @username. Throws a readable message if it's invalid or taken. */
export async function changeUsername(uid: string, oldName: string, raw: string): Promise<string> {
  const username = raw.trim().replace(/^@/, '').toLowerCase()
  if (!USERNAME_RE.test(username)) throw new Error('3–20 letters, numbers, _ or .')
  if (username === oldName) return username
  const claim = await getDoc(doc(db, 'usernames', username))
  // A name you still hold (one of your recent ones) can be switched back to.
  if (claim.exists() && claim.data().uid !== uid) throw new Error('That username is taken')

  // Newest first: the name you're leaving, then the ones before it — the most recent few are kept.
  const prev = ((await getDoc(doc(db, 'profiles', uid))).data()?.previousUsernames ?? []) as string[]
  const kept = Array.from(new Set([oldName, ...prev].filter((n) => n && n !== username))).slice(0, KEEP_OLD_USERNAMES)
  // Every name this account holds — so anything not kept is released, including leftovers from
  // before this limit existed.
  const held = await getDocs(query(collection(db, 'usernames'), where('uid', '==', uid)))

  const batch = writeBatch(db)
  if (!claim.exists()) batch.set(doc(db, 'usernames', username), { uid })
  for (const d of held.docs) {
    if (d.id !== username && !kept.includes(d.id)) batch.delete(d.ref)
  }
  batch.update(doc(db, 'profiles', uid), { username, previousUsernames: kept, updatedAt: serverTimestamp() })
  try {
    await batch.commit()
  } catch {
    throw new Error('That username is taken')
  }
  return username
}

/** People whose @username or name starts with `term` (up to 10, never the searcher). */
export async function searchProfiles(term: string, me: string): Promise<Profile[]> {
  const q = term.trim().replace(/^@/, '').toLowerCase()
  if (q.length < 2) return []
  const range = (field: string) =>
    getDocs(query(collection(db, 'profiles'), orderBy(field), startAt(q), endAt(q + ''), limit(10)))
  const [byName, byUser] = await Promise.all([range('displayNameLower'), range('username')])
  const out = new Map<string, Profile>()
  for (const d of [...byUser.docs, ...byName.docs]) {
    const p = toProfile(d.id, d.data())
    if (p && d.id !== me) out.set(d.id, p)
  }
  return Array.from(out.values()).slice(0, 10)
}

/** Your number of accepted friends, on your profile for visitors to see (FriendsProvider keeps it current) */
export async function updateFriendCount(uid: string, friendCount: number): Promise<void> {
  await updateDoc(doc(db, 'profiles', uid), { friendCount, updatedAt: serverTimestamp() })
}

/** When your newest card was added (ms), on your profile — friends' "new cards" dot reads it. */
export async function updateNewestCard(uid: string, newestCard: number): Promise<void> {
  await updateDoc(doc(db, 'profiles', uid), { newestCard, updatedAt: serverTimestamp() })
}

// "New cards" dots (2026-12-13): when you last opened each friend's Haven — private to you,
// users/{uid}/private/havenVisits = { [friendUid]: ms }. A friend's dot shows while their newest
// card (profiles.newestCard) is under 10 days old and newer than your last visit.
export const NEW_CARD_DAYS = 10
export function watchHavenVisits(uid: string, onChange: (visits: Record<string, number>) => void): () => void {
  return onSnapshot(doc(db, 'users', uid, 'private', 'havenVisits'),
    (snap) => onChange((snap.data() as Record<string, number> | undefined) ?? {}),
    (e) => console.error('Haven visits listener failed:', e))
}
export async function saveHavenVisit(uid: string, friendUid: string, at: number): Promise<void> {
  await setDoc(doc(db, 'users', uid, 'private', 'havenVisits'), { [friendUid]: at }, { merge: true })
}

/** Saves what the user curates on their profile: bio, what friends can see, and the pins on display. */
export async function updateProfileDetails(uid: string, patch: { bio?: string; privacy?: ProfilePrivacy; pinDisplay?: string[]; bannerPins?: string[]; galleryScene?: string }): Promise<void> {
  const data: Record<string, unknown> = { updatedAt: serverTimestamp() }
  // Trailing empty spots aren't saved (a free display saves 4 or fewer — fits firestore.rules either way)
  if (patch.pinDisplay) {
    const spots = toPinDisplay(patch.pinDisplay)
    let end = spots.length
    while (end > 0 && !spots[end - 1]) end--
    data.pinDisplay = spots.slice(0, end)
  }
  if (patch.bannerPins) data.bannerPins = toBannerPins(patch.bannerPins)
  if (patch.galleryScene !== undefined) data.galleryScene = patch.galleryScene.slice(0, 40)
  if (patch.bio !== undefined) data.bio = patch.bio.trim().slice(0, BIO_MAX)
  if (patch.privacy) data.privacy = { cardex: !!patch.privacy.cardex, badges: !!patch.privacy.badges, friends: patch.privacy.friends !== false }
  await updateDoc(doc(db, 'profiles', uid), data)
}

// ── Shared Cardex ───────────────────────────────────────────────────────────────────────────
// Only what the Cardex needs to show ownership — never prices, purchase dates or groups.

const SHARED_FIELDS = ['id', 'game', 'name', 'set', 'setCode', 'number', 'quantity', 'isFoil', 'apiId', 'imageUrl',
  'rarity', 'language', 'edition', 'finish', 'gradingCompany', 'grade', 'gradeTier', 'condition', 'nexus'] as const

export function toSharedCards(cards: Card[]): Record<string, unknown>[] {
  return cards.map((c) => {
    const out: Record<string, unknown> = {}
    for (const k of SHARED_FIELDS) if (c[k] !== undefined && c[k] !== '') out[k] = c[k]
    // The day it was added (no time) — a friend's Haven tags cards added in the last 10 days "New"
    // (ProfilePage isNewCard, 2026-12-13). Never the purchase date: no purchase info is shared.
    if (c.createdAt) out.createdAt = c.createdAt.slice(0, 10)
    return out
  })
}

export async function readSharedCardexRaw(uid: string): Promise<string | null> {
  const snap = await getDoc(doc(db, 'shared_cardex', uid))
  return snap.exists() ? String(snap.data().cards ?? '[]') : null
}

/** Writes the shared copy (stored as one JSON string — one small doc, ~150 bytes a card). */
export async function writeSharedCardex(uid: string, json: string): Promise<void> {
  await setDoc(doc(db, 'shared_cardex', uid), { cards: json, updatedAt: serverTimestamp() })
}

/**
 * A friend's shared cards, as Cards the Cardex can read. 'private' when they don't share it (or
 * you aren't friends), 'none' when they share it but haven't any cards yet.
 */
export async function loadFriendCardex(uid: string): Promise<Card[] | 'private'> {
  try {
    const raw = await readSharedCardexRaw(uid)
    if (raw === null) return []
    return (JSON.parse(raw) as Partial<Card>[]).map((c) => ({
      condition: 'near_mint', purchasePrice: 0, purchaseDate: '', quantity: 1, isFoil: false,
      ...c, game: c.game as Game,
    }) as Card)
  } catch {
    return 'private'
  }
}

// ── Friendships ─────────────────────────────────────────────────────────────────────────────

/** Live list of every friendship (pending or accepted) the user is part of. */
export function watchFriendships(me: string, onChange: (list: Friendship[]) => void, onError: (e: Error) => void): () => void {
  const sent = new Map<string, Friendship>()
  const received = new Map<string, Friendship>()
  const emit = () => onChange([...Array.from(sent.values()), ...Array.from(received.values())])
  const listen = (field: 'requester' | 'addressee', into: Map<string, Friendship>) =>
    onSnapshot(query(collection(db, 'friendships'), where(field, '==', me)), (snap) => {
      into.clear()
      for (const d of snap.docs) {
        const x = d.data()
        into.set(d.id, {
          id: d.id, requester: x.requester, addressee: x.addressee, status: x.status,
          createdAt: toMillis(x.createdAt), respondedAt: toMillis(x.respondedAt),
        })
      }
      emit()
    }, onError)
  const a = listen('requester', sent)
  const b = listen('addressee', received)
  return () => { a(); b() }
}

/** Someone's friends, as their profile cards (app/api/friends/list) — 'private' when they keep the list to friends */
export interface FriendListEntry { uid: string; username: string; displayName: string; photoURL: string }
export async function loadFriendList(uid: string): Promise<FriendListEntry[] | 'private'> {
  const res = await authFetch(`/api/friends/list?uid=${encodeURIComponent(uid)}`)
  if (res.status === 403) return 'private'
  if (!res.ok) throw new Error(`Friend list: ${res.status}`)
  return ((await res.json()) as { friends: FriendListEntry[] }).friends
}

export async function sendFriendRequest(me: string, them: string): Promise<void> {
  await setDoc(doc(db, 'friendships', pairId(me, them)), {
    users: [me, them].sort(), requester: me, addressee: them, status: 'pending',
    createdAt: serverTimestamp(),
  })
  notifyFriend(them, 'request')
}

export async function acceptFriendRequest(me: string, them: string): Promise<void> {
  await updateDoc(doc(db, 'friendships', pairId(me, them)), { status: 'accepted', respondedAt: serverTimestamp() })
  notifyFriend(them, 'accepted')
}

/** A push notification to the other person's phone (app/api/notify/friend — it checks the
 *  friendship itself). Fire and forget: a failed push never fails the request. */
function notifyFriend(them: string, kind: 'request' | 'accepted') {
  authFetch('/api/notify/friend', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ them, kind }),
  }).catch(() => {})
}

/** Decline, cancel or unfriend — all the same thing: the pair's doc goes away. */
export async function removeFriendship(me: string, them: string): Promise<void> {
  await deleteDoc(doc(db, 'friendships', pairId(me, them)))
}

// ── Invite links ────────────────────────────────────────────────────────────────────────────

/** Who an invite code belongs to, or null if it's unknown (reset or mistyped). */
export async function resolveInviteCode(code: string): Promise<string | null> {
  try {
    const snap = await getDoc(doc(db, 'invite_codes', code))
    return snap.exists() ? (snap.data().uid as string) : null
  } catch {
    return null
  }
}

// ── Your name and photo (Settings) ──────────────────────────────────────────────────────────
// Set on the sign-in account itself (Firebase Auth), which ensureProfile() copies onto the profile
// at every sign-in, AND on the profile now, so friends see it straight away. Photos live in Storage
// avatars/{uid}/ (storage.rules), shrunk to a 512 px square first.

export const NAME_MAX = 40

export async function updateNameAndPhoto(user: User, patch: { displayName?: string; photoURL?: string }): Promise<void> {
  const { updateProfile } = await import('firebase/auth')
  const data: Record<string, unknown> = { updatedAt: serverTimestamp() }
  const authPatch: { displayName?: string; photoURL?: string | null } = {}
  if (patch.displayName !== undefined) {
    const name = patch.displayName.trim().replace(/\s+/g, ' ').slice(0, NAME_MAX)
    if (name.length < 1) throw new Error('Your name can’t be empty')
    authPatch.displayName = name
    data.displayName = name
    data.displayNameLower = name.toLowerCase()
  }
  if (patch.photoURL !== undefined) {
    authPatch.photoURL = patch.photoURL || null // '' = no photo: your initials instead
    data.photoURL = patch.photoURL
  }
  await updateProfile(user, authPatch)
  await updateDoc(doc(db, 'profiles', user.uid), data)
}

/** A picked photo → a centred 512 px square (JPEG), uploaded; returns its address. */
export async function uploadProfilePhoto(uid: string, file: File): Promise<string> {
  const bmp = await createImageBitmap(file)
  const side = Math.min(bmp.width, bmp.height)
  const c = document.createElement('canvas')
  c.width = c.height = Math.min(512, side)
  c.getContext('2d')!.drawImage(bmp, (bmp.width - side) / 2, (bmp.height - side) / 2, side, side, 0, 0, c.width, c.height)
  bmp.close()
  const blob = await new Promise<Blob | null>((res) => c.toBlob(res, 'image/jpeg', 0.9))
  if (!blob) throw new Error('Couldn’t read that picture')
  const [{ ref, uploadBytes, getDownloadURL }, { appStorage }] = await Promise.all([import('firebase/storage'), import('./appStorage')])
  const r = ref(appStorage, `avatars/${uid}/photo-${Date.now()}.jpg`)
  await uploadBytes(r, blob, { contentType: 'image/jpeg' })
  return getDownloadURL(r)
}
