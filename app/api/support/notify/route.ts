import { NextResponse } from 'next/server'
import { doc, getDoc, updateDoc } from 'firebase/firestore'
import { db } from '@/lib/firebase/config'
import { ensureAdminAuth } from '@/lib/firebase/adminAuth'
import { callerUid } from '@/lib/firebase/verifyAdminRequest'
import { sendSupportEmail, supportMailConfigured } from '@/lib/supportMail'
import type { SupportRequest } from '@/lib/support'

// POST { id } — the support page calls this right after saving a report (lib/support.ts). Never
// trusts the caller: the report must be theirs and fresh, and each report is emailed once
// (`emailedAt`). Emails support@tcghaven.org (lib/supportMail.ts). docs/support.md

export const dynamic = 'force-dynamic'

const FRESH_MS = 10 * 60_000
const millis = (v: unknown) => (v as { toMillis?: () => number } | null)?.toMillis?.() ?? 0

export async function POST(request: Request) {
  const me = await callerUid(request)
  if (!me) return NextResponse.json({ error: 'Sign in first' }, { status: 401 })
  const body = await request.json().catch(() => null)
  const id = typeof body?.id === 'string' && /^[A-Za-z0-9]{1,40}$/.test(body.id) ? body.id : ''
  if (!id) return NextResponse.json({ error: 'Expected { id }' }, { status: 400 })
  if (!supportMailConfigured()) return NextResponse.json({ ok: true, sent: false, reason: 'not set up' })

  await ensureAdminAuth()
  const ref = doc(db, 'support_requests', id)
  const data = (await getDoc(ref)).data()
  if (!data || data.uid !== me || Date.now() - millis(data.createdAt) > FRESH_MS) {
    return NextResponse.json({ ok: true, sent: false, reason: 'no such report' })
  }
  if (data.emailedAt) return NextResponse.json({ ok: true, sent: false, reason: 'already sent' })
  // Claimed before sending, so two calls at once can't both send
  await updateDoc(ref, { emailedAt: Date.now() })
  const result = await sendSupportEmail({ id, ...data } as SupportRequest)
  if (!result.ok) {
    console.error('Support email failed:', result.error)
    await updateDoc(ref, { emailedAt: null, emailError: result.error ?? 'failed' }).catch(() => {})
    return NextResponse.json({ ok: false, sent: false }, { status: 502 })
  }
  return NextResponse.json({ ok: true, sent: true })
}
