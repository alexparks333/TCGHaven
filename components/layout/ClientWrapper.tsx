'use client'

import { useEffect, useState } from 'react'
import { useStore } from '@/lib/store'
import { applyCurrency, displayCurrency, refreshRates } from '@/lib/currency'
import { usePathname, useRouter } from 'next/navigation'
import { originalImage, isCardImageUrl, NO_CARD_IMAGE } from '@/lib/cardImage'
import { AuthProvider } from '@/components/auth/AuthProvider'
import { BanGate } from '@/components/auth/BanGate'
import { Sidebar, MobileHeader } from './Sidebar'
import { FilterPanel } from './FilterPanel'
import { CardUnlockToast } from '@/components/CardUnlockToast'
import { PriceAutoUpdater } from '@/components/PriceAutoUpdater'
import { ValueSnapshotter } from '@/components/ValueSnapshotter'
import { UsageTracker } from '@/components/UsageTracker'
import { FriendsProvider } from '@/components/friends/FriendsProvider'
import { FriendsDialog } from '@/components/friends/FriendsDialog'
import { FriendRequestToast } from '@/components/friends/FriendRequestToast'
import { PremiumProvider } from '@/components/premium/PremiumProvider'
import { SplashIntro } from './SplashIntro'
import { PushSetup } from '@/components/push/PushSetup'
import { hideLaunchScreen, inApp, onScanLink, onSiteLink } from '@/lib/nativeApp'
import dynamic from 'next/dynamic'

// The Dev panel (dev server only) loads on its own, so none of its code ships with every page
const DevPanel = dynamic(() => import('@/components/dev/DevPanel').then((m) => m.DevPanel), { ssr: false })

// Prices in the collector's currency (lib/currency.ts): today's rates fetched once a visit, and
// the app redrawn when the currency shown changes (formatCurrency is a plain function — nothing
// else would make every price on screen draw again)
function useCurrencyRedraw(): string {
  const currency = useStore((s) => s.currency)
  const [shown, setShown] = useState(() => displayCurrency().code)
  useEffect(() => {
    let live = true
    const show = () => { if (live && applyCurrency(currency)) setShown(displayCurrency().code) }
    show() // known rate (or USD): at once
    refreshRates().then((ok) => { if (ok) show() })
    return () => { live = false }
  }, [currency])
  return shown
}

export default function ClientWrapper({ children }: { children: React.ReactNode }) {
  const currencyKey = useCurrencyRedraw()
  // The iPhone app's launch screen comes down once the site has drawn (no-op in a browser)
  useEffect(() => { hideLaunchScreen() }, [])
  // In the app: ready the scanner's picture AI a few seconds after opening, in the background, so
  // the first scan never waits for it (lib/scan/scanner.ts prepareScanner)
  useEffect(() => {
    if (!inApp()) return
    const t = setTimeout(() => { import('@/lib/scan/scanner').then((m) => m.prepareScanner()).catch(() => {}) }, 4000)
    return () => clearTimeout(t)
  }, [])
  // In the app: wake the scanner's matching server as the app opens and each time it comes back to
  // the front — a cold one takes ~14 s to load the catalogs, and the first scans used to wait for
  // it on "Waiting…" (lib/scan/scanner.ts warmServer; ~0.3 s when it's already warm)
  useEffect(() => {
    if (!inApp()) return
    const warm = () => {
      if (document.visibilityState !== 'visible') return
      const games = useStore.getState().trackedGames
      if (games.length) import('@/lib/scan/scanner').then((m) => m.warmServer(games)).catch(() => {})
    }
    warm()
    document.addEventListener('visibilitychange', warm)
    return () => document.removeEventListener('visibilitychange', warm)
  }, [])
  // The app opened from the website's "Scan with your phone" QR code: straight to the scanner
  const router = useRouter()
  useEffect(() => onScanLink(() => router.push('/inventory?scan=1')), [router])
  // A www.tcghaven.org link tapped outside the app (universal links): show that page in the app —
  // the website's scan link goes straight to the scanner, as above
  useEffect(() => onSiteLink((path) => router.push(/^\/scan\b/.test(path) ? '/inventory?scan=1' : path)), [router])
  // App-only CSS (globals.css .native-app): no text selection outside form fields
  useEffect(() => { if (inApp()) document.documentElement.classList.add('native-app') }, [])
  // A resized card image from the image proxy (lib/cardImage.ts) that fails to load falls back to
  // the original, and a card image that can't load at all shows "No Image" instead of a broken
  // icon — one listener for every <img> in the app (error events don't bubble; capture does)
  useEffect(() => {
    const onError = (e: Event) => {
      const img = e.target as HTMLImageElement
      if (img?.tagName !== 'IMG') return
      const src = img.currentSrc || img.src
      const original = originalImage(src)
      if (original) img.src = original
      else if (isCardImageUrl(src)) { img.removeAttribute('srcset'); img.src = NO_CARD_IMAGE }
    }
    window.addEventListener('error', onError, true)
    return () => window.removeEventListener('error', onError, true)
  }, [])
  // The staff portal (/admin) has its own sign-in and layout (app/admin/layout.tsx) — none of the
  // collector app's shell, session or background price loading applies there.
  const pathname = usePathname()
  // Hidden scroll test (app/scroll-lab/app, 2026-12-07): switches that leave parts of the app out, on
  // that page only, to find what swallows a swipe during a fling on iPhone. Remove with /scroll-lab.
  const [labOff, setLabOff] = useState<Set<string>>(new Set())
  useEffect(() => {
    if (!pathname?.startsWith('/scroll-lab')) { setLabOff(new Set()); return }
    try { setLabOff(new Set((localStorage.getItem('scroll-lab-off') ?? '').split(',').filter(Boolean))) } catch { /* no storage */ }
  }, [pathname])
  const off = (k: string) => labOff.has(k)
  // The last page of the app outside the Creator Studio — where "Exit Creator Studio" goes back to
  useEffect(() => {
    if (pathname && !pathname.startsWith('/creator')) {
      try { sessionStorage.setItem('haven:beforeStudio', location.pathname + location.search) } catch { /* private mode */ }
    }
  }, [pathname])
  if (pathname?.startsWith('/admin')) return <>{children}</>
  // The privacy policy and terms are public and stand alone (linked from the App Store listing)
  // …and so does the page Firebase's account emails link to (reset password — app/auth-action)
  if (pathname === '/privacy' || pathname === '/terms' || pathname === '/auth-action' || pathname === '/delete-account' || pathname === '/scroll-lab') return <>{children}</>
  // The Badges pin book fills the whole window, so that page drops the usual content-width cap.
  const fullWidth = pathname === '/badges'
  // The Creator Studio takes the whole screen — no sidebar or phone nav; it has its own top bar
  // with "Exit Creator Studio" (CreatorPage StudioBar)
  const studio = !!pathname?.startsWith('/creator')
  return (
    <AuthProvider>
      <BanGate>
      <FriendsProvider>
      <PremiumProvider>
        {/* 100dvh = the height actually visible right now (h-screen's 100vh is taller on iPhone — see
            the html/body note in globals.css). */}
        {studio ? (
          <main key={currencyKey} className="h-dvh overflow-y-auto overflow-x-hidden overscroll-x-none">
            <div className="max-w-[100rem] mx-auto w-full px-3 sm:px-6 lg:px-8 pb-[calc(env(safe-area-inset-bottom)+24px)]">
              {children}
            </div>
          </main>
        ) : (
        <div key={currencyKey} className="flex h-dvh overflow-hidden">
          {!off('nav') && <Sidebar />}
          <div className="flex-1 flex flex-col overflow-hidden">
            {!off('header') && <MobileHeader />}
            {!off('header') && <FilterPanel />}
            {/* Vertical-only scrolling: overflow-x-hidden so nothing (a dragged card, a tooltip, a wide
                row) can widen the page into sideways-scrollable empty space on a phone. Deliberately
                not touch-action: pan-y — that can't be re-enabled by a child, and would break the
                Admin catalog table's own intentional sideways scroll. */}
            <main className="flex-1 overflow-y-auto overflow-x-hidden overscroll-x-none">
              {/* Bottom padding on phones clears the fixed bottom nav (plus the iPhone home bar) */}
              <div className={`${fullWidth ? '' : 'max-w-7xl '}mx-auto w-full px-4 sm:px-6 lg:px-8 phoneland:pr-[max(1rem,env(safe-area-inset-right))] pt-5 md:pt-8 phoneland:pt-4 pb-[calc(env(safe-area-inset-bottom)+88px)] md:pb-8`}>
                {children}
              </div>
            </main>
          </div>
        </div>
        )}
        {!off('popups') && <SplashIntro />}
        {!off('workers') && <PushSetup />}
        {!off('popups') && <CardUnlockToast />}
        {!off('workers') && <PriceAutoUpdater />}
        {!off('workers') && <ValueSnapshotter />}
        {!off('workers') && <UsageTracker />}
        {!off('popups') && <FriendsDialog />}
        {!off('popups') && <FriendRequestToast />}
        {/* Local dev server only — compiled out of production builds (NODE_ENV is fixed at build time) */}
        {process.env.NODE_ENV === 'development' && <DevPanel />}
      </PremiumProvider>
      </FriendsProvider>
      </BanGate>
    </AuthProvider>
  )
}
