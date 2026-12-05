// Universal links (docs/ios-app.md): tells iOS which www.tcghaven.org links open the TCGHaven app
// instead of Safari. Apple's CDN fetches this from https://www.tcghaven.org/.well-known/apple-app-site-association
// (no redirect allowed, served as JSON). The app's side: the Associated Domains entitlement
// (ios/App/App/App.entitlements) and onSiteLink() in lib/nativeApp.ts.
//
// Left in Safari on purpose: the API, the staff portal, Firebase's sign-in handler (/__/auth),
// the website's delete-account link (its request lives in Safari's storage), sign-in / sign-up,
// Premium (Stripe checkout returns there — the app sells only through the App Store), the Creator
// Studio, the privacy policy and the terms.

const APP_ID = 'HCW6466X45.com.alexhparks.tcghaven' // Team ID . bundle ID

const AASA = {
  applinks: {
    details: [{
      appIDs: [APP_ID],
      components: [
        ...['/api/*', '/admin*', '/__/*', '/confirm-delete*', '/login*', '/signup*', '/premium*', '/creator*', '/privacy*', '/terms*']
          .map((path) => ({ '/': path, exclude: true })),
        { '/': '/*' },
      ],
    }],
  },
  webcredentials: { apps: [APP_ID] },
}

export const dynamic = 'force-static'

export function GET() {
  return new Response(JSON.stringify(AASA), {
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=3600' },
  })
}
