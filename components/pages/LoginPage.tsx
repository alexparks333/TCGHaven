'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { Mail, AlertCircle, Loader2, CheckCircle2, ArrowLeft } from 'lucide-react'
import { sendPasswordResetEmail } from 'firebase/auth'
import { auth } from '@/lib/firebase/config'
import { PasswordInput } from '@/components/auth/PasswordInput'
import { useAuth } from '@/components/auth/AuthProvider'
import { afterSignIn, nextQuery } from '@/lib/authRedirect'
import { friendlyAuthError } from '@/lib/auth-errors'
import { LogoFrames } from '@/components/LogoFrames'
import { AppleButton } from '@/components/auth/AppleButton'

export default function LoginPage() {
  const { signIn, signInWithGoogle, signInWithApple } = useAuth()
  const router = useRouter()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [googleLoading, setGoogleLoading] = useState(false)
  const [appleLoading, setAppleLoading] = useState(false)
  // "Forgot password?" (2026-12-06): our server emails the reset link (lib/passwordReset.ts — TCG Haven's
  // look, opens /auth-action); if it can't, Firebase sends its own (its "Password reset" template). Same message whether or not the email has an account,
  // so the form can't be used to find out who's signed up.
  const [resetting, setResetting] = useState(false)
  const [resetSent, setResetSent] = useState(false)

  async function handleReset(e: React.FormEvent) {
    e.preventDefault()
    setError('')
    setLoading(true)
    try {
      // Our own email first (TCG Haven look, link to /auth-action — app/api/auth/reset); Firebase's
      // plain one if our server can't send it
      const res = await fetch('/api/auth/reset', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: email.trim() }) })
      const data = await res.json().catch(() => ({})) as { result?: string; error?: string }
      if (!res.ok) { setError(data.error || 'Couldn’t send the email. Please try again.'); return }
      if (data.result === 'slow-down') { setError('Too many requests. Please try again later.'); return }
      if (data.result !== 'sent') await sendPasswordResetEmail(auth, email.trim(), { url: `${window.location.origin}/login` })
      setResetSent(true)
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code
      if (code === 'auth/user-not-found') setResetSent(true)
      else setError(friendlyAuthError(err))
    } finally {
      setLoading(false)
    }
  }

  function showReset(on: boolean) {
    setResetting(on); setResetSent(false); setError('')
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError('')
    setLoading(true)
    try {
      await signIn(email, password)
      router.replace(afterSignIn())
    } catch (err: unknown) {
      setError(friendlyAuthError(err))
    } finally {
      setLoading(false)
    }
  }

  async function handleGoogle() {
    setError('')
    setGoogleLoading(true)
    try {
      await signInWithGoogle()
      router.replace(afterSignIn())
    } catch (err: unknown) {
      setError(friendlyAuthError(err))
    } finally {
      setGoogleLoading(false)
    }
  }

  async function handleApple() {
    setError('')
    setAppleLoading(true)
    try {
      await signInWithApple()
      router.replace(afterSignIn())
    } catch (err: unknown) {
      setError(friendlyAuthError(err))
    } finally {
      setAppleLoading(false)
    }
  }

  return (
    <div className="min-h-[calc(100dvh-env(safe-area-inset-bottom)-6.75rem)] md:min-h-[calc(100dvh-4rem)] phoneland:min-h-[calc(100dvh-3rem)] flex items-center justify-center px-4">
      {/* The visible height minus <main>'s own padding (ClientWrapper: pt-5 + the bottom-nav room on a phone,
          pt-8/pb-8 on a computer) — min-h-screen (100vh) was taller than the iPhone's visible area, so the
          form sat below centre and the page always scrolled a little (2026-12-07) */}
      <div className="w-full max-w-sm">
        {/* Logo */}
        <div className="flex flex-col items-center mb-8">
          {/* The doorway, looping (20 → 0 → 20, a 1s rest) — components/LogoFrames.tsx */}
          <LogoFrames playing hold={30} sprite="/logo-sprite.webp" className="w-28 h-28 mb-3 drop-shadow-xl" />
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <h1><img src="/logo-text.webp" alt="TCGHaven" className="w-56 h-auto object-contain" /></h1>
          <p className="text-slate-500 text-sm mt-1">Sign in to your collection</p>
        </div>

        <AppleButton onClick={handleApple} loading={appleLoading} disabled={googleLoading} />

        {/* Google */}
        <button
          onClick={handleGoogle}
          disabled={googleLoading}
          className="w-full flex items-center justify-center gap-3 bg-white hover:bg-slate-950 text-ink font-medium py-2.5 px-4 rounded-xl transition-colors mb-4 text-sm disabled:opacity-60"
        >
          {googleLoading ? (
            <Loader2 size={16} className="animate-spin" />
          ) : (
            <svg width="18" height="18" viewBox="0 0 18 18">
              <path fill="#4285F4" d="M17.64 9.2c0-.637-.057-1.251-.164-1.84H9v3.481h4.844c-.209 1.125-.843 2.078-1.796 2.717v2.258h2.908c1.702-1.567 2.684-3.875 2.684-6.615z"/>
              <path fill="#34A853" d="M9 18c2.43 0 4.467-.806 5.956-2.18l-2.908-2.259c-.806.54-1.837.86-3.048.86-2.344 0-4.328-1.584-5.036-3.711H.957v2.332A8.997 8.997 0 0 0 9 18z"/>
              <path fill="#FBBC05" d="M3.964 10.71A5.41 5.41 0 0 1 3.682 9c0-.593.102-1.17.282-1.71V4.958H.957A8.996 8.996 0 0 0 0 9c0 1.452.348 2.827.957 4.042l3.007-2.332z"/>
              <path fill="#EA4335" d="M9 3.58c1.321 0 2.508.454 3.44 1.345l2.582-2.58C13.463.891 11.426 0 9 0A8.997 8.997 0 0 0 .957 4.958L3.964 7.29C4.672 5.163 6.656 3.58 9 3.58z"/>
            </svg>
          )}
          Continue with Google
        </button>

        {/* Divider */}
        <div className="flex items-center gap-3 mb-4">
          <div className="flex-1 h-px bg-slate-800" />
          <span className="text-slate-600 text-xs">or</span>
          <div className="flex-1 h-px bg-slate-800" />
        </div>

        {resetting ? (
          resetSent ? (
            <div className="flex flex-col gap-3">
              <div className="flex flex-col items-center gap-1 text-center bg-slate-900 border border-slate-800 rounded-xl px-4 py-4">
                <CheckCircle2 size={22} className="text-emerald-600 mb-1" />
                <p className="text-sm font-semibold text-ink">Check your email</p>
                <p className="text-sm text-slate-400">We sent a reset link to</p>
                <p className="max-w-full truncate text-sm font-semibold text-ink" title={email.trim()}>{email.trim()}</p>
                <p className="text-xs text-slate-500 mt-1">Not there in a minute? Check spam.</p>
              </div>
              <button type="button" onClick={() => showReset(false)} className="w-full bg-violet-600 hover:bg-violet-500 text-white font-medium py-2.5 px-4 rounded-xl transition-colors text-sm">
                Back to sign in
              </button>
            </div>
          ) : (
            <form onSubmit={handleReset} className="flex flex-col gap-3">
              <p className="text-sm text-slate-400">Enter the email you signed up with and we’ll send you a link to choose a new password.</p>
              <div className="relative">
                <Mail size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
                <input
                  type="email"
                  required
                  autoFocus
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="Email address"
                  autoComplete="email"
                  className="w-full bg-slate-900 border border-slate-800 rounded-xl pl-9 pr-4 py-2.5 text-sm text-ink placeholder-slate-500 focus:outline-none focus:border-violet-600 transition-colors"
                />
              </div>
              {error && (
                <div className="flex items-center gap-2 text-red-600 bg-red-100/40 border border-red-200 rounded-xl px-3 py-2 text-xs">
                  <AlertCircle size={14} className="shrink-0" />
                  {error}
                </div>
              )}
              <button
                type="submit"
                disabled={loading}
                className="w-full bg-violet-600 hover:bg-violet-500 disabled:opacity-60 text-white font-medium py-2.5 px-4 rounded-xl transition-colors text-sm flex items-center justify-center gap-2"
              >
                {loading ? <Loader2 size={16} className="animate-spin" /> : null}
                Send reset link
              </button>
              <button type="button" onClick={() => showReset(false)} className="flex items-center justify-center gap-1.5 text-xs font-medium text-slate-500 hover:text-ink">
                <ArrowLeft size={13} />Back to sign in
              </button>
            </form>
          )
        ) : (
          // Email/password form
          <form onSubmit={handleSubmit} className="flex flex-col gap-3">
            <div className="relative">
              <Mail size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="Email address"
                className="w-full bg-slate-900 border border-slate-800 rounded-xl pl-9 pr-4 py-2.5 text-sm text-ink placeholder-slate-500 focus:outline-none focus:border-violet-600 transition-colors"
              />
            </div>
            <PasswordInput value={password} onChange={setPassword} placeholder="Password" autoComplete="current-password" />
            <button type="button" onClick={() => showReset(true)} className="self-end -mt-1 text-xs font-medium text-violet-600 hover:text-violet-700">
              Forgot password?
            </button>

            {error && (
              <div className="flex items-center gap-2 text-red-600 bg-red-100/40 border border-red-200 rounded-xl px-3 py-2 text-xs">
                <AlertCircle size={14} className="shrink-0" />
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full bg-violet-600 hover:bg-violet-500 disabled:opacity-60 text-white font-medium py-2.5 px-4 rounded-xl transition-colors text-sm flex items-center justify-center gap-2"
            >
              {loading ? <Loader2 size={16} className="animate-spin" /> : null}
              Sign In
            </button>
          </form>
        )}

        <p className="text-center text-slate-500 text-xs mt-6">
          Don&apos;t have an account?{' '}
          <Link href={`/signup${nextQuery()}`} className="text-violet-600 hover:text-violet-700 transition-colors font-medium">
            Sign up
          </Link>
        </p>
      </div>
    </div>
  )
}

