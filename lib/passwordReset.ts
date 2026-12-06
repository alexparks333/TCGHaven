import { serviceAccount, googleAccessToken } from '@/lib/pushServer'
import { sendPasswordResetMail, supportMailConfigured } from '@/lib/supportMail'

// "Forgot password?" sent by us (2026-12-06), so the email looks like TCG Haven's and its link opens
// our own page (/auth-action) — Firebase's console wouldn't save a custom action URL. Firebase still
// makes the one-time code: Identity Toolkit accounts:sendOobCode with returnOobLink (it returns the
// link instead of emailing it), signed in as the service account (FIREBASE_SERVICE_ACCOUNT — it
// needs the "Firebase Authentication Admin" role on top of its messaging one). We take the oobCode
// out of Firebase's link, put it on ours, and email it through Resend.
// Returns 'sent' (or 'sent' for an email with no account — callers must not tell the difference),
// or 'fallback' when this route can't (no service account / role / Resend): the sign-in page then
// asks Firebase to send its own email instead. docs/user-data.md "Forgot password".

const SITE = 'https://www.tcghaven.org'
const SCOPE = 'https://www.googleapis.com/auth/identitytoolkit'

// A light brake against using the form to flood someone's inbox (per server instance — Firebase
// also limits how often it makes codes): one email per address a minute, 10 per IP an hour.
const lastByEmail = new Map<string, number>()
const byIp = new Map<string, number[]>()

export type ResetResult = 'sent' | 'fallback' | 'slow-down'

export async function sendPasswordReset(emailRaw: string, ip: string): Promise<ResetResult> {
  const email = emailRaw.trim().toLowerCase()
  const now = Date.now()
  if (now - (lastByEmail.get(email) ?? 0) < 60_000) return 'sent' // quietly: one already went
  const recent = (byIp.get(ip) ?? []).filter((t) => now - t < 3_600_000)
  if (recent.length >= 10) return 'slow-down'

  const sa = serviceAccount()
  if (!sa || !supportMailConfigured()) return 'fallback'
  let token: string
  try { token = await googleAccessToken(sa, SCOPE) } catch { return 'fallback' }

  const res = await fetch(`https://identitytoolkit.googleapis.com/v1/projects/${sa.project_id}/accounts:sendOobCode`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ requestType: 'PASSWORD_RESET', email, returnOobLink: true }),
  })
  const data = await res.json().catch(() => ({})) as { oobLink?: string; error?: { message?: string } }
  if (!res.ok) {
    if (/EMAIL_NOT_FOUND|USER_NOT_FOUND/.test(data.error?.message ?? '')) { lastByEmail.set(email, now); return 'sent' }
    console.error('[password reset] sendOobCode:', res.status, data.error?.message)
    return 'fallback' // e.g. the role isn't granted yet
  }
  const code = data.oobLink ? new URL(data.oobLink).searchParams.get('oobCode') : null
  if (!code) return 'fallback'

  const link = `${SITE}/auth-action?mode=resetPassword&oobCode=${encodeURIComponent(code)}`
  const sent = await sendPasswordResetMail(email, link)
  if (!sent.ok) { console.error('[password reset] mail:', sent.error); return 'fallback' }
  lastByEmail.set(email, now)
  byIp.set(ip, [...recent, now])
  return 'sent'
}
