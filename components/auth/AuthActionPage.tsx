'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { AlertCircle, CheckCircle2, Loader2 } from 'lucide-react'
import { verifyPasswordResetCode, confirmPasswordReset } from 'firebase/auth'
import { auth } from '@/lib/firebase/config'
import { PasswordInput } from '@/components/auth/PasswordInput'
import { LogoFrames } from '@/components/LogoFrames'

// Where Firebase's account emails link to (2026-12-06) — set as the "action URL" in Firebase console →
// Authentication → Templates (it's one address for every template). "Reset your password" is done
// here in the TCGHaven look; any other kind of link (email sign-in, email verification, email change)
// is passed on unchanged to Firebase's own handler, which keeps working exactly as before.
// Stands alone, like /privacy (ClientWrapper). docs/user-data.md "Forgot password".

const FIREBASE_HANDLER = `https://${process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN || 'tcghaven-85a34.firebaseapp.com'}/__/auth/action`

type Stage = 'checking' | 'form' | 'saving' | 'done' | 'bad-link'

export default function AuthActionPage() {
  const params = useSearchParams()
  const mode = params.get('mode')
  const code = params.get('oobCode') ?? ''
  const [stage, setStage] = useState<Stage>('checking')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState('')
  const mismatch = confirm.length >= password.length && confirm.length > 0 && confirm !== password

  useEffect(() => {
    if (mode !== 'resetPassword') {
      // Not ours to handle — hand the whole link to Firebase's page
      window.location.replace(`${FIREBASE_HANDLER}${window.location.search}`)
      return
    }
    if (!code) { setStage('bad-link'); return }
    verifyPasswordResetCode(auth, code)
      .then((e) => { setEmail(e); setStage('form') })
      .catch(() => setStage('bad-link'))
  }, [mode, code])

  async function save(e: React.FormEvent) {
    e.preventDefault()
    setError('')
    if (password.length < 6) { setError('Password must be at least 6 characters.'); return }
    if (confirm !== password) { setError('The two passwords don’t match.'); return }
    setStage('saving')
    try {
      await confirmPasswordReset(auth, code, password)
      setStage('done')
    } catch (err) {
      const c = (err as { code?: string })?.code ?? ''
      if (c === 'auth/weak-password') { setError('Please choose a stronger password.'); setStage('form') }
      else setStage('bad-link')
    }
  }

  return (
    <div className="h-dvh overflow-y-auto">
     <div className="min-h-full flex items-center justify-center px-4 py-10">
      <div className="w-full max-w-sm">
        <div className="flex flex-col items-center mb-8">
          <LogoFrames playing hold={30} sprite="/logo-sprite.webp" className="w-28 h-28 mb-3 drop-shadow-xl" />
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <h1><img src="/logo-text.webp" alt="TCGHaven" className="w-56 h-auto object-contain" /></h1>
          <p className="text-slate-500 text-sm mt-1">
            {stage === 'done' ? 'Your password is changed' : 'Choose a new password'}
          </p>
        </div>

        {stage === 'checking' && (
          <div className="flex justify-center py-6"><Loader2 size={22} className="animate-spin text-slate-500" /></div>
        )}

        {(stage === 'form' || stage === 'saving') && (
          <form onSubmit={save} className="flex flex-col gap-3">
            <p className="text-sm text-slate-400 text-center">
              for <b className="text-ink break-all">{email}</b>
            </p>
            {/* Lets password managers (and iCloud Keychain) save it against the right account */}
            <input type="email" value={email} readOnly autoComplete="username" hidden />
            <PasswordInput value={password} onChange={setPassword} placeholder="New password (min 6 characters)" autoComplete="new-password" />
            <PasswordInput value={confirm} onChange={setConfirm} placeholder="Type it again" autoComplete="new-password" invalid={mismatch} />
            {error && (
              <div className="flex items-center gap-2 text-red-600 bg-red-100/40 border border-red-200 rounded-xl px-3 py-2 text-xs">
                <AlertCircle size={14} className="shrink-0" />{error}
              </div>
            )}
            <button type="submit" disabled={stage === 'saving'}
              className="w-full bg-violet-600 hover:bg-violet-500 disabled:opacity-60 text-white font-medium py-2.5 px-4 rounded-xl transition-colors text-sm flex items-center justify-center gap-2">
              {stage === 'saving' && <Loader2 size={16} className="animate-spin" />}
              Save new password
            </button>
          </form>
        )}

        {stage === 'done' && (
          <div className="flex flex-col gap-3">
            <p className="flex gap-2 text-sm text-slate-300 bg-slate-900 border border-slate-800 rounded-xl px-3 py-3">
              <CheckCircle2 size={18} className="shrink-0 text-emerald-600 mt-0.5" />
              <span>All set. Sign in with <b className="text-ink break-all">{email}</b> and your new password.</span>
            </p>
            <Link href="/login" className="w-full bg-violet-600 hover:bg-violet-500 text-white font-medium py-2.5 px-4 rounded-xl transition-colors text-sm text-center">
              Sign in
            </Link>
          </div>
        )}

        {stage === 'bad-link' && (
          <div className="flex flex-col gap-3">
            <p className="flex gap-2 text-sm text-slate-300 bg-slate-900 border border-slate-800 rounded-xl px-3 py-3">
              <AlertCircle size={18} className="shrink-0 text-red-600 mt-0.5" />
              <span>This link has expired or was already used. Reset links work once, for about an hour — ask for a new one from the sign-in page.</span>
            </p>
            <Link href="/login" className="w-full bg-violet-600 hover:bg-violet-500 text-white font-medium py-2.5 px-4 rounded-xl transition-colors text-sm text-center">
              Back to sign in
            </Link>
          </div>
        )}
      </div>
     </div>
    </div>
  )
}
