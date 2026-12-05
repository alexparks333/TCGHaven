import { collection, deleteDoc, doc, onSnapshot, serverTimestamp, setDoc } from 'firebase/firestore'
import { db } from './config'
import { pairId } from './friends'

// Blocking (App Store guideline 1.2, 2026-12-05): users/{me}/blocked/{them}, the blocker's own —
// nobody else can read it. Blocking ends any friendship or request between the two, and
// firestore.rules refuses a new friend request either way while it stands. Their profile shows a
// "You blocked …" notice instead of their Haven (ProfilePage), and they drop out of search.
// docs/community-and-badges.md "Report & block".

export interface BlockedEntry { uid: string; username: string; at: number }

export function watchBlocked(me: string, onChange: (list: BlockedEntry[]) => void): () => void {
  return onSnapshot(collection(db, 'users', me, 'blocked'), (snap) => {
    onChange(snap.docs.map((d) => ({
      uid: d.id,
      username: String(d.data().username ?? ''),
      at: (d.data().at as { toMillis?: () => number } | null)?.toMillis?.() ?? 0,
    })))
  }, (e) => { console.error('Blocked list failed:', e); onChange([]) })
}

export async function blockUser(me: string, them: string, username: string): Promise<void> {
  await setDoc(doc(db, 'users', me, 'blocked', them), { username, at: serverTimestamp() })
  // any friendship or request between the two (theirs to delete as one of the pair)
  await deleteDoc(doc(db, 'friendships', pairId(me, them))).catch(() => {})
}

export async function unblockUser(me: string, them: string): Promise<void> {
  await deleteDoc(doc(db, 'users', me, 'blocked', them))
}
