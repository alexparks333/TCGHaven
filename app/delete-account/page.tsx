import type { Metadata } from 'next'
import Link from 'next/link'

// How to delete your TCGHaven account and data — public (no sign-in). Google Play requires a web page
// like this, reachable without the app, for the store listing's "Delete account URL" (2026-12-07).
// Stands alone like /privacy and /terms (ClientWrapper). Keep it in step with lib/firebase/deleteAccount.ts
// and the privacy policy's "Deleting your account".

export const metadata: Metadata = { title: 'Delete your account · TCGHaven' }

const CONTACT_EMAIL = 'support@tcghaven.org'

export default function Page() {
  return (
    <div className="h-dvh overflow-y-auto">
      <article className="mx-auto max-w-2xl px-5 py-10 md:py-16 text-[0.9375rem] leading-relaxed text-slate-300">
        <Link href="/" className="text-sm font-semibold text-slate-500 hover:text-ink">← TCGHaven</Link>
        <h1 className="mt-6 text-3xl font-bold text-ink">Delete your TCGHaven account</h1>
        <p className="mt-2">You can delete your TCGHaven account and its data at any time, from the app or the website.</p>

        <h2 className="mt-8 text-lg font-bold text-ink">In the app or on tcghaven.org</h2>
        <ol className="mt-2 list-decimal pl-5 space-y-1.5">
          <li>Sign in, and open your <b className="text-ink">Profile</b>.</li>
          <li>Tap <b className="text-ink">⚙️ Settings</b> → <b className="text-ink">Account Settings</b> → <b className="text-ink">Delete account</b>.</li>
          <li>Follow the steps to confirm it’s you. Your account is deleted straight away.</li>
        </ol>
        <p className="mt-3">
          <Link href="/login?next=%2Fprofile%3Fsettings%3D1" className="font-semibold text-ink underline">Sign in to delete your account</Link>
        </p>

        <h2 className="mt-8 text-lg font-bold text-ink">Can’t sign in?</h2>
        <p className="mt-2">
          Email <a href={`mailto:${CONTACT_EMAIL}?subject=Delete%20my%20account`} className="font-semibold text-ink underline">{CONTACT_EMAIL}</a> from
          the email address on your account and ask us to delete it. We’ll confirm it’s yours and delete it within 30 days.
        </p>

        <h2 className="mt-8 text-lg font-bold text-ink">What’s deleted</h2>
        <p className="mt-2">
          Everything in your account, permanently: your collection, sold cards, collections, profile, username, photo,
          badges, friends, blocks, settings, usage statistics, notification settings and your sign-in. If you signed in with
          Apple, Apple is also told to disconnect TCGHaven from your Apple ID. It can’t be undone.
        </p>

        <h2 className="mt-8 text-lg font-bold text-ink">What’s kept</h2>
        <p className="mt-2">
          Support tickets and reports you sent us are kept so our team can finish handling them and keep the community
          safe. Ask us at the address above if you’d like them removed too.
        </p>
        <p className="mt-2">
          A Haven Premium subscription bought through Apple or Google must be cancelled in that store — deleting your
          account doesn’t stop the store from renewing it.
        </p>

        <p className="mt-8 text-sm text-slate-500">
          More in our <Link href="/privacy" className="underline">Privacy Policy</Link>.
        </p>
      </article>
    </div>
  )
}
