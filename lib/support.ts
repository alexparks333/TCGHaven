import { addDoc, collection, doc, getDocs, limit, orderBy, query, serverTimestamp, updateDoc, where, type Firestore, type Timestamp } from 'firebase/firestore'
import type { Game } from './types'

// Support: what collectors send from /support (components/pages/SupportPage.tsx) — a card missing
// from the catalog, or a question / bug report — saved to `support_requests/{id}` and read by staff
// in the staff portal's Support tab (components/admin/SupportInbox.tsx). Signed-in accounts only
// (firestore.rules: create your own, staff read and update); a signed-out visitor is pointed at the
// support email instead. docs/support.md.

export const SUPPORT_EMAIL = 'support@tcghaven.org'

// A report's ticket number: the first 6 characters of its id, upper-cased (#K7Q2XA). Shown on the
// thank-you screen, in both emails and in the staff Support tab; never changes, nothing to store.
export const ticketNumber = (id: string) => `#${id.slice(0, 6).toUpperCase()}`

export type SupportKind = 'missing-card' | 'general' | 'report'
export type SupportTopic = 'account' | 'bug' | 'billing' | 'other'
export type SupportStatus = 'open' | 'done'

export const SUPPORT_TOPICS: { id: SupportTopic; label: string; hint: string }[] = [
  { id: 'account', label: 'Account status', hint: 'Signing in, your profile, a ban or a block, deleting your account' },
  { id: 'bug', label: 'Bug report', hint: 'Something not working or looking wrong' },
  { id: 'billing', label: 'Billing & Premium', hint: 'Haven Premium, payments, a promo code' },
  { id: 'other', label: 'Something else', hint: 'Anything that isn’t above' },
]

// Reporting a collector (App Store guideline 1.2, 2026-12-05): a ticket of kind 'report' about
// another account's profile — the ⋯ menu on a profile or a friend (ReportDialog). Staff see it in the
// Support tab with links to the profile and to Accounts (ban, remove photo) and act within 24 hours.
export type ReportReason = 'photo' | 'name' | 'harassment' | 'spam' | 'other'
export const REPORT_REASONS: { id: ReportReason; label: string }[] = [
  { id: 'photo', label: 'Inappropriate profile photo' },
  { id: 'name', label: 'Offensive name, username or bio' },
  { id: 'harassment', label: 'Harassment or bullying' },
  { id: 'spam', label: 'Spam, scams or fake account' },
  { id: 'other', label: 'Something else' },
]
export const reportReasonLabel = (id?: string) => REPORT_REASONS.find((r) => r.id === id)?.label ?? 'Report'

/** What a ticket is about, in a few words — the pill in the lists and the emails */
export function ticketLabel(r: Pick<SupportRequest, 'kind' | 'topic' | 'reportedUsername'>): string {
  if (r.kind === 'missing-card') return 'Missing card'
  if (r.kind === 'report') return r.reportedUsername ? `Report · @${r.reportedUsername}` : 'Report'
  return SUPPORT_TOPICS.find((t) => t.id === r.topic)?.label ?? 'Help'
}

// Lengths the rules enforce too (firestore.rules support_requests) — keep the two in step
export const SUPPORT_LIMITS = { short: 120, message: 4000, photos: 10 } as const

export interface SupportRequest {
  id: string
  kind: SupportKind
  status: SupportStatus
  uid: string
  email: string          // where to answer (the account's email, editable)
  name: string           // the account's display name, for staff
  // missing card
  game?: Game
  setName?: string
  cardName?: string
  number?: string
  // general
  topic?: SupportTopic
  // report: who, and why (the message holds any details)
  reportedUid?: string
  reportedUsername?: string
  reason?: ReportReason
  message: string        // the details (a missing card's note may be empty)
  platform: 'app' | 'web'
  page?: string          // where it was sent from (a Cardex/Add Card search link), for context
  // Up to 10 pictures (2026-11-24): Storage paths support/{uid}/… — only staff can open them
  // (storage.rules); uploadSupportPhoto() before sending, supportPhotoUrl() in the staff inbox
  photos?: string[]
  createdAt?: Timestamp
  // The conversation (2026-12-04): replies live in support_requests/{id}/messages, written only by the
  // server (app/api/support/reply). These summarise the latest one, for the lists' "New reply" badges.
  lastFrom?: 'team' | 'collector'
  lastAt?: number        // ms
  replyCount?: number
}

/** One reply on a ticket — support_requests/{id}/messages/{mid} (the original report is the ticket itself) */
export interface SupportMessage {
  id: string
  from: 'team' | 'collector'
  name: string           // "TCG Haven Team" or the collector's name
  body: string
  createdAt?: Timestamp
}

export const SUPPORT_TEAM_NAME = 'TCG Haven Team'
export const SUPPORT_MAX_REPLIES = 60

export type NewSupportRequest = Omit<SupportRequest, 'id' | 'status' | 'createdAt' | 'lastFrom' | 'lastAt' | 'replyCount'>

const clip = (s: string | undefined, n: number) => (s ?? '').trim().slice(0, n)

/** Send a report (the collector's own account: `req.uid` must be theirs). Fields are trimmed to the
 *  rules' limits; empty optional fields are left out (Firestore rejects undefined). */
export async function sendSupportRequest(db: Firestore, req: NewSupportRequest): Promise<string> {
  const data: Record<string, unknown> = {
    kind: req.kind,
    status: 'open',
    uid: req.uid,
    email: clip(req.email, SUPPORT_LIMITS.short),
    name: clip(req.name, SUPPORT_LIMITS.short),
    message: clip(req.message, SUPPORT_LIMITS.message),
    platform: req.platform,
    createdAt: serverTimestamp(),
  }
  for (const k of ['setName', 'cardName', 'number', 'page'] as const) {
    const v = clip(req[k], SUPPORT_LIMITS.short)
    if (v) data[k] = v
  }
  if (req.kind === 'missing-card' && req.game) data.game = req.game
  if (req.kind === 'general' && req.topic) data.topic = req.topic
  if (req.kind === 'report') {
    data.reportedUid = req.reportedUid
    data.reportedUsername = clip(req.reportedUsername, SUPPORT_LIMITS.short)
    data.reason = req.reason ?? 'other'
  }
  const photos = (req.photos ?? []).filter((p) => p.startsWith(`support/${req.uid}/`)).slice(0, SUPPORT_LIMITS.photos)
  if (photos.length) data.photos = photos
  const ref = await addDoc(collection(db, 'support_requests'), data)
  // …and an email to support@tcghaven.org (app/api/support/notify — best effort: the report is saved
  // either way, and staff see it in the Support tab)
  import('./firebase/authFetch').then(({ authFetch }) => authFetch('/api/support/notify', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: ref.id }),
  })).catch(() => {})
  return ref.id
}

/** A picture for a report: shrunk to at most 2000px on its long side (a phone photo is often 5–10 MB),
 *  saved as a JPEG under support/{uid}/ (storage.rules: yours to add, under 10 MB, staff read). → its path */
export async function uploadSupportPhoto(uid: string, file: File): Promise<string> {
  const bmp = await createImageBitmap(file)
  const scale = Math.min(1, 2000 / Math.max(bmp.width, bmp.height))
  const c = document.createElement('canvas')
  c.width = Math.round(bmp.width * scale)
  c.height = Math.round(bmp.height * scale)
  c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height)
  bmp.close()
  const blob = await new Promise<Blob | null>((res) => c.toBlob(res, 'image/jpeg', 0.85))
  if (!blob) throw new Error('Couldn’t read that picture')
  const [{ ref, uploadBytes }, { appStorage }] = await Promise.all([import('firebase/storage'), import('./firebase/appStorage')])
  const path = `support/${uid}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.jpg`
  await uploadBytes(ref(appStorage, path), blob, { contentType: 'image/jpeg' })
  return path
}

/** Staff: a report picture's address (the staff portal's own Storage sign-in — only staff may read them) */
export async function supportPhotoUrl(path: string): Promise<string> {
  const [{ ref, getDownloadURL }, { staffStorage }] = await Promise.all([import('firebase/storage'), import('./firebase/staff')])
  return getDownloadURL(ref(staffStorage, path))
}

/** Staff: the newest reports first */
export async function loadSupportRequests(db: Firestore, max = 300): Promise<SupportRequest[]> {
  const snap = await getDocs(query(collection(db, 'support_requests'), orderBy('createdAt', 'desc'), limit(max)))
  return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<SupportRequest, 'id'>) }))
}

/** The collector's own reports, newest first (rules: a report's sender may read it). Sorted here, so
 *  the query needs no composite index. */
export async function loadMySupportRequests(db: Firestore, uid: string, max = 50): Promise<SupportRequest[]> {
  const snap = await getDocs(query(collection(db, 'support_requests'), where('uid', '==', uid), limit(max)))
  const at = (r: SupportRequest) => r.createdAt?.toMillis?.() ?? Date.now()
  return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<SupportRequest, 'id'>) })).sort((a, b) => at(b) - at(a))
}

/** A ticket's replies, oldest first. Readable by staff and by the ticket's sender (firestore.rules). */
export async function loadSupportMessages(db: Firestore, id: string): Promise<SupportMessage[]> {
  const snap = await getDocs(query(collection(db, 'support_requests', id, 'messages'), orderBy('createdAt', 'asc'), limit(SUPPORT_MAX_REPLIES + 5)))
  return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<SupportMessage, 'id'>) }))
}

/** Reply on a ticket through the server (it saves the reply and emails the other side).
 *  as 'collector' — the sender, from /support (their own session). as 'team' — staff, from the staff
 *  portal's Support tab (its session); `close` marks the ticket Completed in the same step. */
export async function replyToTicket(id: string, body: string, as: 'team' | 'collector', close = false): Promise<void> {
  const { authFetch, adminFetch } = await import('./firebase/authFetch')
  const send = as === 'team' ? adminFetch : authFetch
  const res = await send('/api/support/reply', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ id, body: body.trim().slice(0, SUPPORT_LIMITS.message), as, close }),
  })
  if (!res.ok) throw new Error((await res.json().catch(() => null))?.error ?? 'That didn’t send — try again.')
}

/** Staff: mark a report done (or open again) */
export async function setSupportStatus(db: Firestore, id: string, status: SupportStatus): Promise<void> {
  await updateDoc(doc(db, 'support_requests', id), { status })
}
