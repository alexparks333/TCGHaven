import { NextResponse } from 'next/server'
import { sendPasswordReset } from '@/lib/passwordReset'

// POST { email } — the sign-in page's "Forgot password?" (lib/passwordReset.ts). Never says whether
// the email has an account. { result: 'fallback' } = the page sends Firebase's own email instead.
export const dynamic = 'force-dynamic'

export async function POST(request: Request) {
  const body = await request.json().catch(() => null)
  const email = typeof body?.email === 'string' ? body.email : ''
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
    return NextResponse.json({ error: 'Please enter a valid email address.' }, { status: 400 })
  }
  const ip = (request.headers.get('x-forwarded-for') ?? '').split(',')[0].trim() || 'unknown'
  try {
    return NextResponse.json({ result: await sendPasswordReset(email, ip) })
  } catch (err) {
    console.error('[password reset]', err)
    return NextResponse.json({ result: 'fallback' })
  }
}
