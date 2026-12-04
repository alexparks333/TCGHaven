import { NextResponse } from 'next/server'
import { addDoc, collection, doc, getDoc, serverTimestamp, updateDoc } from 'firebase/firestore'
import { db } from '@/lib/firebase/config'
import { ensureAdminAuth } from '@/lib/firebase/adminAuth'
import { callerUid, verifyAdminRequest } from '@/lib/firebase/verifyAdminRequest'
import { sendCollectorReplyEmail, sendTeamReplyEmail } from '@/lib/supportMail'
import { SUPPORT_LIMITS, SUPPORT_MAX_REPLIES, SUPPORT_TEAM_NAME, type SupportRequest } from '@/lib/support'

// POST { id, body, as: 'team' | 'collector', close? } — a reply on a support ticket (lib/support.ts
// replyToTicket). Only the server writes replies (support_requests/{id}/messages, as the bot), so it
// can check who's replying and email the other side:
//  - 'team': staff only (the staff portal's session). Emails the collector; `close` marks it Completed.
//  - 'collector': the ticket's own sender. Reopens it (Pending) and emails support@tcghaven.org.
// The email is best effort — the reply is saved either way. docs/support.md

export const dynamic = 'force-dynamic'

export async function POST(request: Request) {
  const input = await request.json().catch(() => null)
  const id = typeof input?.id === 'string' && /^[A-Za-z0-9]{1,40}$/.test(input.id) ? input.id : ''
  const body = typeof input?.body === 'string' ? input.body.trim().slice(0, SUPPORT_LIMITS.message) : ''
  const as = input?.as === 'team' ? 'team' : input?.as === 'collector' ? 'collector' : null
  const close = input?.close === true
  if (!id || !as || (!body && !(as === 'team' && close))) {
    return NextResponse.json({ error: 'Write a reply first.' }, { status: 400 })
  }

  let me: string | null
  if (as === 'team') {
    const denied = await verifyAdminRequest(request)
    if (denied) return denied
    me = await callerUid(request)
  } else {
    me = await callerUid(request)
    if (!me) return NextResponse.json({ error: 'Sign in first.' }, { status: 401 })
  }

  await ensureAdminAuth()
  const ref = doc(db, 'support_requests', id)
  const data = (await getDoc(ref)).data() as Omit<SupportRequest, 'id'> | undefined
  if (!data) return NextResponse.json({ error: 'That ticket doesn’t exist.' }, { status: 404 })
  if (as === 'collector' && data.uid !== me) return NextResponse.json({ error: 'That ticket isn’t yours.' }, { status: 403 })
  if ((data.replyCount ?? 0) >= SUPPORT_MAX_REPLIES) {
    return NextResponse.json({ error: `This ticket is full — please send a new one.` }, { status: 409 })
  }

  const ticket = { id, ...data } as SupportRequest
  const now = Date.now()
  if (body) {
    await addDoc(collection(db, 'support_requests', id, 'messages'), {
      from: as,
      name: as === 'team' ? SUPPORT_TEAM_NAME : (data.name || 'Collector').slice(0, SUPPORT_LIMITS.short),
      body,
      createdAt: serverTimestamp(),
    })
  }
  await updateDoc(ref, {
    ...(body ? { lastFrom: as, lastAt: now, replyCount: (data.replyCount ?? 0) + 1 } : {}),
    status: as === 'team' ? (close ? 'done' : 'open') : 'open',
  })

  let emailed = false
  if (body) {
    const r = as === 'team' ? await sendTeamReplyEmail(ticket, body, close) : await sendCollectorReplyEmail(ticket, body)
    emailed = r.ok
    if (!r.ok && r.error !== 'not set up') console.error('Support reply email failed:', r.error)
  }
  return NextResponse.json({ ok: true, emailed })
}
