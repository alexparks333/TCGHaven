import { NextResponse } from 'next/server'
import { doc, getDoc, updateDoc } from 'firebase/firestore'
import { db } from '@/lib/firebase/config'
import { ensureAdminAuth } from '@/lib/firebase/adminAuth'
import { callerUid } from '@/lib/firebase/verifyAdminRequest'
import { sendSupportEmail, sendSupportReceipt, supportMailConfigured } from '@/lib/supportMail'
import type { SupportRequest } from '@/lib/support'

// POST { id } — the support page calls this right after saving a report (lib/support.ts). Never
// trusts the caller: the report must be theirs and fresh, and each report is emailed once
// (`emailedAt`). Emails support@tcghaven.org, then a "thank you for your ticket" to the collector's
// sign-in address (lib/supportMail.ts). docs/support.md

export const dynamic = 'force-dynamic'

const FRESH_MS = 10 * 60_000
const millis = (v: unknown) => (v as { toMillis?: () => number } | null)?.toMillis?.() ?? 0

// The sign-in email in the caller's ID token (already verified by callerUid). The receipt goes only here,
// never to the editable address on the report, so the form can't be used to email strangers.
function tokenEmail(request: Request): string | null {
  try {
    const token = (request.headers.get('authorization') || '').slice(7)
    const payload = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8'))
    return typeof payload.email === 'string' && /^[^\s@]+@[^\s@]+$/.test(payload.email) ? payload.email : null
  } catch { return null }
}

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
  // The collector's receipt — best effort: the team already has the report
  const to = tokenEmail(request)
  let receipt = false
  if (to) {
    const r = await sendSupportReceipt({ id, ...data } as SupportRequest, to)
    receipt = r.ok
    if (!r.ok) {
      console.error('Support receipt failed:', r.error)
      await updateDoc(ref, { receiptError: r.error ?? 'failed' }).catch(() => {})
    }
  }
  return NextResponse.json({ ok: true, sent: true, receipt })
}
