import {
  collection, doc, getDocs, query, where, limit, writeBatch, type DocumentReference,
} from 'firebase/firestore'
import {
  type User, EmailAuthProvider, reauthenticateWithCredential, reauthenticateWithPopup, deleteUser,
  sendSignInLinkToEmail, isSignInWithEmailLink, checkActionCode, ActionCodeOperation, GoogleAuthProvider,
  OAuthProvider, revokeAccessToken,
} from 'firebase/auth'
import { inApp, nativeGoogleIdToken, nativeAppleCredential, nativeRevokeApple } from '../nativeApp'
import { auth, db, googleProvider, appleProvider, ADMIN_UID } from './config'

// Delete my account (Settings) — required for the App Store (apps with sign-up must offer it).
// Runs as the user (this app has no server admin SDK), so firestore.rules must let an owner delete
// each of these. Everything a collector has, and nothing anyone else has:
//   users/{uid}/…            every folder below (cards, sold, deleted, collections, settings, blocked,
//                            and the unread legacy priceHistory / purchases)
//   friendships              every pair they're in, sent or received
//   shared_cardex/{uid}, shared_badges/{uid}, usernames they hold, profiles/{uid}
//   the sign-in itself (Firebase Auth) — last
//
// Two factors before anything is deleted (2026-11-04): Settings only emails a confirmation link
// (sendDeleteEmail); the link's page (/confirm-delete) checks it was sent to this account's inbox
// and asked for on this device in the last hour (checkDeleteLink), then needs the password, Google
// or Apple sign-in again (confirmIdentity) right before deleting. An Apple sign-in is also revoked
// with Apple, as App Review requires (guideline 5.1.1(v)) — the re-sign-in hands over what revokes it.
// Old invite_codes can't be found by owner (rules forbid listing); they map a code to a uid that
// no longer exists, which /invite already treats as not found.

const USER_FOLDERS = ['cards', 'soldCards', 'deletedCards', 'collections', 'settings', 'priceHistory', 'purchases', 'blocked']

// The request, kept on the device that asked: the link only works there, within the hour
const REQUEST_KEY = 'tcghaven-delete-request'
const REQUEST_MS = 60 * 60 * 1000

export async function sendDeleteEmail(user: User): Promise<void> {
  if (!user.email) throw new Error('This account has no email address to confirm with.')
  await sendSignInLinkToEmail(auth, user.email, { url: `${window.location.origin}/confirm-delete`, handleCodeInApp: true })
  try { localStorage.setItem(REQUEST_KEY, JSON.stringify({ uid: user.uid, at: Date.now() })) } catch { /* blocked — the link page says so */ }
}

export function cancelDeleteRequest() {
  try { localStorage.removeItem(REQUEST_KEY) } catch { /* nothing kept */ }
}

/** null = the link is good for deleting this account; otherwise why not, in words */
export async function checkDeleteLink(user: User, href: string): Promise<string | null> {
  if (!isSignInWithEmailLink(auth, href)) return 'This isn’t a confirmation link. Start again from Settings → Delete account.'
  let req: { uid?: string; at?: number } | null = null
  try { req = JSON.parse(localStorage.getItem(REQUEST_KEY) ?? 'null') } catch { /* unreadable — treated as none */ }
  if (!req || req.uid !== user.uid) return 'Open this link on the same device (and browser) where you asked to delete your account.'
  if (Date.now() - (req.at ?? 0) > REQUEST_MS) return 'This link has expired. Start again from Settings → Delete account.'
  const code = new URL(href).searchParams.get('oobCode') ?? ''
  try {
    const info = await checkActionCode(auth, code)
    if (info.operation !== ActionCodeOperation.EMAIL_SIGNIN) return 'This isn’t a confirmation link. Start again from Settings → Delete account.'
    if ((info.data.email ?? '').toLowerCase() !== (user.email ?? '').toLowerCase()) return 'This link was sent to a different account’s email.'
  } catch {
    return 'This link has expired or was already used. Start again from Settings → Delete account.'
  }
  return null
}

export type DeleteStep = 'confirming' | 'profile' | 'friends' | 'collection' | 'account'

export function canDeleteAccount(user: User): string | null {
  if (ADMIN_UID && user.uid === ADMIN_UID) return 'The Owner account runs the staff portal and can’t be deleted here.'
  return null
}

/** How this account signs in, for the delete pages' wording and confirmIdentity */
export function signInKind(user: User): 'password' | 'apple' | 'google' {
  if (user.providerData.some((p) => p.providerId === 'password')) return 'password'
  if (user.providerData.some((p) => p.providerId === 'apple.com')) return 'apple'
  return 'google'
}

/** Tells Apple to forget this account's Sign in with Apple — run right before the account goes */
export type RevokeApple = () => Promise<void>

/** Signs the user in again (Firebase only deletes a sign-in made in the last few minutes). Done
 *  first, so a wrong password or a closed popup leaves everything as it was. For an Apple account,
 *  returns what revokes its Apple sign-in (pass it to deleteAccount). */
export async function confirmIdentity(user: User, password?: string): Promise<RevokeApple | null> {
  const kind = signInKind(user)
  if (kind === 'password') {
    if (!password) throw new Error('Enter your password.')
    await reauthenticateWithCredential(user, EmailAuthProvider.credential(user.email ?? '', password))
  } else if (kind === 'apple') {
    if (inApp()) {
      // Apple's sheet, also signing in the native session the revoke goes through (lib/nativeApp.ts)
      const apple = await nativeAppleCredential(true)
      if (!apple) throw Object.assign(new Error('Apple sign-in was closed.'), { code: 'auth/popup-closed-by-user' })
      try {
        await reauthenticateWithCredential(user, new OAuthProvider('apple.com').credential({ idToken: apple.idToken, rawNonce: apple.rawNonce }))
      } catch (e) {
        await nativeRevokeApple(null).catch(() => {}) // only ends the native session
        throw e
      }
      return () => nativeRevokeApple(apple.authorizationCode)
    }
    const result = await reauthenticateWithPopup(user, appleProvider)
    const token = OAuthProvider.credentialFromResult(result)?.accessToken
    return token ? () => revokeAccessToken(auth, token) : null
  } else if (inApp()) {
    // the iPhone app: Google's native sheet (its web popup is blocked there)
    const idToken = await nativeGoogleIdToken()
    if (!idToken) throw Object.assign(new Error('Google sign-in was closed.'), { code: 'auth/popup-closed-by-user' })
    await reauthenticateWithCredential(user, GoogleAuthProvider.credential(idToken))
  } else {
    await reauthenticateWithPopup(user, googleProvider)
  }
  return null
}

export async function deleteAccount(user: User, onStep: (s: DeleteStep) => void, revokeApple?: RevokeApple | null): Promise<void> {
  const blocked = canDeleteAccount(user)
  if (blocked) throw new Error(blocked)
  const uid = user.uid

  // The profile first: its batch is all-or-nothing, so if it's refused (say the rules that allow
  // it aren't live) nothing at all has been deleted yet
  onStep('profile')
  const names = await getDocs(query(collection(db, 'usernames'), where('uid', '==', uid)))
  await deleteRefs([
    ...names.docs.map((d) => d.ref),
    doc(db, 'shared_cardex', uid),
    doc(db, 'shared_badges', uid),
    doc(db, 'profiles', uid),
    doc(db, 'push_devices', uid), // this account's phones for push notifications (lib/push.ts)
  ])

  onStep('friends')
  for (const field of ['requester', 'addressee'] as const) {
    const snap = await getDocs(query(collection(db, 'friendships'), where(field, '==', uid)))
    await deleteRefs(snap.docs.map((d) => d.ref))
  }

  onStep('collection')
  for (const folder of USER_FOLDERS) await deleteAll(collection(db, 'users', uid, folder))

  onStep('account')
  // The shared copies again, right before the sign-in goes: the app keeps them up to date in the
  // background, and one written in the last moments would otherwise be left behind for good.
  // Also the usage summary and the last 91 days of activity (lib/usage.ts — the app can't list
  // its own activity docs, so each day's id is deleted; a day with none is simply a no-op).
  const days = Array.from({ length: 92 }, (_, i) => new Date(Date.now() - i * 86_400_000).toISOString().slice(0, 10))
  await deleteRefs([
    doc(db, 'shared_cardex', uid), doc(db, 'shared_badges', uid), doc(db, 'user_stats', uid),
    ...days.map((d) => doc(db, 'usage_days', `${d}_${uid}`)),
  ])
  // Apple forgets the sign-in (while the account still exists — the revoke needs it). Never blocks
  // the deletion: everything else is already gone, and the person asked for that.
  if (revokeApple) await revokeApple().catch((e) => console.warn('Revoking the Apple sign-in failed:', e))
  await deleteUser(auth.currentUser ?? user)
  // This device's copies kept per account (badges, prices, seen requests — keys carry the uid).
  // The inventory copy is cleared by AuthProvider when the sign-in ends.
  try {
    for (const k of Object.keys(localStorage)) if (k.includes(uid)) localStorage.removeItem(k)
  } catch { /* storage blocked — nothing kept */ }
  cancelDeleteRequest()
}

// A whole folder, a page at a time (a batch holds at most 500 writes)
async function deleteAll(col: ReturnType<typeof collection>) {
  for (;;) {
    const snap = await getDocs(query(col, limit(400)))
    if (snap.empty) return
    await deleteRefs(snap.docs.map((d) => d.ref))
  }
}

async function deleteRefs(refs: DocumentReference[]) {
  for (let i = 0; i < refs.length; i += 400) {
    const batch = writeBatch(db)
    refs.slice(i, i + 400).forEach((r) => batch.delete(r))
    await batch.commit()
  }
}
