// The TCGHaven iPhone app (Capacitor — capacitor.config.ts, ios/) and the site talking to each
// other. The app shows this live site; Capacitor injects its native bridge into the page, so the
// plugins below work straight from here. In a browser every helper quietly does nothing (or uses
// the browser's own version), and the plugin code is only downloaded inside the app.
// Plan and status: docs/ios-app.md ("Status & plan"); how it works: docs/ios-app.md.

import { Capacitor } from '@capacitor/core'

type HapticKind = 'light' | 'medium' | 'heavy' | 'selection' | 'success' | 'warning' | 'error'

export function inApp(): boolean {
  return typeof window !== 'undefined' && Capacitor.isNativePlatform()
}

/** Inside the Android app (not a browser on an Android phone) */
export function inAndroidApp(): boolean {
  return inApp() && Capacitor.getPlatform() === 'android'
}

/** A tap of the phone's haptics (app only) */
export function haptic(kind: HapticKind = 'light') {
  if (!inApp()) return
  import('@capacitor/haptics').then(async ({ Haptics, ImpactStyle, NotificationType }) => {
    if (kind === 'selection') {
      await Haptics.selectionStart(); await Haptics.selectionChanged(); await Haptics.selectionEnd()
    } else if (kind === 'success' || kind === 'warning' || kind === 'error') {
      await Haptics.notification({ type: { success: NotificationType.Success, warning: NotificationType.Warning, error: NotificationType.Error }[kind] })
    } else {
      await Haptics.impact({ style: { light: ImpactStyle.Light, medium: ImpactStyle.Medium, heavy: ImpactStyle.Heavy }[kind] })
    }
  }).catch(() => { /* no haptics — fine */ })
}

/** The share sheet: the app's native one, else the browser's, else copies the link.
 *  Returns false when nothing could be shared (or the person closed the sheet). */
export async function shareLink(url: string, title?: string): Promise<boolean> {
  try {
    if (inApp()) {
      const { Share } = await import('@capacitor/share')
      await Share.share({ url, title })
      return true
    }
    if (navigator.share) { await navigator.share({ url, title }); return true }
    await navigator.clipboard.writeText(url)
    return true
  } catch {
    return false
  }
}

/** The launch screen stays up (at most a few seconds — capacitor.config.ts) until the site has drawn.
 *  Resolves once it's fully gone (also at once in a browser), so the phone splash
 *  (components/layout/SplashIntro.tsx) can start its fade-in where it's seen — not behind the
 *  launch screen, which loading the plugin can keep up longer than any fixed guess (2026-11-20).
 *  Safe to call more than once: every caller gets the same answer. */
const LAUNCH_FADE_MS = 200
let launchGone: Promise<void> | null = null
export function hideLaunchScreen(): Promise<void> {
  if (!launchGone) {
    launchGone = !inApp()
      ? Promise.resolve()
      : import('@capacitor/splash-screen')
        .then(({ SplashScreen }) => SplashScreen.hide({ fadeOutDuration: LAUNCH_FADE_MS }))
        .then(() => new Promise<void>((done) => setTimeout(done, LAUNCH_FADE_MS)))
        .catch(() => {})
  }
  return launchGone
}

// Closing a native sign-in sheet rejects with a message like "The user canceled the sign-in flow."
const cancelled = (e: unknown) => /cancel/i.test(e instanceof Error ? e.message : String(e))

/** Google sign-in in the app: Google's own iOS sheet (its web popup is blocked inside apps). The
 *  plugin only hands back the Google ID token (skipNativeAuth) — the site signs in to Firebase with
 *  it, so its session lives in the web SDK like everywhere else. null = the person closed it. */
export async function nativeGoogleIdToken(): Promise<string | null> {
  const { FirebaseAuthentication } = await import('@capacitor-firebase/authentication')
  try {
    const res = await FirebaseAuthentication.signInWithGoogle()
    const token = res.credential?.idToken
    if (!token) throw new Error('Google didn’t return a sign-in token.')
    return token
  } catch (e) {
    if (cancelled(e)) return null
    throw e
  }
}

/** What Apple's sheet hands back: the token and its nonce, for the site to sign in to Firebase with
 *  (OAuthProvider('apple.com').credential({ idToken, rawNonce })); the person's name — Apple only
 *  gives it the very first time they use Sign in with Apple here; and the one-time authorization code,
 *  which is what revokes the sign-in when the account is deleted (nativeRevokeApple). */
export interface AppleSheetResult { idToken: string; rawNonce: string; displayName: string | null; authorizationCode: string | null }

/** Sign in with Apple in the app (Apple's own sheet). null = the person closed it.
 *  `forDeleting`: also signs in the plugin's own native Firebase session, which is what Firebase's iOS
 *  SDK revokes Apple tokens through (Auth.auth().revokeToken) — undone by nativeRevokeApple. Every
 *  other sign-in skips it (capacitor.config.ts skipNativeAuth): the site's web SDK holds the session. */
export async function nativeAppleCredential(forDeleting = false): Promise<AppleSheetResult | null> {
  const { FirebaseAuthentication } = await import('@capacitor-firebase/authentication')
  try {
    const res = await FirebaseAuthentication.signInWithApple(forDeleting ? { skipNativeAuth: false } : undefined)
    const idToken = res.credential?.idToken, rawNonce = res.credential?.nonce
    if (!idToken || !rawNonce) throw new Error('Apple didn’t return a sign-in token.')
    return {
      idToken, rawNonce,
      displayName: res.user?.displayName?.trim() || null,
      authorizationCode: res.credential?.authorizationCode ?? null,
    }
  } catch (e) {
    if (cancelled(e)) return null
    throw e
  }
}

/** Account deletion, in the app: tells Apple to forget the sign-in (App Review guideline 5.1.1 —
 *  "revoke tokens"), then ends the native session nativeAppleCredential(true) started.
 *  null = no code to revoke with: only ends that session. */
export async function nativeRevokeApple(authorizationCode: string | null): Promise<void> {
  const { FirebaseAuthentication } = await import('@capacitor-firebase/authentication')
  try {
    if (authorizationCode) await FirebaseAuthentication.revokeAccessToken({ token: authorizationCode })
  } finally {
    await FirebaseAuthentication.signOut().catch(() => {})
  }
}

/** "Scan with your phone" (the website's Scan button shows a QR code → www.tcghaven.org/scan →
 *  tcghaven://scan opens the app): calls `onScan` when the app is opened by such a link, or was
 *  launched by one. App only; returns the unsubscribe. docs/card-scanner.md "Scanning from the website". */
export function onScanLink(onScan: () => void): () => void {
  if (!inApp()) return () => {}
  const isScan = (u?: string | null) => !!u && /^tcghaven:\/\/scan\b/i.test(u)
  let gone = false
  let remove: (() => void) | null = null
  import('@capacitor/app').then(async ({ App }) => {
    // Launched by the link: once per launch (a page reload must not open the scanner again)
    const launch = await App.getLaunchUrl().catch(() => undefined)
    let seen = false
    try { seen = sessionStorage.getItem('tcg-scan-launch') === launch?.url } catch { /* no storage */ }
    if (!gone && isScan(launch?.url) && !seen) {
      try { sessionStorage.setItem('tcg-scan-launch', launch!.url) } catch { /* no storage */ }
      onScan()
    }
    const handle = await App.addListener('appUrlOpen', ({ url }) => { if (isScan(url)) onScan() })
    if (gone) handle.remove()
    else remove = () => { handle.remove() }
  }).catch(() => { /* older app build */ })
  return () => { gone = true; remove?.() }
}

/** Universal links: a www.tcghaven.org link tapped elsewhere (Messages, Mail, Notes…) opens the app
 *  (app/.well-known/apple-app-site-association) — `go` gets its path + query + hash to show, both
 *  when the app was launched by the link (once per launch) and when it was already open. App only;
 *  returns the unsubscribe. */
export function onSiteLink(go: (path: string) => void): () => void {
  if (!inApp()) return () => {}
  const pathOf = (u?: string | null): string | null => {
    if (!u) return null
    try {
      const url = new URL(u)
      if (url.protocol !== 'https:' || !/^(www\.)?tcghaven\.org$/i.test(url.hostname)) return null
      return url.pathname + url.search + url.hash
    } catch { return null }
  }
  let gone = false
  let remove: (() => void) | null = null
  import('@capacitor/app').then(async ({ App }) => {
    const launch = await App.getLaunchUrl().catch(() => undefined)
    const path = pathOf(launch?.url)
    let seen = false
    try { seen = sessionStorage.getItem('tcg-link-launch') === launch?.url } catch { /* no storage */ }
    if (!gone && path && !seen) {
      try { sessionStorage.setItem('tcg-link-launch', launch!.url) } catch { /* no storage */ }
      go(path)
    }
    const handle = await App.addListener('appUrlOpen', ({ url }) => { const p = pathOf(url); if (p) go(p) })
    if (gone) handle.remove()
    else remove = () => { handle.remove() }
  }).catch(() => { /* older app build */ })
  return () => { gone = true; remove?.() }
}
