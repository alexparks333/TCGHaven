'use client'

import { Avatar } from './Avatar'
import { useFriends } from './FriendsProvider'

/** A friend's photo in your Friends lists, with a small dot while they've added cards you haven't
 *  checked yet (last 10 days, since you last opened their Haven — FriendsProvider hasNewCards).
 *  No count, like an unread-message dot. Outside the Avatar: that one clips to its circle. */
export function FriendAvatar({ uid, name, photoURL, size }: { uid: string; name: string; photoURL?: string; size: number }) {
  const { hasNewCards } = useFriends()
  const dot = Math.max(8, Math.round(size * 0.26))
  return (
    <span className="relative inline-flex shrink-0">
      <Avatar seed={uid} name={name} photoURL={photoURL} size={size} />
      {hasNewCards(uid) && (
        <span
          title="New cards since your last visit"
          className="absolute top-0 right-0 rounded-full bg-emerald-600 ring-2 ring-slate-900"
          style={{ width: dot, height: dot }}
        />
      )}
    </span>
  )
}
