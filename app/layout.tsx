import type { Metadata, Viewport } from 'next'
import localFont from 'next/font/local'
import dynamic from 'next/dynamic'
import './globals.css'
import { SPLASH_VIDEO } from '@/lib/logoFrames'
import { LogoLoader } from '@/components/LogoLoader'

// The whole app is drawn in the browser — until its code has arrived, the logo shows (it used to be a
// bare parchment screen for the first second or two on a phone)
const ClientWrapper = dynamic(
  () => import('@/components/layout/ClientWrapper'),
  { ssr: false, loading: () => <LogoLoader fullScreen label="Loading…" /> }
)

// Inter and Cinzel are kept in the project (app/fonts, latin, from Google Fonts — SIL Open Font License), not
// next/font/google: that downloads them from Google during every build, and Google now and then answers in a
// way it can't read ("An error occurred in `next/font`"), failing the deploy check at random (2026-12-04).
const inter = localFont({ src: './fonts/inter-latin.woff2', weight: '100 900', display: 'swap' })
// Engraved lettering in the Haven Badges pin books (page titles, nameplates — .pinbook-serif)
// Not preloaded: only the badge pages use it (it was fetched at high priority on every page)
const cinzel = localFont({
  src: [
    { path: './fonts/cinzel-500-latin.woff2', weight: '500', style: 'normal' },
    { path: './fonts/cinzel-700-latin.woff2', weight: '700', style: 'normal' },
  ],
  variable: '--font-engraved', display: 'swap', preload: false,
})
// The fonts a creator can pick for community blocks and wall notes (lib/blockStyle.ts BLOCK_FONTS, WallNote) come from
// Google Fonts as a stylesheet in the page (below; their --font-* names are in globals.css), not next/font: next/font
// downloads every font while building, and Google sometimes answers with a font file address it can't read
// ("An error occurred in `next/font`"), failing the production build at random. The browser only downloads a font
// when a page actually uses it.
const BLOCK_FONTS_CSS = 'https://fonts.googleapis.com/css2?family=Playfair+Display:wght@600;700&family=Cormorant+Garamond:wght@500;700&family=Uncial+Antiqua&family=Pirata+One&family=Bebas+Neue&family=Special+Elite&family=Caveat:wght@400..700&display=swap'

export const metadata: Metadata = {
  title: 'TCGHaven',
  description: 'Your personal TCG collection manager',
  manifest: '/manifest.json',
  appleWebApp: { statusBarStyle: 'black-translucent', title: 'TCGHaven' },
  other: {
    'mobile-web-app-capable': 'yes',
  },
}

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  // Lets the page use the full screen behind the iPhone notch/home bar; the mobile header and
  // bottom nav pad themselves with env(safe-area-inset-*) so nothing ends up under them.
  viewportFit: 'cover',
  themeColor: '#d9c6a0',
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="dark">
      <head>
        {/* The phone splash's video (components/layout/SplashIntro.tsx), fetched up front — the 21 picture
            frames are only its fallback now, loaded if the video can't play */}
        <link rel="preload" as="fetch" href={SPLASH_VIDEO} type="video/mp4" crossOrigin="anonymous" media="(max-width: 767px)" />
        {/* LogoLoader (components/LogoLoader.tsx) is the app's loading screen — fetched up front
            so the logo is already there the first time a loader appears, not drawn in late. */}
        <link rel="preload" as="image" href="/logo-anim.webp" type="image/webp" />
        <link rel="preload" as="image" href="/logo-text.webp" type="image/webp" />
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        {/* eslint-disable-next-line @next/next/no-page-custom-font */}
        <link rel="stylesheet" href={BLOCK_FONTS_CSS} />
      </head>
      <body className={`${inter.className} ${cinzel.variable}`}>
        <ClientWrapper>{children}</ClientWrapper>
      </body>
    </html>
  )
}
